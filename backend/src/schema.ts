import { boolean, integer, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core'

export const settings = pgTable('settings', {
  id: integer().primaryKey(),
  instanceId: uuid('instance_id').defaultRandom().notNull(),
  publicUrl: text('public_url').notNull(),
  allowSignups: boolean('allow_signups').default(false).notNull(),
  initialized: boolean().default(false).notNull(),
})
export const users = pgTable('users', {
  id: uuid().defaultRandom().primaryKey(),
  username: text().notNull().unique(),
  passwordHash: text('password_hash').notNull(),
  role: text({ enum: ['admin', 'member'] }).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
})
export const sessions = pgTable('sessions', {
  digest: text().primaryKey(),
  userId: uuid('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
})
