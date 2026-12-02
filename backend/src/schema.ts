import { sql } from 'drizzle-orm'
import {
  bigint,
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core'
import type { VideoEdit } from '@clipped/shared/types'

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
export const groups = pgTable(
  'groups',
  {
    id: uuid().defaultRandom().primaryKey(),
    ownerId: uuid('owner_id')
      .references(() => users.id)
      .notNull(),
    slug: text().unique().notNull(),
    name: text().notNull(),
    access: text({ enum: ['private', 'public'] })
      .default('private')
      .notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index('groups_owner_created_idx').on(table.ownerId, table.createdAt)],
)

export type BaseMetadata = {
  durationMs: number
  width: number
  height: number
  sizeBytes: number
  thumbPath: string
  discordPath: string | null
  discordWidth: number | null
  discordHeight: number | null
  discordFallback: boolean
}

export const videos = pgTable(
  'videos',
  {
    id: uuid().defaultRandom().primaryKey(),
    ownerId: uuid('owner_id')
      .references(() => users.id)
      .notNull(),
    slug: text().notNull().unique(),
    access: text({ enum: ['link', 'private'] })
      .default('link')
      .notNull(),
    version: integer().default(1).notNull(),
    groupId: uuid('group_id').references(() => groups.id, { onDelete: 'set null' }),
    groupPosition: integer('group_position'),
    title: text().notNull(),
    description: text().default('').notNull(),
    sourceFilename: text('source_filename').notNull(),
    sourceSize: bigint('source_size', { mode: 'number' }).notNull(),
    sourceModified: bigint('source_modified', { mode: 'number' }).notNull(),
    uploadedBytes: bigint('uploaded_bytes', { mode: 'number' }).default(0).notNull(),
    status: text({ enum: ['uploading', 'processing', 'ready', 'failed'] })
      .default('uploading')
      .notNull(),
    progress: integer().default(0).notNull(),
    error: text(),
    durationMs: integer('duration_ms'),
    sizeBytes: bigint('size_bytes', { mode: 'number' }),
    width: integer(),
    height: integer(),
    originalPath: text('original_path'),
    basePath: text('base_path'),
    outputPath: text('output_path'),
    outputId: uuid('output_id'),
    baseMetadata: jsonb('base_metadata').$type<BaseMetadata>(),
    editJson: jsonb('edit_json').$type<VideoEdit>(),
    pendingEdit: jsonb('pending_edit').$type<VideoEdit>(),
    editStatus: text('edit_status', { enum: ['idle', 'rendering', 'failed'] })
      .default('idle')
      .notNull(),
    editProgress: integer('edit_progress').default(0).notNull(),
    editError: text('edit_error'),
    thumbPath: text('thumb_path'),
    discordPath: text('discord_path'),
    discordWidth: integer('discord_width'),
    discordHeight: integer('discord_height'),
    discordFallback: boolean('discord_fallback').default(false).notNull(),
    jobId: uuid('job_id'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('videos_owner_created_idx').on(table.ownerId, table.createdAt),
    index('videos_group_position_idx').on(table.groupId, table.groupPosition),
    uniqueIndex('videos_one_upload_per_owner')
      .on(table.ownerId)
      .where(sql`${table.status} = 'uploading'`),
  ],
)

export const audioAssets = pgTable(
  'audio_assets',
  {
    id: uuid().defaultRandom().primaryKey(),
    videoId: uuid('video_id')
      .references(() => videos.id, { onDelete: 'cascade' })
      .notNull(),
    path: text().notNull(),
    filename: text().notNull(),
    contentType: text('content_type').default('audio/mpeg').notNull(),
    durationMs: integer('duration_ms').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index('audio_assets_video_idx').on(table.videoId)],
)
