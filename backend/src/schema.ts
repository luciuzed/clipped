import { sql } from 'drizzle-orm'
import { bigint, boolean, index, integer, pgTable, text, timestamp, uniqueIndex, uuid } from 'drizzle-orm/pg-core'

export const settings = pgTable('settings', {
  id: integer().primaryKey(), instanceId: uuid('instance_id').defaultRandom().notNull(),
  publicUrl: text('public_url').notNull(), allowSignups: boolean('allow_signups').default(false).notNull(),
  initialized: boolean().default(false).notNull(),
})
export const users = pgTable('users', {
  id: uuid().defaultRandom().primaryKey(), username: text().notNull().unique(),
  passwordHash: text('password_hash').notNull(), role: text({ enum: ['admin', 'member'] }).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
})
export const sessions = pgTable('sessions', {
  digest: text().primaryKey(), userId: uuid('user_id').references(() => users.id, { onDelete: 'cascade' }).notNull(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
})

export const videos = pgTable('videos', {
  id: uuid().defaultRandom().primaryKey(),
  ownerId: uuid('owner_id').references(() => users.id).notNull(),
  slug: text().notNull().unique(),
  title: text().notNull(),
  description: text().default('').notNull(),
  sourceFilename: text('source_filename').notNull(),
  sourceSize: bigint('source_size', { mode: 'number' }).notNull(),
  sourceModified: bigint('source_modified', { mode: 'number' }).notNull(),
  uploadedBytes: bigint('uploaded_bytes', { mode: 'number' }).default(0).notNull(),
  status: text({ enum: ['uploading', 'processing', 'ready', 'failed'] }).default('uploading').notNull(),
  progress: integer().default(0).notNull(),
  error: text(),
  durationMs: integer('duration_ms'),
  sizeBytes: bigint('size_bytes', { mode: 'number' }),
  width: integer(),
  height: integer(),
  originalPath: text('original_path'),
  basePath: text('base_path'),
  thumbPath: text('thumb_path'),
  discordPath: text('discord_path'),
  discordFallback: boolean('discord_fallback').default(false).notNull(),
  jobId: uuid('job_id'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
}, table => [
  index('videos_owner_created_idx').on(table.ownerId, table.createdAt),
  uniqueIndex('videos_one_upload_per_owner').on(table.ownerId).where(sql`${table.status} = 'uploading'`),
])
