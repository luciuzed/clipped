import { eq } from 'drizzle-orm'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { acceptsWriteOrigin } from './request-origin.js'
import Fastify, { type FastifyRequest } from 'fastify'
import { drizzle } from 'drizzle-orm/postgres-js'
import { migrate } from 'drizzle-orm/postgres-js/migrator'
import postgres from 'postgres'
import { readConfig } from './config.js'
import { settings } from './schema.js'

const serverRoute = /^\/(?:api|v|g|media)(?:\/|$)/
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

async function main() {
  const env = readConfig()
  if (env.production && !process.argv.includes('--built'))
    throw new Error('Use npm start to serve the compiled app in production.')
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
    await migrate(db, { migrationsFolder: resolve('backend/migrations') })
    await db.insert(settings).values({ id: 1, publicUrl: env.PUBLIC_URL }).onConflictDoNothing()
    const [state] = await db.select().from(settings)
    app.addHook('onRequest', async (_req, reply) => {
      if (!['GET', 'HEAD', 'OPTIONS'].includes(_req.method)) {
        const source = _req.headers.origin
        const site = _req.headers['sec-fetch-site']?.toString()
        if (!source || !acceptsWriteOrigin(source, _req.protocol, _req.host, site, state.publicUrl))
          return reply.code(403).send({ error: 'Open the workspace in your browser.' })
      }
      reply.header('Referrer-Policy', 'no-referrer')
      if (env.production)
        reply
          .header('X-Content-Type-Options', 'nosniff')
          .header('Content-Security-Policy', contentPolicy)
    })
    app.get('/api/health', async (_req, reply) => {
      reply.header('Access-Control-Allow-Origin', '*')
      const [row] = await db
        .select({ instanceId: settings.instanceId })
        .from(settings)
        .where(eq(settings.id, 1))
      return { status: 'ok', database: 'connected', instanceId: row.instanceId }
    })
    let renderHtml: (req: FastifyRequest) => Promise<string>
    if (process.argv.includes('--built')) {
      const dist = resolve('frontend/dist')
      const shell = await readFile(resolve(dist, 'index.html'), 'utf8')
      renderHtml = async () => shell
      await app.register(async (scope) => {
        await scope.register(import('@fastify/static'), { root: dist })
      })
      app.setNotFoundHandler((req, reply) =>
        !serverRoute.test(req.url.split('?')[0]) &&
        req.method === 'GET' &&
        req.headers.accept?.includes('text/html')
          ? reply.type('text/html; charset=utf-8').send(shell)
          : reply.code(404).send({ error: 'Not found' }),
      )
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
      app.use((req, res, next) =>
        serverRoute.test(req.url?.split('?')[0] ?? '') ? next() : vite.middlewares(req, res, next),
      )
      renderHtml = async (req) =>
        vite.transformIndexHtml(req.url, await readFile(resolve('frontend/index.html'), 'utf8'))
      app.addHook('onClose', () => vite.close())
    }
    app.all('/api/*', async (_req, reply) => reply.code(404).send({ error: 'Unknown API route.' }))
    await app.listen({ port: env.PORT, host: env.HOST })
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
