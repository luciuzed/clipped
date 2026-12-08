import { randomBytes } from 'node:crypto'
import { and, asc, desc, eq, sql } from 'drizzle-orm'
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js'
import type { FastifyInstance, FastifyRequest } from 'fastify'
import { z } from 'zod'
import type { GroupClip, GroupDetail, GroupSummary, PublicGroup, Viewer } from '@clipped/shared/types'
import { groups, settings, users, videos } from './schema.js'

const maxClips = 30
const id = z.uuid()
const params = z.object({ id })
const name = z
  .string()
  .trim()
  .min(1, 'Enter a group name.')
  .max(100)
  .refine((value) => !value.includes(String.fromCharCode(0)), 'Enter a valid group name.')
const access = z.enum(['private', 'public'])
const create = z.object({ name, access: access.default('private') })
const update = z
  .object({
    name: name.optional(),
    access: access.optional(),
    order: z
      .array(id)
      .max(maxClips)
      .refine((order) => new Set(order).size === order.length, 'Clip order cannot contain duplicates.')
      .optional(),
  })
  .refine((value) => Object.keys(value).length > 0, 'Provide the group details to change.')
const membership = z.object({ groupId: id.nullable() })

type Transaction = Parameters<Parameters<PostgresJsDatabase['transaction']>[0]>[0]
type GroupReader = Pick<PostgresJsDatabase, 'select'>
type GroupRow = typeof groups.$inferSelect
const fail = (statusCode: number, message: string) => Object.assign(new Error(message), { statusCode })
const groupSummary = (row: GroupRow, clipCount: number, hiddenCount: number): GroupSummary => ({
  id: row.id,
  slug: row.slug,
  name: row.name,
  access: row.access,
  createdAt: row.createdAt.toISOString(),
  clipCount,
  hiddenCount,
})
const clipColumns = {
  id: videos.id,
  slug: videos.slug,
  title: videos.title,
  status: videos.status,
  access: videos.access,
  version: videos.version,
  durationMs: videos.durationMs,
  thumbPath: videos.thumbPath,
}
const clipOrder = [asc(videos.groupPosition), asc(videos.createdAt), asc(videos.id)]

function groupClip(
  row: Omit<GroupClip, 'thumbnailUrl' | 'watchUrl'> & { thumbPath: string | null },
  ownerView: boolean,
): GroupClip {
  const { thumbPath, ...clip } = row
  if (row.status !== 'ready') return { ...clip, thumbnailUrl: null, watchUrl: null }
  let thumbnailUrl = null
  if (thumbPath) {
    thumbnailUrl = `/media/${row.slug}/thumbnail.jpg?v=${row.version}`
    if (ownerView) thumbnailUrl = `/api/videos/${row.id}/thumbnail`
  }
  let watchUrl = '/v/' + row.slug
  if (row.version > 1) watchUrl += '?v=' + row.version
  return { ...clip, thumbnailUrl, watchUrl }
}

async function ownedGroup(db: GroupReader, ownerId: string, groupId: string) {
  const [group] = await db
    .select()
    .from(groups)
    .where(and(eq(groups.id, groupId), eq(groups.ownerId, ownerId)))
  if (!group) throw fail(404, 'Group not found.')
  return group
}

async function groupDetail(db: GroupReader, group: GroupRow): Promise<GroupDetail> {
  const clips = await db
    .select(clipColumns)
    .from(videos)
    .where(and(eq(videos.groupId, group.id), eq(videos.ownerId, group.ownerId)))
    .orderBy(...clipOrder)
  return {
    ...groupSummary(group, clips.length, clips.filter((clip) => clip.access === 'private').length),
    clips: clips.map((clip) => groupClip(clip, true)),
  }
}

async function lockOwner(tx: Transaction, ownerId: string) {
  await tx.select({ id: users.id }).from(users).where(eq(users.id, ownerId)).for('update')
}

async function nextGroupPosition(tx: Transaction, ownerId: string, groupId: string) {
  const [group] = await tx
    .select({ id: groups.id })
    .from(groups)
    .where(and(eq(groups.id, groupId), eq(groups.ownerId, ownerId)))
    .for('update')
  if (!group) throw fail(404, 'Group not found.')
  const [capacity] = await tx
    .select({
      count: sql<number>`count(*)`.mapWith(Number),
      lastPosition: sql<number>`coalesce(max(${videos.groupPosition}), -1)`.mapWith(Number),
    })
    .from(videos)
    .where(eq(videos.groupId, groupId))
  if (capacity.count >= maxClips) throw fail(409, 'A group can hold up to 30 videos.')
  return capacity.lastPosition + 1
}

export async function resolveGroupPosition(tx: Transaction, ownerId: string, groupId: string) {
  await lockOwner(tx, ownerId)
  return nextGroupPosition(tx, ownerId, groupId)
}

export function registerGroups(
  app: FastifyInstance,
  db: PostgresJsDatabase,
  currentUser: (req: FastifyRequest) => Promise<Viewer | null>,
) {
  async function ownerId(req: FastifyRequest) {
    const viewer = await currentUser(req)
    if (!viewer) throw fail(401, 'Sign in to manage groups.')
    return viewer.id
  }

  app.get('/groups', async (req) => {
    const owner = await ownerId(req)
    const records = await db
      .select({
        group: groups,
        clipCount: sql<number>`count(${videos.id})`.mapWith(Number),
        hiddenCount:
          sql<number>`count(${videos.id}) filter (where ${videos.access} = 'private')`.mapWith(Number),
      })
      .from(groups)
      .leftJoin(videos, and(eq(videos.groupId, groups.id), eq(videos.ownerId, groups.ownerId)))
      .where(eq(groups.ownerId, owner))
      .groupBy(groups.id)
      .orderBy(desc(groups.createdAt), asc(groups.id))
    return { groups: records.map((row) => groupSummary(row.group, row.clipCount, row.hiddenCount)) }
  })

  app.post('/groups', async (req, reply) => {
    const owner = await ownerId(req)
    const input = create.parse(req.body)
    const [group] = await db
      .insert(groups)
      .values({ ...input, ownerId: owner, slug: randomBytes(9).toString('base64url') })
      .returning()
    return reply.code(201).send(groupSummary(group, 0, 0))
  })

  app.get('/groups/:id', async (req) => {
    const owner = await ownerId(req)
    const { id } = params.parse(req.params)
    return groupDetail(db, await ownedGroup(db, owner, id))
  })

  app.patch('/groups/:id', async (req) => {
    const owner = await ownerId(req)
    const { id } = params.parse(req.params)
    const { order, ...details } = update.parse(req.body)
    return db.transaction(async (tx) => {
      await lockOwner(tx, owner)
      let group = await ownedGroup(tx, owner, id)
      if (order) {
        const members = await tx
          .select({ id: videos.id })
          .from(videos)
          .where(and(eq(videos.groupId, id), eq(videos.ownerId, owner)))
          .for('update')
        const memberIds = new Set(members.map((member) => member.id))
        if (order.length !== members.length || !order.every((clipId) => memberIds.has(clipId))) {
          throw fail(409, 'Group membership changed. Refresh and try again.')
        }
        await Promise.all(
          order.map((clipId, position) =>
            tx.update(videos).set({ groupPosition: position }).where(eq(videos.id, clipId)),
          ),
        )
      }
      if (details.name !== undefined || details.access !== undefined) {
        ;[group] = await tx.update(groups).set(details).where(eq(groups.id, id)).returning()
      }
      return groupDetail(tx, group)
    })
  })

  app.delete('/groups/:id', async (req, reply) => {
    const owner = await ownerId(req)
    const { id } = params.parse(req.params)
    await db.transaction(async (tx) => {
      await lockOwner(tx, owner)
      await ownedGroup(tx, owner, id)
      await tx.update(videos).set({ groupId: null, groupPosition: null }).where(eq(videos.groupId, id))
      await tx.delete(groups).where(eq(groups.id, id))
    })
    return reply.code(204).send()
  })

  app.patch('/videos/:id/group', async (req, reply) => {
    const owner = await ownerId(req)
    const { id } = params.parse(req.params)
    const { groupId } = membership.parse(req.body)
    await db.transaction(async (tx) => {
      await lockOwner(tx, owner)
      const [video] = await tx
        .select({ groupId: videos.groupId })
        .from(videos)
        .where(and(eq(videos.id, id), eq(videos.ownerId, owner)))
        .for('update')
      if (!video) throw fail(404, 'Clip not found.')
      if (video.groupId === groupId) return
      const groupPosition = groupId ? await nextGroupPosition(tx, owner, groupId) : null
      await tx.update(videos).set({ groupId, groupPosition }).where(eq(videos.id, id))
    })
    return reply.code(204).send()
  })
}

type PublicGroupRecord = PublicGroup & { publicUrl: string }

async function publicGroup(
  db: GroupReader,
  lookup: { id: string } | { slug: string },
): Promise<PublicGroupRecord | undefined> {
  const records = await db
    .select({
      slug: groups.slug,
      name: groups.name,
      uploader: users.username,
      publicUrl: settings.publicUrl,
      clip: clipColumns,
    })
    .from(groups)
    .innerJoin(users, eq(users.id, groups.ownerId))
    .innerJoin(settings, eq(settings.id, 1))
    .leftJoin(
      videos,
      and(
        eq(videos.groupId, groups.id),
        eq(videos.ownerId, groups.ownerId),
        eq(videos.access, 'link'),
        eq(videos.status, 'ready'),
      ),
    )
    .where(
      and(
        eq(groups.access, 'public'),
        'id' in lookup ? eq(groups.id, lookup.id) : eq(groups.slug, lookup.slug),
      ),
    )
    .orderBy(...clipOrder)
  if (!records.length) return
  const { slug, name, uploader, publicUrl } = records[0]
  const clips: GroupClip[] = []
  for (const row of records) {
    if (row.clip) clips.push(groupClip(row.clip, false))
  }

  return {
    slug,
    name,
    uploader,
    publicUrl,
    clips,
  }
}

export function findPublicGroup(db: GroupReader, slug: string) {
  if (!/^[A-Za-z0-9_-]{12}$/.test(slug)) return
  return publicGroup(db, { slug })
}

export async function findPublicWatchGroup(db: GroupReader, groupId: string, videoSlug: string) {
  const record = await publicGroup(db, { id: groupId })
  if (record?.clips.some((clip) => clip.slug === videoSlug)) {
    return { slug: record.slug, name: record.name, clips: record.clips }
  }
}
