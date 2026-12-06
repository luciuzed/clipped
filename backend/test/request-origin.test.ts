import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { acceptsWriteOrigin } from '../src/request-origin.js'

describe('write request origin', () => {
  const publicUrl = 'https://clips.example'

  it('accepts localhost and HTTPS from a trusted reverse proxy', () => {
    assert.equal(acceptsWriteOrigin('http://localhost:3000', 'http', 'localhost:3000', undefined), true)
    assert.equal(acceptsWriteOrigin(publicUrl, 'https', 'clips.example', 'same-origin'), true)
  })

  it('accepts HTTPS when a tunnel forwards the request over HTTP', () => {
    assert.equal(acceptsWriteOrigin(publicUrl, 'http', 'clips.example', 'same-origin'), true)
    assert.equal(acceptsWriteOrigin(publicUrl, 'http', 'clips.example', undefined, publicUrl), true)
    assert.equal(acceptsWriteOrigin(publicUrl, 'http', 'localhost:3000', 'same-origin', publicUrl), true)
  })

  it('rejects cross-site requests and unrecognized origins', () => {
    assert.equal(acceptsWriteOrigin(publicUrl, 'http', 'localhost:3000', 'cross-site', publicUrl), false)
    assert.equal(acceptsWriteOrigin(publicUrl, 'http', 'localhost:3000', undefined, publicUrl), false)
    assert.equal(
      acceptsWriteOrigin(
        'https://elsewhere.example',
        'http',
        'localhost:3000',
        'same-origin',
        publicUrl,
      ),
      false,
    )
    assert.equal(acceptsWriteOrigin('null', 'http', 'localhost:3000', 'same-origin', publicUrl), false)
  })
})
