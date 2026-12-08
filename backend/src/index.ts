import { setTimeout as delay } from 'node:timers/promises'
import { randomBytes } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { mkdir, readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import Fastify, { type FastifyRequest } from 'fastify'
import cookie from '@fastify/cookie'
import rateLimit from '@fastify/rate-limit'
import { drizzle } from 'drizzle-orm/postgres-js'
import { migrate } from 'drizzle-orm/postgres-js/migrator'
import postgres from 'postgres'
import { api } from './api.js'
import { createSessionAuth } from './auth.js'
import { readConfig } from './config.js'
import { registerWatch } from './watch.js'
import { settings } from './schema.js'

const serverPaths = new Set(['api', 'v', 'g', 'media'])

function isServerRoute(url: string) {
  const path = url.split('?')[0]
  const firstPart = path.split('/')[1]
  return serverPaths.has(firstPart)
}

const contentPolicy = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "media-src 'self' blob:",
  "connect-src 'self' https:",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'self'",
].join('; ')

async function waitForDatabase(client: ReturnType<typeof postgres>) {
  for (let attempt = 1; ; attempt++) {
    try {
      await client`select 1`
      return
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code
      const temporary = ['ECONNREFUSED', 'ETIMEDOUT', 'CONNECT_TIMEOUT', 'EAI_AGAIN', '57P03']
      if (attempt >= 10 || !code || !temporary.includes(code)) throw error
      await delay(1500)
    }
  }
}

async function main() {
  const env = readConfig()
  if (env.production && !process.argv.includes('--built'))
    throw new Error('Use npm start to serve the compiled app in production.')
  for (const tool of ['ffmpeg', 'ffprobe']) {
    try {
      execFileSync(tool, ['-version'], { stdio: 'ignore', timeout: 10000 })
    } catch {
      throw new Error(tool + ' is missing or could not run. See the prerequisites in README.md.')
    }
  }
  await Promise.all(
    ['tmp', 'originals', 'videos', 'thumbs', 'audio'].map((dir) =>
      mkdir(resolve(env.DATA_DIR, dir), { recursive: true }),
    ),
  )
  const client = postgres(env.DATABASE_URL, { connect_timeout: 5, onnotice: () => {} })
  const db = drizzle(client)
  const app = Fastify({
    trustProxy: env.TRUST_PROXY,
    requestTimeout: env.production ? 600_000 : 0,
  })
  app.addHook('onClose', async () => {
    await client.end({ timeout: 5 })
  })
  try {
    await waitForDatabase(client)
    await migrate(db, { migrationsFolder: resolve('backend/migrations') })
    await db.insert(settings).values({ id: 1, publicUrl: env.PUBLIC_URL }).onConflictDoNothing()
    const [state] = await db.select().from(settings)
    const token = randomBytes(32).toString('base64url')
    app.addHook('onRequest', async (_req, reply) => {
      reply.header('Referrer-Policy', 'no-referrer')
      if (env.production)
        reply
          .header('X-Content-Type-Options', 'nosniff')
          .header('Content-Security-Policy', contentPolicy)
    })
    await app.register(cookie)
    await app.register(rateLimit, { global: false })
    const auth = createSessionAuth(db, env.SESSION_SECRET)
    await app.register(async (scope) => api(scope, db, token, env, auth), { prefix: '/api' })
    let renderHtml: (req: FastifyRequest) => Promise<string>
    if (process.argv.includes('--built')) {
      const dist = resolve('frontend/dist')
      const shell = await readFile(resolve(dist, 'index.html'), 'utf8')
      renderHtml = async () => shell
      await app.register(async (scope) => {
        await scope.register(import('@fastify/static'), { root: dist })
      })
      app.setNotFoundHandler((req, reply) => {
        const wantsPage = req.method === 'GET' && req.headers.accept?.includes('text/html')
        if (wantsPage && !isServerRoute(req.url))
          return reply.type('text/html; charset=utf-8').send(shell)
        return reply.code(404).send({ error: 'Not found' })
      })
    } else {
      const { createServer } = await import('vite')
      const vite = await createServer({
        configFile: resolve('frontend/vite.config.ts'),
        server: {
          middlewareMode: true,
          ws: { server: app.server },
          allowedHosts: [new URL(state.publicUrl).hostname, '.trycloudflare.com'],
        },
      })
      await app.register(import('@fastify/middie'))
      app.use((req, res, next) => {
        if (isServerRoute(req.url ?? '')) return next()
        vite.middlewares(req, res, next)
      })
      renderHtml = async (req) =>
        vite.transformIndexHtml(req.url, await readFile(resolve('frontend/index.html'), 'utf8'))
      app.addHook('onClose', () => vite.close())
    }
    await app.register(async (scope) =>
      registerWatch(scope, db, env.DATA_DIR, auth.currentUser, renderHtml),
    )
    app.all('/api/*', async (_req, reply) => reply.code(404).send({ error: 'Unknown API route.' }))
    await app.listen({ port: env.PORT, host: env.HOST })
    if (!state.initialized) {
      const setupOrigin = env.production ? env.PUBLIC_URL : 'http://localhost:' + env.PORT
      console.info('First-run setup: ' + setupOrigin + '/setup?token=' + token)
    }
    function shutdown() {
      const timeout = setTimeout(() => process.exit(1), 10000)
      timeout.unref()
      app.close().then(
        () => process.exit(0),
        (error) => {
          console.error(error)
          process.exit(1)
        },
      )
    }
    for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, shutdown)
  } catch (error) {
    await app.close()
    throw error
  }
}
main().catch((error) => {
  console.error('Startup failed. Check configuration and prerequisites in README.md.', error)
  process.exit(1)
})
