import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { origin, parseConfig } from '../src/config.js'

for (const value of ['https://clips.example', 'http://localhost:3000']) {
  it('accepts ' + value, () => {
    assert.equal(origin.parse(value + '/'), value)
  })
}
for (const value of [
  'file:///tmp',
  'not a url',
  'https://clips.example/watch',
  'https://clips.example/?x=1',
  'https://clips.example/#frag',
  'https://me:pass@clips.example',
]) {
  it('rejects ' + value, () => {
    assert.equal(origin.safeParse(value).success, false)
  })
}

describe('production configuration', () => {
  const production = {
    NODE_ENV: 'production',
    DATABASE_URL: 'postgres://clipped@db:5432/clipped',
    PUBLIC_URL: 'https://clips.example',
    SESSION_SECRET: 'a'.repeat(64),
  }

  it('trusts only configured proxy addresses', () => {
    const config = parseConfig({ ...production, TRUST_PROXY: '172.31.248.2' })
    assert.deepEqual(parseConfig(production).TRUST_PROXY, [])
    assert.deepEqual(config.TRUST_PROXY, ['172.31.248.2'])
  })
  it('encodes the Compose database password', () => {
    const password = 'raw:/?#[]@% password'
    const config = parseConfig({ ...production, DATABASE_URL: undefined, CLIPPED_DB_PASSWORD: password })
    const url = new URL(config.DATABASE_URL)
    assert.equal(url.host, 'db:5432')
    assert.equal(url.pathname, '/clipped')
    assert.equal(decodeURIComponent(url.password), password)
  })
  it('prefers an explicit database URL', () => {
    const config = parseConfig({ ...production, CLIPPED_DB_PASSWORD: 'ignored' })
    assert.equal(config.DATABASE_URL, production.DATABASE_URL)
  })
  it('accepts a LAN address', () => {
    const address = 'http://192.168.18.100:3000'
    assert.equal(parseConfig({ ...production, PUBLIC_URL: address }).PUBLIC_URL, address)
  })
  for (const override of [
    { SESSION_SECRET: 'short' },
    { DATABASE_URL: undefined },
    { DATABASE_URL: 'https://clips.example/database' },
    { PUBLIC_URL: 'ftp://clips.example' },
    { PUBLIC_URL: undefined },
  ]) {
    const field = Object.keys(override)[0]
    it('rejects a missing or invalid ' + field + ': ' + String(Object.values(override)[0]), () => {
      assert.throws(() => parseConfig({ ...production, ...override }))
    })
  }
})
it('keeps the local development defaults', () => {
  const config = parseConfig({})
  assert.equal(config.production, false)
  assert.equal(config.PUBLIC_URL, 'http://localhost:3000')
  assert.deepEqual(config.TRUST_PROXY, ['loopback'])
})
