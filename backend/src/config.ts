import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { z } from 'zod'

export const origin = z
  .string()
  .url()
  .refine((value) => {
    const url = URL.parse(value)
    if (!url) return false
    return (
      ['http:', 'https:'].includes(url.protocol) &&
      !url.username &&
      !url.password &&
      url.pathname === '/' &&
      !url.search &&
      !url.hash
    )
  }, 'Enter an HTTP or HTTPS address without a path.')
  .transform((value) => new URL(value).origin)

export function parseConfig(values: NodeJS.ProcessEnv) {
  const production = values.NODE_ENV === 'production'
  const databaseUrl = z
    .string()
    .url()
    .refine((value) => /^postgres(?:ql)?:\/\//.test(value), 'Enter a PostgreSQL connection URL.')
  let connectionString = values.DATABASE_URL
  if (!connectionString && values.CLIPPED_DB_PASSWORD) {
    const host = values.LOCAL_DATABASE === 'true' && !production ? '127.0.0.1:5434' : 'db:5432'
    const password = encodeURIComponent(values.CLIPPED_DB_PASSWORD)
    connectionString = 'postgres://clipped:' + password + '@' + host + '/clipped'
  }
  const env = z
    .object({
      DATABASE_URL: production
        ? databaseUrl
        : databaseUrl.default('postgres://clipped@127.0.0.1:5434/clipped'),
      PORT: z.coerce.number().int().min(1).max(65535).default(3000),
      HOST: z.string().default('127.0.0.1'),
      PUBLIC_URL: production ? origin : origin.default('http://localhost:3000'),
      DATA_DIR: z.string().min(1).default('./data'),
      SESSION_SECRET: production
        ? z.string().min(32, 'Set a session secret of at least 32 characters.')
        : z.string().default(''),
      TRUST_PROXY: z
        .string()
        .default(production ? '' : 'loopback')
        .transform((value) =>
          value
            .split(',')
            .map((part) => part.trim())
            .filter(Boolean),
        ),
      MAX_UPLOAD_MB: z.coerce.number().int().positive().max(1048576).default(2048),
      MAX_DURATION_MIN: z.coerce.number().positive().max(10080).default(120),
      DISCORD_EMBED_MAX_MB: z.coerce.number().positive().max(1048576).default(80),
    })
    .parse({ ...values, DATABASE_URL: connectionString })
  return { ...env, production, DATA_DIR: resolve(env.DATA_DIR) }
}

export function readConfig() {
  if (existsSync('.env')) process.loadEnvFile('.env')
  return parseConfig(process.env)
}

export type Config = ReturnType<typeof readConfig>
