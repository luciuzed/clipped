import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import Fastify, { type FastifyRequest } from 'fastify'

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
  const env = {
    PORT: Number(process.env.PORT || 3000),
    HOST: '127.0.0.1',
    PUBLIC_URL: 'http://localhost:3000',
    production: process.env.NODE_ENV === 'production',
    trustProxy: false,
  }
  if (env.production && !process.argv.includes('--built'))
    throw new Error('Use npm start to serve the compiled app in production.')
  const app = Fastify({
    trustProxy: env.trustProxy,
    requestTimeout: env.production ? 600_000 : 0,
  })
  try {
    app.get('/api/health', async () => ({ status: 'ok' }))
    app.addHook('onRequest', async (_req, reply) => {
      reply.header('Referrer-Policy', 'no-referrer')
      if (env.production)
        reply
          .header('X-Content-Type-Options', 'nosniff')
          .header('Content-Security-Policy', contentPolicy)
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
          allowedHosts: [new URL(env.PUBLIC_URL).hostname, '.trycloudflare.com'],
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
