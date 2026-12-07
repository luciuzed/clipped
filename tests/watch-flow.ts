import { expect, type APIRequestContext, type Page, type TestInfo } from '@playwright/test'
import type { Clip } from '@clipped/shared/types'

const discordbot = { 'User-Agent': 'Discordbot/2.0' }

export async function testDomainCheck(page: Page, origin: string) {
  const urlField = page.getByLabel('Public URL')
  const check = page.getByRole('button', { name: 'Check domain' })
  await check.click()
  await expect(page.getByText('This address reaches your Clipped workspace.')).toBeVisible()
  await expect(page.getByText(/discord.*https|https.*discord/i)).toBeVisible()

  const foreignOrigin = 'https://different-clipped.example'
  await page.route(foreignOrigin + '/api/health', route => route.fulfill({
    json: { status: 'ok', database: 'connected', instanceId: '00000000-0000-4000-8000-000000000000' },
    headers: { 'Access-Control-Allow-Origin': '*' },
  }))
  await urlField.fill(foreignOrigin)
  await check.click()
  await expect(page.getByText('This address points to a different Clipped workspace.')).toBeVisible()
  await urlField.fill(origin)
  await page.unroute(foreignOrigin + '/api/health')
}

export async function testProcessingWatch(anonymous: APIRequestContext, clip: Clip) {
  const response = await anonymous.get('/v/' + clip.slug, { headers: discordbot, maxRedirects: 0 })
  expect(response.status()).toBe(200)
  expect(await response.text()).not.toContain('og:video')
  expect((await anonymous.get('/media/' + clip.slug + '/video.mp4')).status()).toBe(404)
}

export async function testPrivateWatch(request: APIRequestContext, clip: Clip) {
  const response = await request.get('/v/' + clip.slug, { headers: discordbot, maxRedirects: 0 })
  expect(response.status()).toBe(404)
  const html = await response.text()
  expect(html).not.toContain('og:')
  expect(html).not.toContain(clip.title)
  expect(html).not.toContain(clip.description)
  for (const suffix of ['video.mp4', 'discord.mp4', 'thumbnail.jpg']) {
    expect((await request.head('/media/' + clip.slug + '/' + suffix)).status()).toBe(404)
  }
  expect((await request.get('/api/watch/' + clip.slug)).status()).toBe(404)
}

async function inspectMeta(page: Page, html: string) {
  return page.evaluate(source => {
    const document = new DOMParser().parseFromString(source, 'text/html')
    const tags = Object.fromEntries(Array.from(document.querySelectorAll<HTMLMetaElement>('meta')).map(meta => [
      meta.getAttribute('property') || meta.name, meta.content,
    ]))
    return { tags, includesUnexpectedScript: Boolean(document.querySelector('#clipped-test-script')) }
  }, html)
}

export async function testSharedWatch(page: Page, anonymous: APIRequestContext, origin: string, clip: Clip, info: TestInfo) {
  expect(clip.access).toBe('link')
  expect(clip.slug).toMatch(/^[A-Za-z0-9_-]{12}$/)
  const watchPath = '/v/' + clip.slug
  const mediaPath = '/media/' + clip.slug + '/video.mp4'
  const thumbnailPath = '/media/' + clip.slug + '/thumbnail.jpg'
  const httpsOrigin = 'https://clipped.example'
  const editor = page.getByRole('dialog', { name: 'Edit video details' })
  const headers = { origin }
  const title = 'Portrait <script id="clipped-test-script">bad</script> ' + '🎞'.repeat(24)
  const description = 'A preview with "quotes" & <br> in its description. ' + '🌿'.repeat(100)

  await page.getByRole('button', { name: 'Edit ' + clip.title }).click()
  await expect(editor.getByLabel('Access')).toHaveValue('link')
  await editor.getByLabel('Title').fill(title)
  await editor.getByLabel('Description').fill(description)
  await editor.getByRole('button', { name: 'Save details' }).click()
  const card = page.getByRole('article', { name: title, exact: true })
  await expect(card).toBeVisible()
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write'], { origin })
  await page.bringToFront()
  await card.getByRole('button', { name: 'Copy link' }).click()
  await expect(card.getByRole('button', { name: 'Copied' })).toBeVisible()
  const updated = (await (await page.request.get('/api/videos')).json() as { videos: Clip[] }).videos.find(row => row.id === clip.id)!
  expect(updated.version).toBeGreaterThan(clip.version)
  const versionQuery = '?v=' + updated.version
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(origin + watchPath + versionQuery)

  const byteRange = await anonymous.get(mediaPath + versionQuery, { headers: { Range: 'bytes=0-31' } })
  expect(byteRange.status()).toBe(206)
  expect(byteRange.headers()).toMatchObject({
    'accept-ranges': 'bytes',
    'content-length': '32',
    'content-range': 'bytes 0-31/' + clip.sizeBytes,
    'content-type': 'video/mp4',
  })
  expect(byteRange.headers()['content-disposition']).toMatch(/^inline\b/)
  expect(await byteRange.body()).toHaveLength(32)
  const fullHead = await anonymous.head(mediaPath + versionQuery)
  expect(fullHead.status()).toBe(200)
  expect(fullHead.headers()['content-length']).toBe(String(clip.sizeBytes))
  expect(await fullHead.body()).toHaveLength(0)
  const imageHead = await anonymous.head(thumbnailPath + versionQuery)
  expect(imageHead.status()).toBe(200)
  expect(imageHead.headers()['content-type']).toBe('image/jpeg')

  const browser = page.context().browser()!
  const guest = await browser.newContext({ viewport: { width: 360, height: 800 } })
  try {
    await guest.route('**/api/workspace', route => route.fulfill({
      status: 503, json: { error: 'Workspace unavailable.' },
    }))
    const watch = await guest.newPage()
    const response = await watch.goto(origin + watchPath + versionQuery)
    expect(response?.status()).toBe(200)
    await expect(watch.getByRole('heading', { level: 1, name: title, exact: true })).toBeVisible()
    await expect(watch.getByText('By owner', { exact: true })).toBeVisible()
    await expect(watch.getByRole('complementary')).toHaveCount(0)
    const player = watch.locator('video')
    await expect(player).toHaveAttribute('controls', '')
    await expect(player).toHaveAttribute('playsinline', '')
    expect((await player.getAttribute('poster'))?.startsWith(thumbnailPath)).toBe(true)
    await expect.poll(() => player.evaluate((video: HTMLVideoElement) => video.readyState)).toBeGreaterThanOrEqual(1)
    expect(await player.evaluate(async (video: HTMLVideoElement) => {
      await new Promise<void>(resolve => {
        video.addEventListener('seeked', () => resolve(), { once: true })
        video.currentTime = video.duration / 2
      })
      return video.currentTime
    })).toBeGreaterThan(0)
    await player.evaluate((video: HTMLVideoElement) => {
      video.addEventListener('keydown', () => { void video.requestFullscreen() }, { once: true })
    })
    await player.press('f')
    await expect.poll(() => player.evaluate(video => document.fullscreenElement === video)).toBe(true)
    await watch.evaluate(() => document.exitFullscreen())
    expect(await watch.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    expect((await guest.cookies()).some(cookie => cookie.name === 'clipped_session')).toBe(false)
    await watch.screenshot({ path: info.outputPath('public-watch-mobile-dark.png'), fullPage: true })
    await watch.setViewportSize({ width: 1280, height: 800 })
    await watch.screenshot({ path: info.outputPath('public-watch-desktop-dark.png'), fullPage: true })
  } finally {
    await guest.close()
  }

  const httpWatch = await anonymous.get(watchPath, { headers: discordbot, maxRedirects: 0 })
  expect(httpWatch.status()).toBe(200)
  const local = await inspectMeta(page, await httpWatch.text())
  expect(local.tags['og:url']).toBe(origin + watchPath + versionQuery)
  expect(local.tags['og:video']).toBeUndefined()

  expect((await page.request.patch('/api/settings', {
    headers, data: { publicUrl: httpsOrigin, allowSignups: true },
  })).ok()).toBe(true)
  try {
    const response = await anonymous.get(watchPath, { headers: discordbot, maxRedirects: 0 })
    expect(response.status()).toBe(200)
    const html = await response.text()
    expect(html).toContain('&lt;script')
    const { tags, includesUnexpectedScript } = await inspectMeta(page, html)
    expect(includesUnexpectedScript).toBe(false)
    expect(tags['og:title']).toContain('<script')
    expect(tags['og:description']).toContain('<br>')
    expect(Buffer.byteLength(tags['og:title'])).toBeLessThanOrEqual(70)
    expect(Buffer.byteLength(tags['og:description'])).toBeLessThanOrEqual(350)
    expect(tags['og:title'] + tags['og:description']).not.toContain('\uFFFD')
    expect(tags).toMatchObject({
      'og:site_name': 'Clipped',
      'og:type': 'video.other',
      'og:url': httpsOrigin + watchPath + versionQuery,
      'og:image': httpsOrigin + thumbnailPath + versionQuery,
      'og:image:width': String(clip.width),
      'og:image:height': String(clip.height),
      'og:video': httpsOrigin + mediaPath + versionQuery,
      'og:video:url': httpsOrigin + mediaPath + versionQuery,
      'og:video:secure_url': httpsOrigin + mediaPath + versionQuery,
      'og:video:type': 'video/mp4',
      'og:video:width': String(clip.width),
      'og:video:height': String(clip.height),
      'twitter:card': 'player',
      'twitter:player': httpsOrigin + watchPath + versionQuery,
      'twitter:player:stream': httpsOrigin + mediaPath + versionQuery,
      'twitter:player:stream:content_type': 'video/mp4',
      'twitter:player:width': String(clip.width),
      'twitter:player:height': String(clip.height),
    })
    expect(tags['theme-color'].toLowerCase()).toBe('#06071b')
  } finally {
    expect((await page.request.patch('/api/settings', {
      headers, data: { publicUrl: origin, allowSignups: true },
    })).ok()).toBe(true)
  }

  await card.getByRole('button', { name: 'Edit ' + title }).click()
  await editor.getByLabel('Access').selectOption('private')
  await editor.getByRole('button', { name: 'Save details' }).click()
  await expect(card.getByRole('button', { name: 'Copy link' })).toHaveCount(0)
  await testPrivateWatch(anonymous, updated)
  expect((await page.request.get(watchPath)).status()).toBe(200)
  expect((await page.request.head(mediaPath)).status()).toBe(200)
  const missing = await anonymous.get('/v/unusedSlug_x', { headers: discordbot, maxRedirects: 0 })
  expect(missing.status()).toBe(404)
  expect(await missing.text()).not.toContain('og:')
  return updated
}
