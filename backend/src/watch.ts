import { eq, sql } from 'drizzle-orm'
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js'
import type { FastifyInstance, FastifyRequest } from 'fastify'
import { clipShareUrl, needsPublicHttps } from '@clipped/shared/links'
import type { Viewer, WatchClip } from '@clipped/shared/types'
import { findPublicGroup, findPublicWatchGroup } from './groups.js'
import { settings, users, videos } from './schema.js'

function isWatchSlug(slug: string) {
  // Older watch links have 16 characters.
  if (slug.length !== 12 && slug.length !== 16) return false
  return /^[A-Za-z0-9_-]+$/.test(slug)
}

const notFound = { error: 'Video unavailable.' }
const marker = '<!-- Watch metadata -->'
const mediaFiles = [
  ['video.mp4', 'basePath', 'video/mp4'],
  ['discord.mp4', 'discordPath', 'video/mp4'],
  ['thumbnail.jpg', 'thumbPath', 'image/jpeg'],
] as const
type MediaFile = (typeof mediaFiles)[number][0]
type SlugRequest = FastifyRequest<{ Params: { slug: string } }>

async function findBySlug(db: PostgresJsDatabase, slug: string) {
  const [record] = await db
    .select({
      slug: videos.slug,
      ownerId: videos.ownerId,
      title: videos.title,
      description: videos.description,
      status: videos.status,
      access: videos.access,
      version: videos.version,
      createdAt: videos.createdAt,
      groupId: videos.groupId,
      basePath: sql<string | null>`coalesce(${videos.outputPath}, ${videos.basePath})`,
      thumbPath: videos.thumbPath,
      discordPath: videos.discordPath,
      discordFallback: videos.discordFallback,
      discordWidth: videos.discordWidth,
      discordHeight: videos.discordHeight,
      width: videos.width,
      height: videos.height,
      durationMs: videos.durationMs,
      publicUrl: settings.publicUrl,
      uploader: users.username,
    })
    .from(videos)
    .innerJoin(users, eq(users.id, videos.ownerId))
    .innerJoin(settings, eq(settings.id, 1))
    .where(eq(videos.slug, slug))
    .limit(1)
  return record
}

type WatchRecord = NonNullable<Awaited<ReturnType<typeof findBySlug>>>

function mediaPath(clip: WatchRecord, file: MediaFile) {
  return `/media/${clip.slug}/${file}?v=${clip.version}`
}

function metadataText(value: string, maxBytes: number) {
  let bytes = 0
  let result = ''
  for (const char of value.trim().replace(/\s+/gu, ' ')) {
    bytes += Buffer.byteLength(char)
    if (bytes > maxBytes) break
    result += char
  }
  return result.trimEnd()
}

function escapeHtml(value: string) {
  const entities: Record<string, string> = {
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  }
  return value.replace(/[&<>"']/g, (char) => entities[char])
}

function meta(attribute: 'property' | 'name', key: string, value: string | number) {
  return `<meta ${attribute}="${key}" content="${escapeHtml(String(value))}">`
}

function embedSource(clip: WatchRecord) {
  if (clip.discordFallback || needsPublicHttps(clip.publicUrl)) return null
  if (clip.discordPath) {
    if (!clip.discordWidth || !clip.discordHeight) return null
    return { url: mediaPath(clip, 'discord.mp4'), width: clip.discordWidth, height: clip.discordHeight }
  }
  if (!clip.basePath || !clip.width || !clip.height) return null
  return { url: mediaPath(clip, 'video.mp4'), width: clip.width, height: clip.height }
}

export function watchMetadata(clip?: WatchRecord) {
  const title = clip?.title ?? 'Video unavailable'
  const tags = [`<title>${escapeHtml(title)} | Clipped</title>`]
  if (clip?.access !== 'link') return tags.join('\n')

  const share = clipShareUrl(clip.publicUrl, clip.slug, clip.version)
  const description = metadataText(clip.description, 350) || 'Watch this clip on Clipped.'
  const og = (name: string, value: string | number) => meta('property', `og:${name}`, value)
  const twitter = (name: string, value: string | number) => meta('name', `twitter:${name}`, value)
  tags.push(
    `<link rel="canonical" href="${escapeHtml(share)}">`,
    meta('name', 'description', description),
    og('site_name', 'Clipped'),
    og('title', metadataText(title, 70)),
    og('description', description),
    og('url', share),
    og('type', clip.status === 'ready' ? 'video.other' : 'website'),
  )

  if (clip.status !== 'ready' || !clip.thumbPath || !clip.width || !clip.height) return tags.join('\n')
  const thumbnail = new URL(mediaPath(clip, 'thumbnail.jpg'), clip.publicUrl).href
  tags.push(
    og('image', thumbnail),
    og('image:type', 'image/jpeg'),
    og('image:width', clip.width),
    og('image:height', clip.height),
  )

  const embed = embedSource(clip)
  if (!embed) {
    tags.push(twitter('card', 'summary_large_image'), twitter('image', thumbnail))
    return tags.join('\n')
  }

  const video = new URL(embed.url, clip.publicUrl).href
  tags.push(
    og('video', video),
    og('video:url', video),
    og('video:secure_url', video),
    og('video:type', 'video/mp4'),
    og('video:width', embed.width),
    og('video:height', embed.height),
    twitter('card', 'player'),
    twitter('player', share),
    twitter('player:stream', video),
    twitter('player:stream:content_type', 'video/mp4'),
    twitter('player:width', embed.width),
    twitter('player:height', embed.height),
    twitter('image', thumbnail),
  )
  return tags.join('\n')
}

function injectMetadata(shell: string, metadata: string) {
  if (shell.includes(marker)) return shell.replace(marker, () => metadata)
  return shell.replace('</head>', () => `${metadata}\n</head>`)
}

export async function registerWatch(
  app: FastifyInstance,
  db: PostgresJsDatabase,
  dataDir: string,
  currentUser: (req: FastifyRequest) => Promise<Viewer | null>,
  renderHtml: (req: FastifyRequest) => Promise<string>,
) {
  await app.register(import('@fastify/static'), { root: dataDir, serve: false })
  app.addHook('onRequest', async (_req, reply) => {
    reply
      .header('Cache-Control', 'no-store')
      .header('X-Robots-Tag', 'noindex, nofollow')
      .header('X-Content-Type-Options', 'nosniff')
  })
  app.setErrorHandler((error: Error & { statusCode?: number }, req, reply) => {
    if (error.statusCode && error.statusCode < 500) throw error
    return reply
      .removeHeader('Content-Disposition')
      .code(500)
      .type('application/json')
      .send({ error: 'The video could not be opened.' })
  })

  async function visibleClip(req: SlugRequest) {
    const { slug } = req.params
    if (!isWatchSlug(slug)) return
    const match = await findBySlug(db, slug)
    if (!match) return
    if (match.access === 'link' || (await currentUser(req))?.id === match.ownerId) return match
  }

  app.get<{ Params: { slug: string } }>('/v/:slug', async (req, reply) => {
    const clip = await visibleClip(req)
    const shell = await renderHtml(req)
    return reply
      .code(clip ? 200 : 404)
      .type('text/html; charset=utf-8')
      .send(injectMetadata(shell, watchMetadata(clip)))
  })

  app.get<{ Params: { slug: string } }>('/api/watch/:slug', async (req, reply) => {
    const clip = await visibleClip(req)
    if (!clip) return reply.code(404).send(notFound)
    const ready = clip.status === 'ready'
    let group: WatchClip['group']
    let shareUrl = null
    if (ready && clip.access === 'link') {
      shareUrl = clipShareUrl(clip.publicUrl, clip.slug, clip.version)
      if (clip.groupId) group = await findPublicWatchGroup(db, clip.groupId, clip.slug)
    }

    const result: WatchClip = {
      slug: clip.slug,
      title: clip.title,
      description: clip.description,
      uploader: clip.uploader,
      createdAt: clip.createdAt.toISOString(),
      status: clip.status,
      durationMs: clip.durationMs,
      width: clip.width,
      height: clip.height,
      shareUrl,
      videoUrl: ready && clip.basePath ? mediaPath(clip, 'video.mp4') : null,
      thumbnailUrl: ready && clip.thumbPath ? mediaPath(clip, 'thumbnail.jpg') : null,
      ...(group && { group }),
    }
    return result
  })

  app.get<{ Params: { slug: string } }>('/g/:slug', async (req, reply) => {
    const group = await findPublicGroup(db, req.params.slug)
    const tags = [`<title>${escapeHtml(group?.name ?? 'Group unavailable')} | Clipped</title>`]
    if (group) {
      const url = new URL('/g/' + group.slug, group.publicUrl).href
      tags.push(
        `<link rel="canonical" href="${escapeHtml(url)}">`,
        meta('property', 'og:site_name', 'Clipped'),
        meta('property', 'og:type', 'website'),
        meta('property', 'og:title', metadataText(group.name, 70)),
        meta('property', 'og:url', url),
      )
    }
    return reply
      .code(group ? 200 : 404)
      .type('text/html; charset=utf-8')
      .send(injectMetadata(await renderHtml(req), tags.join('\n')))
  })

  app.get<{ Params: { slug: string } }>('/api/public-groups/:slug', async (req, reply) => {
    const group = await findPublicGroup(db, req.params.slug)
    if (!group) return reply.code(404).send({ error: 'Group unavailable.' })
    const { slug, name, uploader, clips } = group
    return { slug, name, uploader, clips }
  })

  for (const [file, field, type] of mediaFiles) {
    app.get<{ Params: { slug: string } }>(`/media/:slug/${file}`, async (req, reply) => {
      const clip = await visibleClip(req)
      const path = clip?.[field]
      if (clip?.status !== 'ready' || !path) return reply.code(404).send(notFound)
      return reply
        .type(type)
        .header('Content-Disposition', 'inline')
        .sendFile(path, { cacheControl: false })
    })
  }
}
