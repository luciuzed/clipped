import { describe, expect, it } from 'vitest'
import { watchMetadata } from '../src/watch.js'

const clip: NonNullable<Parameters<typeof watchMetadata>[0]> = {
  slug: 'example-clip',
  ownerId: 'owner',
  title: 'Evening clip',
  description: 'A short video.',
  createdAt: new Date('2026-12-06T10:00:00Z'),
  status: 'ready',
  access: 'link',
  version: 4,
  groupId: null,
  basePath: 'videos/example.mp4',
  thumbPath: 'thumbs/example.jpg',
  discordPath: null,
  discordFallback: false,
  width: 144,
  height: 256,
  discordWidth: null,
  discordHeight: null,
  durationMs: 1600,
  publicUrl: 'https://clips.example',
  uploader: 'uploader',
}

describe('watch page metadata', () => {
  it('escapes user content in titles and attributes', () => {
    const html = watchMetadata({
      ...clip,
      title: '<script>bad()</script>',
      description: '" onload="bad() & hi',
    })
    expect(html).toContain('<title>&lt;script&gt;bad()&lt;/script&gt; | Clipped</title>')
    expect(html).toContain('property="og:description" content="&quot; onload=&quot;bad() &amp; hi"')
    expect(html).not.toContain('<script>')
  })

  it('caps embed fields by UTF-8 bytes without splitting characters', () => {
    const html = watchMetadata({ ...clip, title: '😀'.repeat(20), description: '界'.repeat(120) })
    expect(html).toContain(`property="og:title" content="${'😀'.repeat(17)}"`)
    expect(html).toContain(`property="og:description" content="${'界'.repeat(116)}"`)
  })

  it('describes the smaller Discord copy and the base thumbnail independently', () => {
    const html = watchMetadata({
      ...clip,
      discordPath: 'videos/example-discord.mp4',
      discordWidth: 108,
      discordHeight: 192,
    })
    expect(html).toContain('property="og:url" content="https://clips.example/v/example-clip?v=4"')
    expect(html).toContain(
      'property="og:video:secure_url" content="https://clips.example/media/example-clip/discord.mp4?v=4"',
    )
    expect(html).toContain('property="og:video:height" content="192"')
    expect(html).toContain('property="og:image:height" content="256"')
  })

  it.each([
    { publicUrl: 'http://localhost:3000' },
    { publicUrl: 'https://127.0.0.1:3000' },
    { discordFallback: true },
    { discordPath: 'videos/example-discord.mp4' },
  ])('emits an image preview when inline playback is unavailable (%j)', (options) => {
    const html = watchMetadata({ ...clip, ...options })
    expect(html).toContain('name="twitter:card" content="summary_large_image"')
    expect(html).toContain('property="og:image"')
    expect(html).not.toContain('property="og:video"')
  })

  it('omits media metadata before processing completes', () => {
    const html = watchMetadata({ ...clip, status: 'processing' })
    expect(html).toContain('property="og:title"')
    expect(html).not.toContain('property="og:image"')
    expect(html).not.toContain('property="og:video"')
  })

  it('omits share metadata when the owner opens a private video or the video is unavailable', () => {
    expect(watchMetadata({ ...clip, access: 'private' })).toBe('<title>Evening clip | Clipped</title>')
    expect(watchMetadata()).toBe('<title>Video unavailable | Clipped</title>')
  })
})
