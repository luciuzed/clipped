import { randomUUID } from 'node:crypto'
import { rm } from 'node:fs/promises'
import { resolve } from 'node:path'
import { and, eq, lt, or, sql } from 'drizzle-orm'
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js'

import { fromDrizzle, PgBoss } from 'pg-boss'
import type { VideoEdit } from '@clipped/shared/types'
import type { Config } from './config.js'
import { editMediaPaths, renderVideoEdit } from './edit-media.js'
import { MediaError, processVideo } from './media.js'
import { audioAssets, videos } from './schema.js'

type Transaction = Parameters<Parameters<PostgresJsDatabase['transaction']>[0]>[0]
type VideoJob = { videoId: string; operation?: 'edit' }
const queueName = 'process-video'
export const mib = 1024 * 1024

export async function removeRenderedFiles(dataDir: string, videoId: string, renderId: string) {
  const paths = editMediaPaths(videoId, renderId)
  await Promise.all(
    [paths.outputPath, paths.thumbPath, paths.discordPath].map((path) =>
      rm(resolve(dataDir, path), { force: true }),
    ),
  )
}

export async function startVideoQueue(db: PostgresJsDatabase, env: Config) {
  const boss = new PgBoss({ connectionString: env.DATABASE_URL })
  boss.on('error', (error) => console.error('Video queue error', error.message))
  await boss.start()
  const stop = () => boss.stop({ graceful: false, timeout: 5000 })
  const limits = {
    durationSeconds: env.MAX_DURATION_MIN * 60,
    discordBytes: Math.floor(env.DISCORD_EMBED_MAX_MB * mib),
  }

  async function renderEdit(videoId: string, jobId: string, signal: AbortSignal) {
    const current = and(
      eq(videos.id, videoId),
      eq(videos.jobId, jobId),
      eq(videos.editStatus, 'rendering'),
    )
    const [video] = await db.select().from(videos).where(current)
    if (!video?.pendingEdit) return
    const edit = video.pendingEdit
    let audioPath: string | null = null
    if (edit.audio) {
      const [asset] = await db
        .select({ path: audioAssets.path })
        .from(audioAssets)
        .where(and(eq(audioAssets.videoId, videoId), eq(audioAssets.id, edit.audio.assetId)))
      audioPath = asset?.path ?? null
    }

    let result: Awaited<ReturnType<typeof renderVideoEdit>>
    try {
      if (edit.audio && !audioPath) throw new MediaError('The added audio is no longer available.')
      result = await renderVideoEdit(
        env.DATA_DIR,
        limits,
        { id: videoId, renderId: jobId, edit, audioPath },
        signal,
        (progress) =>
          db
            .update(videos)
            .set({ editProgress: progress })
            .where(and(current, lt(videos.editProgress, progress))),
      )
    } catch (error) {
      signal.throwIfAborted()
      if (!(error instanceof MediaError)) throw error
      await db
        .update(videos)
        .set({ editStatus: 'failed', editError: error.message, updatedAt: new Date() })
        .where(current)
      return
    }
    signal.throwIfAborted()
    const [published] = await db
      .update(videos)
      .set({
        ...result,
        outputId: jobId,
        editStatus: 'idle',
        editProgress: 100,
        editJson: edit,
        pendingEdit: null,
        version: sql`${videos.version} + 1`,
        updatedAt: new Date(),
      })
      .where(current)
      .returning({ id: videos.id })
    const obsolete = published ? video.outputId : jobId
    if (obsolete)
      await removeRenderedFiles(env.DATA_DIR, videoId, obsolete).catch((err) =>
        console.warn('Could not remove the old render', err.message),
      )
  }

  async function send(tx: Transaction, videoId: string, operation?: 'edit') {
    const jobId = randomUUID()
    const job = await boss.send(
      queueName,
      { videoId, operation },
      { id: jobId, db: fromDrizzle(tx, sql) },
    )
    if (!job) throw new Error('The video job could not be queued.')
    return jobId
  }

  try {
    await boss.createQueue(queueName, {
      policy: 'singleton',
      expireInSeconds: 7200,
      heartbeatSeconds: 30,
      retryLimit: 2,
      retryDelay: 5,
    })
    await boss.work<VideoJob>(
      queueName,
      { localConcurrency: 1, pollingIntervalSeconds: 1 },
      async ([job]) => {
        if (job.data.operation === 'edit') return renderEdit(job.data.videoId, job.id, job.signal)
        const current = and(
          eq(videos.id, job.data.videoId),
          eq(videos.jobId, job.id),
          eq(videos.status, 'processing'),
        )
        const [video] = await db.select().from(videos).where(current)
        if (!video) return

        let result: Awaited<ReturnType<typeof processVideo>>
        try {
          result = await processVideo(env.DATA_DIR, limits, video, job.signal, (progress) =>
            db
              .update(videos)
              .set({ progress })
              .where(and(current, lt(videos.progress, progress))),
          )
        } catch (error) {
          job.signal.throwIfAborted()
          if (!(error instanceof MediaError)) throw error
          await db
            .update(videos)
            .set({ status: 'failed', error: error.message, updatedAt: new Date() })
            .where(current)
          return
        }
        job.signal.throwIfAborted()
        const { originalPath, basePath, ...baseMetadata } = result
        await db
          .update(videos)
          .set({
            ...result,
            originalPath,
            basePath,
            baseMetadata,
            status: 'ready',
            progress: 100,
            updatedAt: new Date(),
          })
          .where(current)
      },
    )
  } catch (error) {
    await stop()
    throw error
  }

  return {
    stop,
    async enqueue(tx: Transaction, videoId: string) {
      const jobId = await send(tx, videoId)
      const [video] = await tx
        .update(videos)
        .set({
          status: 'processing',
          progress: 0,
          error: null,
          jobId,
          updatedAt: new Date(),
        })
        .where(eq(videos.id, videoId))
        .returning()
      return video
    },
    async enqueueEdit(tx: Transaction, videoId: string, pendingEdit: VideoEdit) {
      const jobId = await send(tx, videoId, 'edit')
      const [video] = await tx
        .update(videos)
        .set({
          editStatus: 'rendering',
          editProgress: 0,
          editError: null,
          pendingEdit,
          jobId,
          updatedAt: new Date(),
        })
        .where(eq(videos.id, videoId))
        .returning()
      return video
    },
    async markFailedJobs() {
      const pending = await db
        .select({ id: videos.id, jobId: videos.jobId, editStatus: videos.editStatus })
        .from(videos)
        .where(or(eq(videos.status, 'processing'), eq(videos.editStatus, 'rendering')))
      for (const video of pending) {
        if (!video.jobId) continue
        const job = await boss.getJobById(queueName, video.jobId)
        if (job && job.state !== 'failed' && job.state !== 'cancelled') continue
        const current = and(eq(videos.id, video.id), eq(videos.jobId, video.jobId))
        if (video.editStatus === 'rendering') {
          await db
            .update(videos)
            .set({
              editStatus: 'failed',
              editError: 'Rendering stopped unexpectedly. Try saving the edit again.',
              updatedAt: new Date(),
            })
            .where(and(current, eq(videos.editStatus, 'rendering')))
        } else {
          await db
            .update(videos)
            .set({
              status: 'failed',
              error: 'Processing stopped unexpectedly. Try processing the clip again.',
              updatedAt: new Date(),
            })
            .where(and(current, eq(videos.status, 'processing')))
        }
      }
    },
  }
}
