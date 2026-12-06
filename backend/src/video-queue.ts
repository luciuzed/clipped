import { randomUUID } from 'node:crypto'
import { and, eq, lt, sql } from 'drizzle-orm'
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js'
import type { FastifyBaseLogger } from 'fastify'
import { fromDrizzle, PgBoss } from 'pg-boss'
import type { Config } from './config.js'
import { MediaError, processVideo } from './media.js'
import { videos } from './schema.js'

type Transaction = Parameters<Parameters<PostgresJsDatabase['transaction']>[0]>[0]
type VideoJob = { videoId: string }
const queueName = 'process-video'
export const mib = 1024 * 1024

export async function startVideoQueue(db: PostgresJsDatabase, env: Config, log: FastifyBaseLogger) {
  const boss = new PgBoss({ connectionString: env.DATABASE_URL })
  boss.on('error', error => log.error({ err: error }, 'Video queue error'))
  await boss.start()
  const stop = () => boss.stop({ graceful: false, timeout: 5000 })
  try {
    await boss.createQueue(queueName, {
      policy: 'singleton', expireInSeconds: 7200, heartbeatSeconds: 30, retryLimit: 2, retryDelay: 5,
    })
    await boss.work<VideoJob>(queueName, { localConcurrency: 1, pollingIntervalSeconds: 1 }, async ([job]) => {
      const current = and(eq(videos.id, job.data.videoId), eq(videos.jobId, job.id), eq(videos.status, 'processing'))
      const [video] = await db.select().from(videos).where(current)
      if (!video) return

      let result: Awaited<ReturnType<typeof processVideo>>
      try {
        result = await processVideo(env.DATA_DIR, {
          durationSeconds: env.MAX_DURATION_MIN * 60,
          discordBytes: Math.floor(env.DISCORD_EMBED_MAX_MB * mib),
        }, video, job.signal, progress => db.update(videos).set({ progress }).where(and(current, lt(videos.progress, progress))))
      } catch (error) {
        job.signal.throwIfAborted()
        if (!(error instanceof MediaError)) throw error
        await db.update(videos).set({ status: 'failed', error: error.message, updatedAt: new Date() }).where(current)
        return
      }
      job.signal.throwIfAborted()
      await db.update(videos).set({ ...result, status: 'ready', progress: 100, updatedAt: new Date() }).where(current)
    })
  } catch (error) {
    await stop()
    throw error
  }

  return {
    stop,
    async enqueue(tx: Transaction, videoId: string) {
      const jobId = randomUUID()
      const job = await boss.send(queueName, { videoId }, { id: jobId, db: fromDrizzle(tx, sql) })
      if (!job) throw new Error('The video job could not be queued.')
      const [video] = await tx.update(videos).set({
        status: 'processing', progress: 0, error: null, jobId, updatedAt: new Date(),
      }).where(eq(videos.id, videoId)).returning()
      return video
    },
    async markFailedJobs() {
      const pending = await db.select({ id: videos.id, jobId: videos.jobId }).from(videos).where(eq(videos.status, 'processing'))
      for (const video of pending) {
        if (!video.jobId) continue
        const job = await boss.getJobById(queueName, video.jobId)
        if (job && job.state !== 'failed' && job.state !== 'cancelled') continue
        await db.update(videos).set({
          status: 'failed', error: 'Processing stopped unexpectedly. Try processing the clip again.', updatedAt: new Date(),
        }).where(and(eq(videos.id, video.id), eq(videos.jobId, video.jobId), eq(videos.status, 'processing')))
      }
    },
  }
}
