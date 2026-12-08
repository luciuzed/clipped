import { randomBytes } from 'node:crypto'
import { rm, stat, statfs } from 'node:fs/promises'
import { resolve } from 'node:path'
import { FileStore } from '@tus/file-store'
import { Server } from '@tus/server'
import { and, desc, eq, isNotNull, isNull, sql } from 'drizzle-orm'
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js'
import type { FastifyInstance, FastifyRequest } from 'fastify'
import { z } from 'zod'
import type { Clip, Viewer } from '@clipped/shared/types'
import type { Config } from './config.js'
import { registerEditor } from './editor.js'
import { resolveGroupPosition } from './groups.js'
import { clipPaths, readDiscordDimensions } from './media.js'
import { audioAssets, users, videos } from './schema.js'
import { mib, startVideoQueue } from './video-queue.js'

const params = z.object({ id: z.uuid().refine((value) => value === value.toLowerCase()) })
const withoutNull = (value: string) => !value.includes(String.fromCharCode(0))
const access = z.enum(['link', 'private'])
const details = z
  .object({
    title: z.string().trim().min(1).max(200).refine(withoutNull, 'Use a valid title.'),
    description: z.string().trim().max(2000).refine(withoutNull, 'Use a valid description.'),
    access,
    groupId: z.uuid().nullable(),
  })
  .partial()
  .refine((value) => Object.keys(value).length > 0, 'Provide the details to change.')
const reservation = z.object({
  filename: z
    .string()
    .min(1)
    .max(255)
    .refine(
      (value) =>
        value.trim() &&
        Array.from(value).every((character) => {
          const code = character.charCodeAt(0)
          return code >= 32 && code !== 127
        }),
      'Choose a file with a valid name.',
    ),
  size: z.int().positive('Choose a video file that is not empty.'),
  lastModified: z.int().nonnegative(),
  access: access.default('link'),
  groupId: z.uuid().nullable().optional(),
})
const tusVersion = '1.0.0'
const maxChunk = 50 * mib
const abandonAfter = 24 * 60 * 60 * 1000
const fail = (statusCode: number, message: string) => Object.assign(new Error(message), { statusCode })
const transferLockKey = (id: string) => sql`hashtextextended(${id}, 0)`

function clip(row: typeof videos.$inferSelect): Clip {
  return {
    id: row.id,
    slug: row.slug,
    version: row.version,
    access: row.access,
    groupId: row.groupId,
    editStatus: row.editStatus,
    title: row.title,
    description: row.description,
    sourceFilename: row.sourceFilename,
    sourceSize: row.sourceSize,
    sourceModified: row.sourceModified,
    uploadedBytes: row.uploadedBytes,
    status: row.status,
    progress: row.progress,
    error: row.error,
    durationMs: row.durationMs,
    sizeBytes: row.sizeBytes,
    width: row.width,
    height: row.height,
    discordFallback: row.discordFallback,
    createdAt: row.createdAt.toISOString(),
  }
}

async function fileSize(path: string) {
  try {
    return (await stat(path)).size
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null
    throw error
  }
}

export async function registerVideos(
  app: FastifyInstance,
  db: PostgresJsDatabase,
  env: Config,
  currentUser: (req: FastifyRequest) => Promise<Viewer | null>,
) {
  const maxUploadBytes = env.MAX_UPLOAD_MB * mib
  const queue = await startVideoQueue(db, env)
  const maintenanceAbort = new AbortController()
  let maintenance = Promise.resolve()
  let sweeping = false
  const store = new FileStore({ directory: resolve(env.DATA_DIR, 'tmp') })
  store.extensions = ['creation']
  const tus = new Server({
    path: '/api/uploads',
    datastore: store,
    maxSize: maxUploadBytes,
    relativeLocation: true,
    namingFunction: (req) => new URL(req.url).pathname.split('/').at(-1)!,
    getFileIdFromRequest: (req) => new URL(req.url).pathname.split('/').at(-1),
    generateUrl: (_req, { id }) => '/api/uploads/' + id,
  })

  async function sweepUploads() {
    const pending = await db.select({ id: videos.id }).from(videos).where(eq(videos.status, 'uploading'))
    for (const { id } of pending) {
      await db.transaction(async (tx) => {
        const [lock] = await tx.execute<{ locked: boolean }>(
          sql`select pg_try_advisory_xact_lock(${transferLockKey(id)}) as locked`,
        )
        if (!lock.locked) return
        const [row] = await tx
          .select()
          .from(videos)
          .where(and(eq(videos.id, id), eq(videos.status, 'uploading')))
        if (!row) return
        const paths = clipPaths(id)
        const offset = await fileSize(resolve(env.DATA_DIR, paths.tmp))
        if (offset === row.sourceSize) {
          await tx.update(videos).set({ uploadedBytes: offset }).where(eq(videos.id, id))
          await queue.enqueue(tx, id)
        } else if (Date.now() - row.updatedAt.getTime() > abandonAfter) {
          await removeFiles(id)
          await tx.delete(videos).where(eq(videos.id, id))
        } else if (offset !== null && offset !== row.uploadedBytes) {
          await tx
            .update(videos)
            .set({ uploadedBytes: offset, updatedAt: new Date() })
            .where(eq(videos.id, id))
        }
      })
    }
    await queue.markFailedJobs()
  }

  async function backfillDiscordDimensions() {
    const missing = and(
      eq(videos.status, 'ready'),
      isNotNull(videos.discordPath),
      isNull(videos.discordWidth),
    )
    const legacy = await db.select({ id: videos.id }).from(videos).where(missing).limit(16)
    for (const { id } of legacy) {
      if (maintenanceAbort.signal.aborted) return
      const size = await readDiscordDimensions(env.DATA_DIR, id, maintenanceAbort.signal).catch(
        () => null,
      )
      if (maintenanceAbort.signal.aborted) return
      if (size) {
        await db
          .update(videos)
          .set({ discordWidth: size.width, discordHeight: size.height })
          .where(and(missing, eq(videos.id, id)))
      } else {
        await db
          .update(videos)
          .set({ discordPath: null, discordFallback: true })
          .where(and(missing, eq(videos.id, id)))
      }
    }
  }

  function runMaintenance() {
    if (sweeping) return
    sweeping = true
    maintenance = sweepUploads()
      .then(backfillDiscordDimensions)
      .catch((error) => console.error('Video maintenance failed', error.message))
      .finally(() => {
        sweeping = false
      })
  }
  const timer = setInterval(runMaintenance, 60000)
  timer.unref()
  app.addHook('onClose', async () => {
    clearInterval(timer)
    maintenanceAbort.abort()
    await maintenance
    await queue.stop()
  })

  async function requireUser(req: FastifyRequest) {
    const user = await currentUser(req)
    if (!user) throw fail(401, 'Sign in to access your clips.')
    return user
  }

  async function owned(req: FastifyRequest) {
    const user = await requireUser(req)
    const { id } = params.parse(req.params)
    return { id, ownerId: user.id, filter: and(eq(videos.id, id), eq(videos.ownerId, user.id)) }
  }

  async function removeFiles(id: string, audio: string[] = []) {
    const { tmp, ...files } = clipPaths(id)
    await Promise.all([
      ...[...Object.values(files), ...audio].map((path) =>
        rm(resolve(env.DATA_DIR, path), { force: true }),
      ),
      ...[tmp, 'videos/' + id, 'thumbs/' + id].map((path) =>
        rm(resolve(env.DATA_DIR, path), { recursive: true, force: true }),
      ),
    ])
  }

  await app.register(import('@fastify/static'), { root: env.DATA_DIR, serve: false })
  app.get('/videos', async (req) => {
    const user = await requireUser(req)
    const rows = await db
      .select()
      .from(videos)
      .where(eq(videos.ownerId, user.id))
      .orderBy(desc(videos.createdAt))
    return { videos: rows.map(clip), maxUploadBytes }
  })

  app.post('/videos', async (req, reply) => {
    const user = await requireUser(req)
    const input = reservation.parse(req.body)
    if (input.size > maxUploadBytes) throw fail(413, 'This video exceeds the workspace upload limit.')
    const disk = await statfs(env.DATA_DIR)
    if (disk.bavail * disk.bsize < input.size * 2 + 64 * mib) {
      return reply.code(507).send({ error: 'There is not enough disk space to accept this video.' })
    }
    const row = await db.transaction(async (tx) => {
      const groupPosition = input.groupId ? await resolveGroupPosition(tx, user.id, input.groupId) : null
      const [created] = await tx
        .insert(videos)
        .values({
          ownerId: user.id,
          slug: randomBytes(9).toString('base64url'),
          access: input.access,
          groupId: input.groupId ?? null,
          groupPosition,
          title: input.filename.trim().slice(0, 200).trimEnd(),
          sourceFilename: input.filename,
          sourceSize: input.size,
          sourceModified: input.lastModified,
        })
        .onConflictDoNothing()
        .returning()
      return created
    })
    if (!row) throw fail(409, 'Resume or cancel your current upload first.')
    return reply.code(201).send(clip(row))
  })

  app.patch('/videos/:id', async (req) => {
    const { filter, ownerId } = await owned(req)
    const { groupId, ...input } = details.parse(req.body)
    const update = { ...input, version: sql`${videos.version} + 1` }
    if (groupId !== undefined) {
      return db.transaction(async (tx) => {
        await tx.select({ id: users.id }).from(users).where(eq(users.id, ownerId)).for('update')
        const [current] = await tx
          .select({ groupId: videos.groupId, groupPosition: videos.groupPosition })
          .from(videos)
          .where(filter)
          .for('update')
        if (!current) throw fail(404, 'Clip not found.')
        let groupPosition = current.groupPosition
        if (groupId !== current.groupId) {
          groupPosition = null
          if (groupId) groupPosition = await resolveGroupPosition(tx, ownerId, groupId)
        }
        const [row] = await tx
          .update(videos)
          .set({ ...update, groupId, groupPosition })
          .where(filter)
          .returning()
        return clip(row)
      })
    }
    const [row] = await db.update(videos).set(update).where(filter).returning()
    if (!row) throw fail(404, 'Clip not found.')
    return clip(row)
  })

  app.delete('/videos/:id', async (req, reply) => {
    const { id, filter, ownerId } = await owned(req)
    await db.transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(${transferLockKey(id)})`)
      await tx.select({ id: users.id }).from(users).where(eq(users.id, ownerId)).for('update')
      const [row] = await tx.select().from(videos).where(filter).for('update')
      if (!row) throw fail(404, 'Clip not found.')
      if (row.status === 'processing' || row.editStatus === 'rendering')
        throw fail(409, 'Wait for processing to finish before deleting this clip.')
      const assets = await tx
        .select({ path: audioAssets.path })
        .from(audioAssets)
        .where(eq(audioAssets.videoId, id))
      await removeFiles(
        id,
        assets.map((asset) => asset.path),
      )
      await tx.delete(videos).where(filter)
    })
    return reply.code(204).send()
  })

  app.post('/videos/:id/retry', async (req) => {
    const { id, filter } = await owned(req)
    return db.transaction(async (tx) => {
      const [row] = await tx.select().from(videos).where(filter).for('update')
      if (!row) throw fail(404, 'Clip not found.')
      if (row.status !== 'failed') throw fail(409, 'Only failed clips can be retried.')
      const paths = clipPaths(id)
      const original = await fileSize(resolve(env.DATA_DIR, paths.originalPath))
      if (
        original !== row.sourceSize &&
        (await fileSize(resolve(env.DATA_DIR, paths.tmp))) !== row.sourceSize
      ) {
        throw fail(409, 'The source file is missing or incomplete. Upload the video again.')
      }
      return clip(await queue.enqueue(tx, id))
    })
  })

  for (const [route, field, type] of [
    ['preview', 'basePath', 'video/mp4'],
    ['thumbnail', 'thumbPath', 'image/jpeg'],
  ] as const) {
    app.get('/videos/:id/' + route, async (req, reply) => {
      const { filter } = await owned(req)
      const [row] = await db.select().from(videos).where(filter)
      if (row?.status !== 'ready') throw fail(404, 'Media not found.')

      let path = row[field]
      if (field === 'basePath' && row.outputPath) path = row.outputPath
      if (!path) throw fail(404, 'Media not found.')

      return reply
        .type(type)
        .header('X-Content-Type-Options', 'nosniff')
        .sendFile(path, { cacheControl: false })
    })
  }
  await app.register(async (scope) => registerEditor(scope, db, env, currentUser, queue))

  app.route({
    method: ['POST', 'HEAD', 'PATCH', 'OPTIONS'],
    url: '/uploads/:id',
    exposeHeadRoute: false,
    async onRequest(req, reply) {
      const { id, filter } = await owned(req)
      const endpoint = '/api/uploads/' + id
      if (req.url !== endpoint || req.headers['x-http-method-override'])
        throw fail(400, 'Invalid upload request.')
      const headers = req.headers
      reply.header('Tus-Resumable', tusVersion)
      if (req.method !== 'OPTIONS' && headers['tus-resumable'] !== tusVersion) {
        return reply.header('Tus-Version', tusVersion).code(412).send()
      }

      await db
        .transaction(async (tx) => {
          await tx.execute(sql`select pg_advisory_xact_lock(${transferLockKey(id)})`)
          const [row] = await tx.select().from(videos).where(filter)
          if (!row) throw fail(404, 'Clip not found.')
          const paths = clipPaths(id)
          const temporaryFile = resolve(env.DATA_DIR, paths.tmp)
          if (req.method === 'POST') {
            if (
              headers['upload-length'] !== String(row.sourceSize) ||
              headers['upload-defer-length'] ||
              headers['transfer-encoding'] ||
              Number(headers['content-length'] || 0) !== 0
            ) {
              throw fail(400, 'Create the upload with its reserved file size and no request body.')
            }
            const sidecarExists = (await fileSize(resolve(env.DATA_DIR, paths.sidecar))) !== null
            if (
              row.status !== 'uploading' ||
              (sidecarExists && (await fileSize(temporaryFile)) !== null)
            ) {
              return reply.header('Location', endpoint).code(201).send()
            }
          }
          if (req.method === 'HEAD' && row.status !== 'uploading') {
            return reply
              .header('Upload-Offset', row.sourceSize)
              .header('Upload-Length', row.sourceSize)
              .code(200)
              .send()
          }
          if (req.method === 'PATCH') {
            if (row.status !== 'uploading') throw fail(409, 'This upload has already finished.')
            if (
              headers['content-encoding'] ||
              headers['upload-length'] ||
              headers['upload-defer-length']
            ) {
              throw fail(400, 'Send an uncompressed upload chunk.')
            }
            const length = Number(headers['content-length'])
            if (!Number.isSafeInteger(length) || length < 0)
              throw fail(411, 'Send the size of the upload chunk.')
            if (length > maxChunk) throw fail(413, 'Upload chunks must be 50 MiB or smaller.')
            const offset = await fileSize(temporaryFile)
            if (
              offset !== null &&
              length > row.sourceSize - offset &&
              headers['upload-offset'] === String(offset)
            ) {
              throw fail(413, 'This chunk would exceed the reserved file size.')
            }
          }

          reply.raw.setHeader('Cache-Control', 'no-store')
          reply.raw.setHeader('Referrer-Policy', 'no-referrer')
          reply.hijack()
          await tus.handle(req.raw, reply.raw)
          if (req.method !== 'PATCH' && req.method !== 'POST') return
          const offset = await fileSize(temporaryFile)
          if (offset === null) return
          await tx.update(videos).set({ uploadedBytes: offset, updatedAt: new Date() }).where(filter)
          if (offset === row.sourceSize) await queue.enqueue(tx, id)
        })
        .catch((error) => {
          if (!reply.sent) throw error
          if (!reply.raw.writableEnded) reply.raw.destroy()
        })
    },
    handler: (_req, reply) => reply.code(500).send(),
  })

  runMaintenance()
}
