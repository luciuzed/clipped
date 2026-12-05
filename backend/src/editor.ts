import { randomUUID } from 'node:crypto'
import { rename, rm, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { and, asc, eq, sql } from 'drizzle-orm'
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js'
import type { FastifyInstance, FastifyRequest } from 'fastify'
import { z } from 'zod'
import type { AudioAsset, EditorClip, VideoEdit, Viewer } from '@clipped/shared/types'
import type { Config } from './config.js'
import { probeAudio } from './edit-media.js'
import { MediaError } from './media.js'
import { audioAssets, videos } from './schema.js'
import { mib, removeRenderedFiles, type startVideoQueue } from './video-queue.js'

const fail = (statusCode: number, message: string) => Object.assign(new Error(message), { statusCode })
const idParams = z.object({ id: z.uuid() })
const audioParams = idParams.extend({ assetId: z.uuid() })
const audioLimit = 40 * mib
const assetLimit = 10
const milliseconds = z.int().nonnegative()
const fraction = z.number().min(0).max(1)
const crop = z.object({
  x: fraction,
  y: fraction,
  width: fraction.positive(),
  height: fraction.positive(),
})
const editorInput = z.object({
  segments: z
    .array(z.object({ startMs: milliseconds, endMs: milliseconds, muted: z.boolean() }))
    .min(1)
    .max(100),
  crop: crop.nullable(),
  audio: z
    .object({
      assetId: z.uuid(),
      startMs: milliseconds,
      volume: z.number().min(0).max(2),
      replace: z.boolean(),
    })
    .nullable(),
  muteOriginal: z.boolean(),
})
type Video = typeof videos.$inferSelect
type Queue = Awaited<ReturnType<typeof startVideoQueue>>

function editorClip(video: Video, assets: AudioAsset[]): EditorClip {
  const base = video.baseMetadata!
  return {
    id: video.id,
    title: video.title,
    outputVersion: video.version,
    sourceDurationMs: base.durationMs,
    sourceWidth: base.width,
    sourceHeight: base.height,
    status: video.editStatus,
    progress: video.editProgress,
    error: video.editError,
    edit: video.editJson,
    pending: video.pendingEdit,
    audioAssets: assets,
  }
}

function validateEdit(edit: VideoEdit, video: Video, maxDurationMs: number) {
  const base = video.baseMetadata!
  let length = 0
  for (const segment of edit.segments) {
    if (
      segment.endMs > base.durationMs ||
      segment.endMs - segment.startMs < Math.min(50, base.durationMs)
    ) {
      throw fail(400, 'Each segment must stay within the source video and be at least 50 ms long.')
    }
    length += segment.endMs - segment.startMs
  }
  if (length > maxDurationMs) throw fail(400, 'The edited video exceeds the workspace duration limit.')
  if (edit.crop) {
    const { x, y, width, height } = edit.crop
    if (
      x + width > 1.000001 ||
      y + height > 1.000001 ||
      width * base.width < 2 ||
      height * base.height < 2
    ) {
      throw fail(
        400,
        'The crop must fit inside the video and cover at least two pixels in both directions.',
      )
    }
  }
  if (edit.audio && edit.audio.startMs >= length)
    throw fail(400, 'Added audio must start before the end of the edited video.')
}

export async function registerEditor(
  app: FastifyInstance,
  db: PostgresJsDatabase,
  env: Config,
  currentUser: (req: FastifyRequest) => Promise<Viewer | null>,
  queue: Queue,
) {
  const assetFields = {
    id: audioAssets.id,
    filename: audioAssets.filename,
    durationMs: audioAssets.durationMs,
  }
  const assets = (id: string) =>
    db
      .select(assetFields)
      .from(audioAssets)
      .where(eq(audioAssets.videoId, id))
      .orderBy(asc(audioAssets.createdAt))

  async function owned(req: FastifyRequest) {
    const user = await currentUser(req)
    if (!user) throw fail(401, 'Sign in to edit your video.')
    const { id } = idParams.parse(req.params)
    return { id, condition: and(eq(videos.id, id), eq(videos.ownerId, user.id)) }
  }

  function requireSource(video?: Video): asserts video is Video {
    if (!video) throw fail(404, 'Clip not found.')
    if (video.status !== 'ready' || !video.basePath || !video.baseMetadata) {
      throw fail(409, 'Wait for processing to finish before editing this clip.')
    }
  }

  app.get('/videos/:id/editor', async (req) => {
    const { id, condition } = await owned(req)
    const [video] = await db.select().from(videos).where(condition)
    requireSource(video)
    return editorClip(video, await assets(id))
  })

  app.get('/videos/:id/source', async (req, reply) => {
    const { condition } = await owned(req)
    const [video] = await db.select().from(videos).where(condition)
    requireSource(video)
    return reply
      .type('video/mp4')
      .header('X-Content-Type-Options', 'nosniff')
      .sendFile(video.basePath!, { cacheControl: false })
  })

  app.get('/videos/:id/audio/:assetId', async (req, reply) => {
    const { id, condition } = await owned(req)
    const { assetId } = audioParams.parse(req.params)
    const [asset] = await db
      .select({ path: audioAssets.path, contentType: audioAssets.contentType })
      .from(audioAssets)
      .innerJoin(videos, eq(videos.id, audioAssets.videoId))
      .where(and(condition, eq(audioAssets.videoId, id), eq(audioAssets.id, assetId)))
    if (!asset) throw fail(404, 'Audio file not found.')
    return reply
      .type(asset.contentType)
      .header('X-Content-Type-Options', 'nosniff')
      .sendFile(asset.path, { cacheControl: false, contentType: false })
  })

  app.put('/videos/:id/editor', async (req, reply) => {
    const { id, condition } = await owned(req)
    const edit = editorInput.parse(req.body)
    const pending = await db.transaction(async (tx) => {
      const [video] = await tx.select().from(videos).where(condition).for('update')
      requireSource(video)
      if (video.editStatus === 'rendering')
        throw fail(409, 'A render is already running for this video.')
      validateEdit(edit, video, env.MAX_DURATION_MIN * 60000)
      if (edit.audio) {
        const [audio] = await tx
          .select({ id: audioAssets.id })
          .from(audioAssets)
          .where(and(eq(audioAssets.videoId, id), eq(audioAssets.id, edit.audio.assetId)))
        if (!audio) throw fail(400, 'Choose an audio file uploaded for this video.')
      }
      return queue.enqueueEdit(tx, id, edit)
    })
    return reply.code(202).send(editorClip(pending, await assets(id)))
  })

  app.post('/videos/:id/editor/revert', async (req) => {
    const { id, condition } = await owned(req)
    const result = await db.transaction(async (tx) => {
      const [video] = await tx.select().from(videos).where(condition).for('update')
      requireSource(video)
      if (video.editStatus === 'rendering') throw fail(409, 'Wait for the current render to finish.')
      const [restored] = await tx
        .update(videos)
        .set({
          ...video.baseMetadata,
          outputPath: null,
          outputId: null,
          editJson: null,
          pendingEdit: null,
          editStatus: 'idle',
          editError: null,
          editProgress: 0,
          version: sql`${videos.version} + 1`,
          updatedAt: new Date(),
        })
        .where(condition)
        .returning()
      return { restored, oldOutput: video.outputId }
    })
    if (result.oldOutput) {
      await removeRenderedFiles(env.DATA_DIR, id, result.oldOutput).catch((err) =>
        console.warn('Could not remove the old render', err.message),
      )
    }
    return editorClip(result.restored, await assets(id))
  })

  app.addContentTypeParser(
    'application/octet-stream',
    { parseAs: 'buffer', bodyLimit: audioLimit },
    (_req, body, done) => done(null, body),
  )
  app.post(
    '/videos/:id/audio',
    {
      bodyLimit: audioLimit,
      onRequest: async (req) => {
        await owned(req)
      },
    },
    async (req, reply) => {
      const { id, condition } = await owned(req)
      const { filename } = z
        .object({
          filename: z
            .string()
            .trim()
            .min(1)
            .max(255)
            .refine((name) => !name.includes(String.fromCharCode(0))),
        })
        .parse(req.query)
      if (!Buffer.isBuffer(req.body) || !req.body.length)
        throw fail(400, 'Choose an audio file that is not empty.')
      const [video] = await db.select().from(videos).where(condition)
      requireSource(video)
      const assetId = randomUUID()
      const path = 'audio/' + id + '-' + assetId
      const temporary = resolve(env.DATA_DIR, 'tmp', 'audio-' + assetId)
      const destination = resolve(env.DATA_DIR, path)
      await writeFile(temporary, req.body, { flag: 'wx' })
      let saved = false
      try {
        const { durationMs, contentType } = await probeAudio(
          temporary,
          AbortSignal.timeout(45000),
        ).catch((error) => {
          if (error instanceof MediaError) throw fail(400, error.message)
          throw error
        })
        const asset = await db.transaction(async (tx) => {
          const [locked] = await tx.select().from(videos).where(condition).for('update')
          requireSource(locked)
          const [total] = await tx
            .select({ count: sql<number>`count(*)::int` })
            .from(audioAssets)
            .where(eq(audioAssets.videoId, id))
          if (total.count >= assetLimit)
            throw fail(
              409,
              'This video already has 10 audio files. Remove an unused one before adding more.',
            )
          await rename(temporary, destination)
          const [created] = await tx
            .insert(audioAssets)
            .values({ id: assetId, videoId: id, path, filename, contentType, durationMs })
            .returning(assetFields)
          return created
        })
        saved = true
        return reply.code(201).send(asset)
      } finally {
        await rm(temporary, { force: true })
        if (!saved) await rm(destination, { force: true })
      }
    },
  )

  app.delete('/videos/:id/audio/:assetId', async (req, reply) => {
    const { id, condition } = await owned(req)
    const { assetId } = audioParams.parse(req.params)
    await db.transaction(async (tx) => {
      const [video] = await tx.select().from(videos).where(condition).for('update')
      requireSource(video)
      if (video.editJson?.audio?.assetId === assetId || video.pendingEdit?.audio?.assetId === assetId) {
        throw fail(409, 'Remove this audio from the edit and save it before deleting the file.')
      }
      const filter = and(eq(audioAssets.videoId, id), eq(audioAssets.id, assetId))
      const [asset] = await tx.select().from(audioAssets).where(filter)
      if (!asset) throw fail(404, 'Audio file not found.')
      await rm(resolve(env.DATA_DIR, asset.path), { force: true })
      await tx.delete(audioAssets).where(filter)
    })
    return reply.code(204).send()
  })
}
