import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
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
    assert.ok(html.includes('<title>&lt;script&gt;bad()&lt;/script&gt; | Clipped</title>'))
    assert.ok(html.includes('property="og:description" content="&quot; onload=&quot;bad() &amp; hi"'))
    assert.ok(!html.includes('<script>'))
  })

  it('caps embed fields by UTF-8 bytes without splitting characters', () => {
    const html = watchMetadata({ ...clip, title: '😀'.repeat(20), description: '界'.repeat(120) })
    assert.ok(html.includes(`property="og:title" content="${'😀'.repeat(17)}"`))
    assert.ok(html.includes(`property="og:description" content="${'界'.repeat(116)}"`))
  })

  it('describes the smaller Discord copy and the base thumbnail independently', () => {
    const html = watchMetadata({
      ...clip,
      discordPath: 'videos/example-discord.mp4',
      discordWidth: 108,
      discordHeight: 192,
    })
    assert.ok(html.includes('property="og:url" content="https://clips.example/v/example-clip?v=4"'))
    assert.ok(
      html.includes(
        'property="og:video:secure_url" content="https://clips.example/media/example-clip/discord.mp4?v=4"',
      ),
    )
    assert.ok(html.includes('property="og:video:height" content="192"'))
    assert.ok(html.includes('property="og:image:height" content="256"'))
  })

  for (const options of [
    { publicUrl: 'http://localhost:3000' },
    { publicUrl: 'https://127.0.0.1:3000' },
    { discordFallback: true },
    { discordPath: 'videos/example-discord.mp4' },
  ]) {
    it('falls back to an image for ' + JSON.stringify(options), () => {
      const html = watchMetadata({ ...clip, ...options })
      assert.ok(html.includes('name="twitter:card" content="summary_large_image"'))
      assert.ok(html.includes('property="og:image"'))
      assert.ok(!html.includes('property="og:video"'))
    })
  }
  it('omits media metadata before processing completes', () => {
    const html = watchMetadata({ ...clip, status: 'processing' })
    assert.ok(html.includes('property="og:title"'))
    assert.ok(!html.includes('property="og:image"'))
    assert.ok(!html.includes('property="og:video"'))
  })

  it('omits share metadata when the owner opens a private video or the video is unavailable', () => {
    assert.equal(watchMetadata({ ...clip, access: 'private' }), '<title>Evening clip | Clipped</title>')
    assert.equal(watchMetadata(), '<title>Video unavailable | Clipped</title>')
  })
})
