import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import { hash, verify } from '@node-rs/argon2'
import { and, eq, gt, lt } from 'drizzle-orm'
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js'
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify'
import { z } from 'zod'
import type { Viewer, Workspace } from '@clipped/shared/types'
import { origin, type Config } from './config.js'
import { sessions, settings, users } from './schema.js'
import { registerVideos } from './videos.js'

const credentials = z.object({
  username: z.string().trim().regex(/^[a-zA-Z0-9_-]{3,32}$/, 'Use 3–32 letters, digits, dashes, or underscores.').transform(s => s.toLowerCase()),
  password: z.string().min(10, 'Use at least 10 characters for your password.').max(128),
})
const sessionAge = 60 * 60 * 24 * 7
const limit = { config: { rateLimit: { max: 12, timeWindow: '1 minute' } } }
const fail = (statusCode: number, message: string) => Object.assign(new Error(message), { statusCode })
const columns = { id: users.id, username: users.username, role: users.role }
const key = 'clipped_session'

export async function api(app: FastifyInstance, db: PostgresJsDatabase, setupToken: string, env: Config) {
  const secret = env.SESSION_SECRET
  const digest = (value: string) => (secret ? createHmac('sha256', secret) : createHash('sha256')).update(value).digest('hex')
  const fallbackHash = await hash(randomBytes(32))
  async function currentUser(req: FastifyRequest): Promise<Viewer | null> {
    const token = req.cookies[key]
    if (!token) return null
    const [user] = await db.select(columns).from(sessions).innerJoin(users, eq(sessions.userId, users.id))
      .where(and(eq(sessions.digest, digest(token)), gt(sessions.expiresAt, new Date()))).limit(1)
    return user ?? null
  }
  async function openSession(user: Viewer, req: FastifyRequest, reply: FastifyReply) {
    const token = randomBytes(32).toString('base64url')
    await db.insert(sessions).values({ digest: digest(token), userId: user.id, expiresAt: new Date(Date.now() + sessionAge * 1000) })
    reply.setCookie(key, token, { httpOnly: true, sameSite: 'lax', secure: req.protocol === 'https', path: '/', maxAge: sessionAge })
    return { user }
  }
  await db.delete(sessions).where(lt(sessions.expiresAt, new Date()))
  app.addHook('onRequest', async (req, reply) => {
    reply.header('Cache-Control', 'no-store')
    if (!['GET','HEAD','OPTIONS'].includes(req.method) && req.headers.origin !== req.protocol + '://' + req.host) {
      throw fail(403, 'Open this workspace in your browser and try again.')
    }
  })
  app.setErrorHandler((err: Error & { statusCode?: number }, _req, reply) => {
    if (err instanceof z.ZodError) return reply.code(400).send({ error: err.issues[0].message })
    const code = err.statusCode ?? 500
    if (code >= 500) app.log.error(err)
    return reply.code(code).send({ error: code >= 500 ? 'The workspace could not complete this request.' : err.message })
  })
  await registerVideos(app, db, env, currentUser)
  app.get('/health', async () => {
    const [row] = await db.select({ instanceId: settings.instanceId }).from(settings).where(eq(settings.id, 1))
    return { status: 'ok', database: 'connected', instanceId: row.instanceId }
  })
  app.get('/workspace', async (req): Promise<Workspace> => {
    const [s] = await db.select().from(settings).where(eq(settings.id, 1))
    return { needsSetup: !s.initialized, publicUrl: s.publicUrl, allowSignups: s.allowSignups, user: await currentUser(req) }
  })
  app.post('/setup', limit, async (req, reply) => {
    const input = credentials.extend({ token: z.string().min(1).max(128), publicUrl: origin }).parse(req.body)
    if (!timingSafeEqual(Buffer.from(digest(input.token)), Buffer.from(digest(setupToken)))) throw fail(403, 'Use the setup link from the server terminal.')
    const passwordHash = await hash(input.password)
    const user = await db.transaction(async tx => {
      const [s] = await tx.select().from(settings).where(eq(settings.id, 1)).for('update')
      if (s.initialized) throw fail(409, 'This workspace already has an administrator.')
      const [admin] = await tx.insert(users).values({ username: input.username, passwordHash, role: 'admin' }).returning(columns)
      await tx.update(settings).set({ initialized: true, publicUrl: input.publicUrl }).where(eq(settings.id, 1))
      return admin
    })
    return openSession(user, req, reply)
  })
  app.post('/register', limit, async (req, reply) => {
    const input = credentials.parse(req.body)
    const user = await db.transaction(async tx => {
      const [s] = await tx.select().from(settings).where(eq(settings.id, 1)).for('share')
      if (!s.initialized || !s.allowSignups) throw fail(403, 'Registration is closed.')
      const [member] = await tx.insert(users).values({ username: input.username, passwordHash: await hash(input.password), role: 'member' })
        .onConflictDoNothing().returning(columns)
      if (!member) throw fail(409, 'That username is already in use.')
      return member
    })
    return openSession(user, req, reply)
  })
  app.post('/login', limit, async (req, reply) => {
    const input = credentials.parse(req.body)
    const [candidate] = await db.select().from(users).where(eq(users.username, input.username))
    const valid = await verify(candidate?.passwordHash ?? fallbackHash, input.password)
    if (!valid || !candidate) throw fail(401, 'Check your username and password.')
    return openSession({ id: candidate.id, role: candidate.role, username: candidate.username }, req, reply)
  })
  app.post('/logout', async (req, reply) => {
    if (req.cookies[key]) await db.delete(sessions).where(eq(sessions.digest, digest(req.cookies[key])))
    reply.clearCookie(key, { path: '/' }).code(204).send()
  })
  app.patch('/settings', async req => {
    if ((await currentUser(req))?.role !== 'admin') throw fail(403, 'Administrator access is required.')
    const input = z.object({ publicUrl: origin, allowSignups: z.boolean() }).parse(req.body)
    await db.update(settings).set(input).where(eq(settings.id, 1))
    return { saved: true }
  })
}
