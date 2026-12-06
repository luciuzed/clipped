import { describe, expect, it } from 'vitest'
import { origin } from '../src/config.js'

describe('workspace public URL', () => {
  it.each(['https://clips.example', 'http://localhost:3000'])('accepts the origin %s', value => {
    expect(origin.parse(value + '/')).toBe(value)
  })
  it.each(['file:///tmp', 'not a url', 'https://clips.example/watch', 'https://clips.example/?x=1', 'https://clips.example/#frag', 'https://me:pass@clips.example'])('rejects %s', value => {
    expect(origin.safeParse(value).success).toBe(false)
  })
})
