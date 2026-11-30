import { describe, expect, it } from 'vitest'
import { origin, parseConfig } from '../src/config.js'

describe('workspace public URL', () => {
  it.each(['https://clips.example', 'http://localhost:3000'])('accepts the origin %s', (value) => {
    expect(origin.parse(value + '/')).toBe(value)
  })
  it.each([
    'file:///tmp',
    'not a url',
    'https://clips.example/watch',
    'https://clips.example/?x=1',
    'https://clips.example/#frag',
    'https://me:pass@clips.example',
  ])('rejects %s', (value) => {
    expect(origin.safeParse(value).success).toBe(false)
  })
})

describe('production configuration', () => {
  const production = {
    NODE_ENV: 'production',
    DATABASE_URL: 'postgres://clipped:password@db:5432/clipped',
    PUBLIC_URL: 'https://clips.example',
    SESSION_SECRET: 'a'.repeat(64),
  }

  it('uses production mode and trusts only configured proxy addresses', () => {
    expect(parseConfig(production)).toMatchObject({ production: true, TRUST_PROXY: [] })
    expect(parseConfig({ ...production, TRUST_PROXY: '172.31.248.2' }).TRUST_PROXY).toEqual([
      '172.31.248.2',
    ])
  })

  it('supports LAN HTTP and encodes the Compose database password', () => {
    const password = 'raw:/?#[]@% password'
    const config = parseConfig({
      ...production,
      PUBLIC_URL: 'http://192.168.18.100:3000',
      DATABASE_URL: undefined,
      CLIPPED_DB_PASSWORD: password,
    })
    expect(config.PUBLIC_URL).toBe('http://192.168.18.100:3000')
    const database = new URL(config.DATABASE_URL)
    expect(database.host).toBe('db:5432')
    expect(database.pathname).toBe('/clipped')
    expect(decodeURIComponent(database.password)).toBe(password)
    expect(parseConfig({ ...production, CLIPPED_DB_PASSWORD: password }).DATABASE_URL).toBe(
      production.DATABASE_URL,
    )
  })

  it.each([
    { SESSION_SECRET: 'short' },
    { DATABASE_URL: undefined },
    { DATABASE_URL: 'https://clips.example/database' },
    { PUBLIC_URL: 'ftp://clips.example' },
    { PUBLIC_URL: undefined },
  ])('rejects incomplete or insecure production settings (%j)', (override) => {
    expect(() => parseConfig({ ...production, ...override })).toThrow()
  })

  it('keeps the local development defaults', () => {
    expect(parseConfig({})).toMatchObject({
      production: false,
      PUBLIC_URL: 'http://localhost:3000',
      TRUST_PROXY: ['loopback'],
    })
  })
})
