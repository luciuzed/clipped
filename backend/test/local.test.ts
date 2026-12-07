import { it } from 'node:test'
import assert from 'node:assert/strict'
import { parseConfig } from '../src/config.js'

it('uses the loopback database port for host development', () => {
  const config = parseConfig({ LOCAL_DATABASE: 'true', CLIPPED_DB_PASSWORD: 'local-test' })
  const url = new URL(config.DATABASE_URL)
  assert.equal(url.host, '127.0.0.1:5434')
})
