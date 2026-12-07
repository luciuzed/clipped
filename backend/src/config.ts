import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { z } from 'zod'

export const origin = z.string().url().refine(value => {
  const url = URL.parse(value)
  if (!url) return false
  return ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password &&
    url.pathname === '/' && !url.search && !url.hash
}, 'Enter an HTTP or HTTPS address without a path.').transform(value => new URL(value).origin)

export function readConfig() {
  if (existsSync('.env')) process.loadEnvFile('.env')
  const env = z.object({
    DATABASE_URL: z.string().url().default('postgres://clipped:clipped@127.0.0.1:5434/clipped'),
    PORT: z.coerce.number().int().min(1).max(65535).default(3000),
    HOST: z.string().default('127.0.0.1'), PUBLIC_URL: origin.default('http://localhost:3000'),
    DATA_DIR: z.string().min(1).default('./data'), SESSION_SECRET: z.string().default(''),
    TRUST_PROXY: z.string().default('loopback').transform(value => value.split(',').map(part => part.trim()).filter(Boolean)),
    MAX_UPLOAD_MB: z.coerce.number().int().positive().max(1048576).default(2048),
    MAX_DURATION_MIN: z.coerce.number().positive().max(10080).default(120),
    DISCORD_EMBED_MAX_MB: z.coerce.number().positive().max(1048576).default(80),
  }).parse(process.env)
  return { ...env, DATA_DIR: resolve(env.DATA_DIR) }
}

export type Config = ReturnType<typeof readConfig>
