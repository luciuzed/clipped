import { describe, expect, it } from 'vitest'
import { acceptsWriteOrigin } from '../src/request-origin.js'

describe('write request origin', () => {
  const publicUrl = 'https://clips.example'

  it('accepts localhost and HTTPS from a trusted reverse proxy', () => {
    expect(acceptsWriteOrigin('http://localhost:3000', 'http', 'localhost:3000', undefined)).toBe(true)
    expect(acceptsWriteOrigin(publicUrl, 'https', 'clips.example', 'same-origin')).toBe(true)
  })

  it('accepts HTTPS when a tunnel forwards the request over HTTP', () => {
    expect(acceptsWriteOrigin(publicUrl, 'http', 'clips.example', 'same-origin')).toBe(true)
    expect(acceptsWriteOrigin(publicUrl, 'http', 'clips.example', undefined, publicUrl)).toBe(true)
    expect(acceptsWriteOrigin(publicUrl, 'http', 'localhost:3000', 'same-origin', publicUrl)).toBe(true)
  })

  it('rejects cross-site requests and unrecognized origins', () => {
    expect(acceptsWriteOrigin(publicUrl, 'http', 'localhost:3000', 'cross-site', publicUrl)).toBe(false)
    expect(acceptsWriteOrigin(publicUrl, 'http', 'localhost:3000', undefined, publicUrl)).toBe(false)
    expect(
      acceptsWriteOrigin(
        'https://elsewhere.example',
        'http',
        'localhost:3000',
        'same-origin',
        publicUrl,
      ),
    ).toBe(false)
    expect(acceptsWriteOrigin('null', 'http', 'localhost:3000', 'same-origin', publicUrl)).toBe(false)
  })
})
