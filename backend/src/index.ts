import { randomBytes } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { mkdir } from 'node:fs/promises'
import { resolve } from 'node:path'
import Fastify, { LogController } from 'fastify'
import cookie from '@fastify/cookie'
import rateLimit from '@fastify/rate-limit'
import { drizzle } from 'drizzle-orm/postgres-js'
import { migrate } from 'drizzle-orm/postgres-js/migrator'
import postgres from 'postgres'
import { api } from './api.js'
import { readConfig } from './config.js'
import { settings } from './schema.js'

async function main() {
  const env = readConfig()
  for (const tool of ['ffmpeg','ffprobe']) {
    try { execFileSync(tool, ['-version'], { stdio: 'ignore', timeout: 10000 }) }
    catch { throw new Error(tool + ' is missing or could not run. See the prerequisites in run.md.') }
  }
  await Promise.all(['tmp','originals','videos','thumbs','audio'].map(dir => mkdir(resolve(env.DATA_DIR, dir), { recursive: true })))
  const client = postgres(env.DATABASE_URL, { connect_timeout: 5, onnotice: () => {} })
  const db = drizzle(client)
  const app = Fastify({ logger: true, logController: new LogController({ disableRequestLogging: true }), trustProxy: 'loopback' })
  app.addHook('onClose', async () => { await client.end({ timeout: 5 }) })
  try {
    await migrate(db, { migrationsFolder: resolve('backend/migrations') })
    await db.insert(settings).values({ id: 1, publicUrl: env.PUBLIC_URL }).onConflictDoNothing()
    const [state] = await db.select().from(settings)
    const token = randomBytes(32).toString('base64url')
    app.addHook('onRequest', async (_req, reply) => { reply.header('Referrer-Policy', 'no-referrer') })
    await app.register(cookie)
    await app.register(rateLimit, { global: false })
    await app.register(async scope => api(scope, db, token, env.SESSION_SECRET), { prefix: '/api' })
    app.all('/api/*', async (_req, reply) => reply.code(404).send({ error: 'Unknown API route.' }))
    if (process.argv.includes('--built')) {
      await app.register(import('@fastify/static'), { root: resolve('frontend/dist') })
      app.setNotFoundHandler((req, reply) => req.method === 'GET' && req.headers.accept?.includes('text/html')
        ? reply.sendFile('index.html') : reply.code(404).send({ error: 'Not found' }))
    } else {
      const { createServer } = await import('vite')
      const vite = await createServer({ configFile: resolve('frontend/vite.config.ts'), server: { middlewareMode: true, ws: { server: app.server }, allowedHosts: [new URL(state.publicUrl).hostname, '.trycloudflare.com'] } })
      await app.register(import('@fastify/middie'))
      app.use((req, res, next) => req.url?.split('?')[0].match(/^\/api(?:\/|$)/) ? next() : vite.middlewares(req, res, next))
      app.addHook('onClose', () => vite.close())
    }
    await app.listen({ port: env.PORT, host: env.HOST })
    if (!state.initialized) console.info('First-run setup: http://localhost:' + env.PORT + '/setup?token=' + token)
    function shutdown() {
      const timeout = setTimeout(() => process.exit(1), 10000)
      timeout.unref()
      app.close().then(() => process.exit(0), error => { app.log.error(error); process.exit(1) })
    }
    for (const signal of ['SIGINT','SIGTERM']) process.once(signal, shutdown)
  } catch (error) {
    await app.close()
    throw error
  }
}
main().catch(error => { console.error('Startup failed. Check the database and prerequisites in run.md.', error); process.exit(1) })
