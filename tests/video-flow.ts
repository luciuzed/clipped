import { execFileSync } from 'node:child_process'
import { expect, request as playwrightRequest, type APIRequestContext, type Page, type TestInfo } from '@playwright/test'
import type { Clip } from '@clipped/shared/types'
import { testVideoEditor } from './editor-flow'
import { testVideoGroups } from './group-flow'
import { testProcessingWatch, testSharedWatch } from './watch-flow'

const tusVersion = { 'Tus-Resumable': '1.0.0' }

function inside(compose: string[], ...command: string[]) {
  return execFileSync('docker', [...compose, 'exec', '-T', 'app', ...command], { timeout: 30_000 })
}

async function list(request: APIRequestContext) {
  const response = await request.get('/api/videos')
  expect(response.ok()).toBe(true)
  return (await response.json() as { videos: Clip[] }).videos
}

async function waitForState(request: APIRequestContext, clipId: string, state: Clip['status']) {
  const lookup = async () => (await list(request)).find(clip => clip.id === clipId)
  await expect.poll(async () => (await lookup())?.status, { timeout: 30_000 }).toBe(state)
  return (await lookup())!
}

export async function testVideoLibrary(page: Page, anonymous: APIRequestContext, compose: string[], origin: string, info: TestInfo) {
  const request = page.request
  const headers = { origin }
  const fixture = '/tmp/clipped-odd.mkv'
  const silent = '/tmp/clipped-portrait.webm'
  inside(compose, 'ffmpeg', '-v', 'error', '-y', '-filter_threads', '1',
    '-f', 'lavfi', '-i', 'testsrc=size=257x145:rate=72',
    '-f', 'lavfi', '-i', 'sine=frequency=440', '-t', '1.25',
    '-c:v', 'ffv1', '-threads', '1', '-c:a', 'pcm_s16le', fixture)
  inside(compose, 'ffmpeg', '-v', 'error', '-y', '-filter_threads', '1',
    '-f', 'lavfi', '-i', 'testsrc2=size=144x256:rate=24', '-t', '1',
    '-c:v', 'libvpx-vp9', '-deadline', 'realtime', '-cpu-used', '8', '-threads', '1', silent)
  const oddVideo = inside(compose, 'cat', fixture)
  const portrait = inside(compose, 'cat', silent)
  const limits = await (await request.get('/api/videos')).json()
  const oversized = await request.post('/api/videos', {
    headers, data: { filename: 'oversized.mp4', size: limits.maxUploadBytes + 1, lastModified: 0 },
  })
  expect(oversized.status()).toBe(413)

  let release!: () => void
  const hold = new Promise<void>(resolve => { release = resolve })
  const uploads = '**/api/uploads/*'
  await page.route(uploads, async route => {
    if (route.request().method() === 'PATCH') await hold
    await route.continue()
  })
  const uploader = page.getByRole('dialog', { name: 'Upload video' })
  const title = 'Evening test clip'
  try {
    await page.getByRole('button', { name: 'Upload video', exact: true }).click()
    await uploader.getByLabel('Video file').setInputFiles({ name: 'odd.mkv', mimeType: 'video/x-matroska', buffer: oddVideo })
    await expect(uploader.getByLabel('Title')).toHaveValue(/odd/)
    await uploader.getByLabel('Title').fill(title)
    await uploader.getByLabel('Description').fill('Saved while the transfer was still active.')
    await uploader.getByRole('button', { name: 'Save details' }).click()
    await expect.poll(async () => (await list(request))[0]?.title).toBe(title)
    await page.screenshot({ path: info.outputPath('upload-desktop-dark.png') })
  } finally {
    release()
  }
  const [upload] = await list(request)
  const ready = await waitForState(request, upload.id, 'ready')
  await page.unroute(uploads)
  expect(ready.access).toBe('link')
  expect(ready.description).toBe('Saved while the transfer was still active.')
  expect(ready.durationMs).toBeGreaterThan(1_000)
  expect(ready.width).toBe(256)
  expect(ready.height).toBe(144)
  await expect(uploader.getByRole('status').filter({ hasText: 'Ready' })).toBeVisible()
  await uploader.getByRole('button', { name: 'Close upload' }).click()
  await expect(uploader).toBeHidden()

  const media = '/api/videos/' + ready.id
  const preview = await request.get(media + '/preview', { headers: { Range: 'bytes=0-31' } })
  expect(preview.status()).toBe(206)
  expect(preview.headers()['content-type']).toContain('video/mp4')
  expect(preview.headers()['content-range']).toBe('bytes 0-31/' + ready.sizeBytes)
  expect(await preview.body()).toHaveLength(32)
  const thumbnail = await request.get(media + '/thumbnail')
  expect(thumbnail.status()).toBe(200)
  expect(thumbnail.headers()['content-type']).toContain('image/jpeg')
  expect((await thumbnail.body()).subarray(0, 2).toString('hex')).toBe('ffd8')
  for (const url of ['/api/videos', media + '/preview', media + '/thumbnail']) {
    expect((await anonymous.get(url)).status()).toBe(401)
  }
  const probe = (name: string) => JSON.parse(inside(compose, 'ffprobe', '-v', 'error', '-of', 'json',
    '-show_streams', '/tmp/clipped-e2e/videos/' + name + '.mp4').toString())
  const encoded = probe(ready.id)
  expect(encoded.streams[0]).toMatchObject({ codec_name: 'h264', pix_fmt: 'yuv420p', sample_aspect_ratio: '1:1' })
  const [frames, time] = encoded.streams[0].avg_frame_rate.split('/').map(Number)
  expect(frames / time).toBeLessThanOrEqual(60)
  expect(encoded.streams[1]).toMatchObject({ codec_name: 'aac', channels: 2 })
  await expect(page.getByRole('button', { name: 'Play ' + title })).toBeVisible()
  await page.getByRole('button', { name: 'Play ' + title }).click()
  const video = page.getByRole('dialog').locator('video')
  await expect(video).toHaveAttribute('src', media + '/preview')
  await expect.poll(() => video.evaluate(v => v.readyState)).toBeGreaterThanOrEqual(1)
  await page.keyboard.press('Escape')
  await expect(video).toBeHidden()

  const reserve = async (filename: string, buffer: Buffer, client = request) => {
    const reservation = await client.post('/api/videos', {
      headers, data: { filename, size: buffer.length, lastModified: 1_700_000_000_000 },
    })
    expect(reservation.status()).toBe(201)
    const clip: Clip = await reservation.json()
    return { clip, upload: '/api/uploads/' + clip.id }
  }
  async function createUpload(uploadPath: string, size: number, client = request) {
    const start = await client.post(uploadPath, {
      headers: { ...headers, ...tusVersion, 'Upload-Length': String(size) },
    })
    expect(start.status()).toBe(201)
    expect(start.headers().location).toBe(uploadPath)
  }
  function sendChunk(uploadPath: string, offset: number, body: Buffer, client = request) {
    return client.patch(uploadPath, {
      headers: { ...headers, ...tusVersion, 'Content-Type': 'application/offset+octet-stream', 'Upload-Offset': String(offset) },
      data: body,
    })
  }

  function sql(statement: string) {
    return execFileSync('docker', [...compose, 'exec', '-T', 'db', 'psql', '-U', 'clipped', '-d', 'clipped',
      '-v', 'ON_ERROR_STOP=1', '-tAqc', statement], { encoding: 'utf8', timeout: 15_000 }).trim()
  }

  // Delay one dispatch so the restart cannot race against a fast conversion.
  sql(`
    CREATE FUNCTION clipped_test_hold_job() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN NEW.start_after = CURRENT_TIMESTAMP + INTERVAL '1 hour'; RETURN NEW; END;
    $$;
    CREATE TRIGGER clipped_test_hold_job BEFORE INSERT ON pgboss.job
      FOR EACH ROW WHEN (NEW.name = 'process-video') EXECUTE FUNCTION clipped_test_hold_job();
  `)
  const waiting = await reserve('queued.webm', portrait)
  await createUpload(waiting.upload, portrait.length)
  expect((await sendChunk(waiting.upload, 0, portrait)).status()).toBe(204)
  expect(await waitForState(request, waiting.clip.id, 'processing')).toBeTruthy()
  await testProcessingWatch(anonymous, waiting.clip)
  sql('DROP TRIGGER clipped_test_hold_job ON pgboss.job; DROP FUNCTION clipped_test_hold_job()')
  const pendingJob = () => sql(`
    SELECT j.id::text || ':' || j.state::text FROM pgboss.job j JOIN videos v ON j.id = v.job_id
    WHERE v.source_filename = 'queued.webm'
  `)
  const waitingJob = pendingJob()
  expect(waitingJob).toMatch(/^[a-f0-9-]+:created$/)

  const pending = await reserve('portrait.webm', portrait)
  const conflict = await request.post('/api/videos', {
    headers, data: { filename: 'another.webm', size: portrait.length, lastModified: 1_700_000_000_000 },
  })
  expect(conflict.status()).toBe(409)
  await createUpload(pending.upload, portrait.length)
  const halfway = Math.floor(portrait.length / 2)
  const partial = portrait.subarray(0, halfway)
  expect((await sendChunk(pending.upload, 0, partial)).status()).toBe(204)
  expect((await anonymous.head(pending.upload, { headers: tusVersion })).status()).toBe(401)

  const abandonedOwner = await playwrightRequest.newContext({ baseURL: origin })
  let abandonedId: string
  try {
    const registered = await abandonedOwner.post('/api/register', {
      headers, data: { username: 'expiry-fixture', password: 'expiry test password' },
    })
    expect(registered.status()).toBe(200)
    const abandoned = await reserve('abandoned.webm', portrait, abandonedOwner)
    abandonedId = abandoned.clip.id
    await createUpload(abandoned.upload, portrait.length, abandonedOwner)
    expect((await sendChunk(abandoned.upload, 0, partial, abandonedOwner)).status()).toBe(204)
    await expect.poll(async () => (await list(abandonedOwner)).find(clip => clip.id === abandonedId)?.uploadedBytes).toBe(halfway)
  } finally {
    await abandonedOwner.dispose()
  }
  const partialFile = '/tmp/clipped-e2e/tmp/' + abandonedId
  inside(compose, 'test', '-s', partialFile)
  inside(compose, 'test', '-s', partialFile + '.json')

  // Age both uploads while the app is stopped so the startup sweep sees the test timestamps.
  execFileSync('docker', [...compose, 'stop', 'app'], { timeout: 30_000 })
  const aged = sql(`
    UPDATE videos SET updated_at = CURRENT_TIMESTAMP - CASE
      WHEN id = '${abandonedId}'::uuid THEN INTERVAL '25 hours' ELSE INTERVAL '23 hours' END
    WHERE id IN ('${abandonedId}'::uuid, '${pending.clip.id}'::uuid) AND status = 'uploading'
    RETURNING id
  `)
  expect(aged.split('\n').sort()).toEqual([abandonedId, pending.clip.id].sort())
  execFileSync('docker', [...compose, 'start', 'app'], { timeout: 30_000 })
  await expect.poll(async () => {
    try { return (await anonymous.get('/api/health', { timeout: 2000 })).status() } catch { return 0 }
  }, { timeout: 90_000 }).toBe(200)
  await expect.poll(() => sql(`SELECT count(*) FROM videos WHERE id = '${abandonedId}'::uuid`)).toBe('0')
  inside(compose, 'test', '!', '-e', partialFile)
  inside(compose, 'test', '!', '-e', partialFile + '.json')
  expect(pendingJob()).toBe(waitingJob)
  sql(`
    UPDATE pgboss.job j SET start_after = CURRENT_TIMESTAMP
    FROM videos v WHERE j.id = v.job_id AND v.source_filename = 'queued.webm'
  `)
  await waitForState(request, waiting.clip.id, 'ready')
  expect((await request.delete('/api/videos/' + waiting.clip.id, { headers })).status()).toBe(204)
  const head = await request.head(pending.upload, { headers: tusVersion })
  expect(head.status()).toBe(200)
  expect(head.headers()['upload-offset']).toBe(String(halfway))
  expect((await sendChunk(pending.upload, 0, portrait.subarray(halfway))).status()).toBe(409)
  await page.reload()
  await page.getByRole('button', { name: 'Resume upload' }).click()
  const resume = page.getByRole('dialog', { name: 'Resume upload' })
  const resumedChunk = page.waitForRequest(candidate => candidate.method() === 'PATCH' &&
    new URL(candidate.url()).pathname === pending.upload)
  await resume.getByLabel('Video file').evaluate((input: HTMLInputElement, value) => {
    const transfer = new DataTransfer()
    const data = Uint8Array.from(atob(value.encoded), char => char.charCodeAt(0))
    transfer.items.add(new File([data], value.filename, { type: 'video/webm', lastModified: value.lastModified }))
    input.files = transfer.files
    input.dispatchEvent(new Event('change', { bubbles: true }))
  }, { filename: 'portrait.webm', lastModified: 1_700_000_000_000, encoded: portrait.toString('base64') })
  expect((await resumedChunk).headers()['upload-offset']).toBe(String(halfway))
  const portraitReady = await waitForState(request, pending.clip.id, 'ready')
  expect(portraitReady).toMatchObject({ width: 144, height: 256 })
  expect(probe(portraitReady.id).streams).toHaveLength(1)
  await expect(resume.getByRole('status').filter({ hasText: 'Ready' })).toBeVisible()
  await resume.getByRole('button', { name: 'Close upload' }).click()

  const invalid = Buffer.from('Invalid video data')
  const broken = await reserve('broken.mp4', invalid)
  await createUpload(broken.upload, invalid.length)
  expect((await sendChunk(broken.upload, 0, invalid)).status()).toBe(204)
  expect((await waitForState(request, broken.clip.id, 'failed')).error).toBeTruthy()
  expect((await request.post('/api/videos/' + broken.clip.id + '/retry', { headers })).ok()).toBe(true)
  expect((await waitForState(request, broken.clip.id, 'failed')).error).toBeTruthy()
  expect((await request.delete('/api/videos/' + broken.clip.id, { headers })).status()).toBe(204)

  const cancelled = await reserve('cancel.webm', portrait)
  await createUpload(cancelled.upload, portrait.length)
  expect((await sendChunk(cancelled.upload, 0, portrait.subarray(0, halfway))).status()).toBe(204)
  await page.reload()
  await page.getByRole('button', { name: 'Resume upload' }).click()
  const cancel = page.getByRole('dialog', { name: 'Resume upload' })
  await cancel.getByRole('button', { name: 'Close upload' }).click()
  await expect(cancel.getByRole('heading', { name: 'Cancel this upload?' })).toBeVisible()
  await cancel.getByRole('button', { name: 'Cancel upload', exact: true }).click()
  await expect(cancel).toBeHidden()
  expect((await request.head(cancelled.upload, { headers: tusVersion })).status()).toBe(404)
  inside(compose, 'test', '!', '-e', '/tmp/clipped-e2e/tmp/' + cancelled.clip.id)

  await page.reload()
  await expect(page.getByRole('button', { name: 'Play ' + title })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Play ' + portraitReady.title })).toBeVisible()
  for (const name of [title, portraitReady.title]) {
    const image = page.getByRole('article', { name, exact: true }).locator('img')
    await expect.poll(() => image.evaluate((element: HTMLImageElement) => element.naturalWidth)).toBeGreaterThan(0)
  }
  const card = page.getByRole('article', { name: title, exact: true })
  const actions = [
    card.getByRole('button', { name: 'Play ' + title }),
    card.getByRole('button', { name: 'Copy link' }),
    card.getByRole('link', { name: 'Edit video ' + title }),
    card.getByRole('button', { name: 'Edit ' + title, exact: true }),
    card.getByRole('button', { name: 'Delete ' + title, exact: true }),
  ]
  const desktop = page.viewportSize()!
  for (const width of [desktop.width, 360]) {
    await page.setViewportSize({ width, height: desktop.height })
    const [play, copy, editVideo, editDetails, remove] = await Promise.all(actions.map(action => action.boundingBox()))
    if (!play || !copy || !editVideo || !editDetails || !remove) throw new Error('A clip card action is missing.')
    expect(play.y).toBeCloseTo(copy.y, 0)
    expect(play.x).toBeLessThan(copy.x)
    expect(editVideo.y).toBeGreaterThan(play.y)
    expect(editVideo.y).toBeCloseTo(editDetails.y, 0)
    expect(editDetails.y).toBeCloseTo(remove.y, 0)
    expect(editVideo.x).toBeLessThan(editDetails.x)
    expect(editDetails.x).toBeLessThan(remove.x)
  }
  await page.setViewportSize(desktop)
  await page.screenshot({ path: info.outputPath('library-populated-desktop-dark.png') })
  await testVideoGroups(page, anonymous, compose, origin, ready, portraitReady, info)
  await testVideoEditor(page, anonymous, compose, origin, ready, sql, info)
  await page.getByRole('button', { name: 'Edit ' + title }).click()
  const editor = page.getByRole('dialog', { name: 'Edit video details' })
  await editor.getByLabel('Title').fill('Evening clip, revised')
  await editor.getByRole('button', { name: 'Save details' }).click()
  await page.getByRole('button', { name: 'Delete Evening clip, revised' }).click()
  await page.getByRole('dialog', { name: 'Delete video?' }).getByRole('button', { name: 'Delete video', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Play Evening clip, revised' })).toHaveCount(0)
  expect((await request.get(media + '/preview')).status()).toBe(404)
  for (const path of [
    'tmp/' + ready.id, 'tmp/' + ready.id + '.json', 'originals/' + ready.id,
    'videos/' + ready.id + '.mp4', 'videos/' + ready.id + '-discord.mp4', 'thumbs/' + ready.id + '.jpg',
  ]) inside(compose, 'test', '!', '-e', '/tmp/clipped-e2e/' + path)
  return testSharedWatch(page, anonymous, origin, portraitReady, info)
}
