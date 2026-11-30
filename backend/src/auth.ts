import { createHash, createHmac } from 'node:crypto'
import { and, eq, gt } from 'drizzle-orm'
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js'
import type { FastifyRequest } from 'fastify'
import type { Viewer } from '@clipped/shared/types'
import { sessions, users } from './schema.js'

export const sessionCookie = 'clipped_session'
export const viewerColumns = { id: users.id, username: users.username, role: users.role }

export function createSessionAuth(db: PostgresJsDatabase, secret: string) {
  function digest(value: string) {
    return (secret ? createHmac('sha256', secret) : createHash('sha256')).update(value).digest('hex')
  }

  async function currentUser(req: FastifyRequest): Promise<Viewer | null> {
    const token = req.cookies[sessionCookie]
    if (!token) return null
    const [user] = await db
      .select(viewerColumns)
      .from(sessions)
      .innerJoin(users, eq(sessions.userId, users.id))
      .where(and(eq(sessions.digest, digest(token)), gt(sessions.expiresAt, new Date())))
      .limit(1)
    return user ?? null
  }

  return { digest, currentUser }
}
