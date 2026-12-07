import { execFileSync } from 'node:child_process'
import { expect, type APIRequestContext, type Page, type TestInfo } from '@playwright/test'
import type { AudioAsset, Clip, EditorClip, VideoEdit, WatchClip } from '@clipped/shared/types'

export async function testVideoEditor(
  page: Page, anonymous: APIRequestContext, compose: string[], origin: string, clip: Clip,
  sql: (statement: string) => string, info: TestInfo,
) {
  const owner = page.request
  const headers = { origin }
  const clipApi = '/api/videos/' + clip.id
  const editor = clipApi + '/editor'
  const audioApi = clipApi + '/audio'
  const sourceUrl = clipApi + '/source'
  const watchApi = '/api/watch/' + clip.slug
  const inside = (...args: string[]) => execFileSync('docker', [...compose, 'exec', '-T', 'app', ...args], { timeout: 15000 })
  const getEditor = async () => {
    const response = await owner.get(editor)
    expect(response.status()).toBe(200)
    return await response.json() as EditorClip
  }
  const watch = async () => {
    const response = await anonymous.get(watchApi)
    expect(response.status()).toBe(200)
    return await response.json() as WatchClip
  }

  expect((await anonymous.get(editor)).status()).toBe(401)
  expect((await anonymous.get(sourceUrl)).status()).toBe(401)
  const initial = await getEditor()
  expect(initial).toMatchObject({ status: 'idle', edit: null, sourceWidth: 256, sourceHeight: 144 })
  const original = await owner.get(sourceUrl)
  expect(original.status()).toBe(200)
  const originalBytes = await original.body()

  const wav = inside('ffmpeg', '-hide_banner', '-v', 'error', '-f', 'lavfi', '-i',
    'sine=frequency=930:duration=1.5', '-f', 'wav', 'pipe:1')
  const audioHeaders = { ...headers, 'Content-Type': 'application/octet-stream' }
  const audio = await owner.post(audioApi + '?filename=test-tone.wav', { headers: audioHeaders, data: wav })
  expect(audio.status()).toBe(201)
  const asset = await audio.json() as AudioAsset
  expect(asset).toMatchObject({ filename: 'test-tone.wav', durationMs: 1500 })
  const assetUrl = audioApi + '/' + asset.id
  const assetRead = await owner.get(assetUrl, { headers: { Range: 'bytes=0-11' } })
  expect(assetRead.status()).toBe(206)
  expect(assetRead.headers()['content-type']).toContain('audio/wav')
  expect((await assetRead.body()).subarray(0, 4).toString()).toBe('RIFF')
  expect((await anonymous.get(assetUrl)).status()).toBe(401)
  expect((await owner.post(audioApi + '?filename=invalid.wav', { headers: audioHeaders, data: 'invalid file' })).status()).toBe(400)

  const edit: VideoEdit = {
    segments: [
      { startMs: 450, endMs: 900, muted: false },
      { startMs: 0, endMs: 300, muted: true },
    ],
    crop: { x: 0.25, y: 0.25, width: 0.5, height: 0.5 },
    audio: { assetId: asset.id, startMs: 100, volume: 0.5, replace: false },
    muteOriginal: false,
  }
  for (const invalid of [
    { ...edit, segments: [] },
    { ...edit, segments: [{ startMs: 0, endMs: initial.sourceDurationMs + 1, muted: false }] },
    { ...edit, crop: { x: 0.9, y: 0.5, width: 0.5, height: 0.5 } },
    { ...edit, audio: { ...edit.audio, assetId: '12345678-1234-4234-8234-123456789abc' } },
  ]) {
    expect((await owner.put(editor, { headers, data: invalid })).status()).toBe(400)
  }

  const oldWatch = await watch()
  // Hold the edit job so the previous playback version is observable while it is queued.
  sql(`
    CREATE FUNCTION clipped_test_hold_edit() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN NEW.start_after = CURRENT_TIMESTAMP + INTERVAL '1 hour'; RETURN NEW; END;
    $$;
    CREATE TRIGGER clipped_test_hold_edit BEFORE INSERT ON pgboss.job
      FOR EACH ROW WHEN (NEW.data->>'operation' = 'edit') EXECUTE FUNCTION clipped_test_hold_edit();
  `)
  try {
    const queued = await owner.put(editor, { headers, data: edit })
    expect(queued.status()).toBe(202)
    expect(await queued.json()).toMatchObject({ status: 'rendering', pending: edit, outputVersion: initial.outputVersion })
    expect((await owner.put(editor, { headers, data: edit })).status()).toBe(409)
    expect((await owner.delete(assetUrl, { headers })).status()).toBe(409)
    expect((await watch()).videoUrl).toBe(oldWatch.videoUrl)
    expect((await anonymous.get(oldWatch.videoUrl!)).status()).toBe(200)
  } finally {
    sql(`
      DROP TRIGGER clipped_test_hold_edit ON pgboss.job;
      DROP FUNCTION clipped_test_hold_edit();
      UPDATE pgboss.job j SET start_after = CURRENT_TIMESTAMP
      FROM videos v WHERE j.id = v.job_id AND v.id = '${clip.id}'::uuid AND v.edit_status = 'rendering';
    `)
  }

  await expect.poll(async () => (await getEditor()).status, { timeout: 20000 }).toBe('idle')
  const completed = await getEditor()
  expect(completed).toMatchObject({ edit, pending: null, progress: 100, outputVersion: initial.outputVersion + 1 })
  const shared = await watch()
  expect(shared.slug).toBe(clip.slug)
  expect(shared.videoUrl).toContain('?v=' + completed.outputVersion)
  expect(shared.shareUrl).toContain('/v/' + clip.slug + '?v=' + completed.outputVersion)
  expect(shared).toMatchObject({ width: 128, height: 72 })
  const normalized = sql(`SELECT output_path FROM videos WHERE id = '${clip.id}'::uuid`)
  const parsed = JSON.parse(inside('ffprobe', '-v', 'error', '-of', 'json', '-show_streams', '-show_format',
    '/tmp/clipped-e2e/' + normalized).toString())
  expect(parsed.streams[0]).toMatchObject({ codec_name: 'h264', width: 128, height: 72, pix_fmt: 'yuv420p' })
  expect(parsed.streams[1]).toMatchObject({ codec_name: 'aac', channels: 2 })
  expect(Number(parsed.format.duration)).toBeCloseTo(0.75, 1)
  expect((await (await owner.get(sourceUrl)).body()).equals(originalBytes)).toBe(true)
  const editedResponse = await anonymous.get(shared.videoUrl!)
  expect(editedResponse.status()).toBe(200)
  expect((await editedResponse.body()).equals(originalBytes)).toBe(false)
  expect((await owner.delete(assetUrl, { headers })).status()).toBe(409)

  const restore = await owner.post(editor + '/revert', { headers })
  expect(restore.status()).toBe(200)
  const reverted = await restore.json() as EditorClip
  expect(reverted).toMatchObject({ status: 'idle', edit: null, outputVersion: completed.outputVersion + 1 })
  const revertedWatch = await watch()
  expect(revertedWatch).toMatchObject({ width: 256, height: 144 })
  expect((await (await anonymous.get(revertedWatch.videoUrl!)).body()).equals(originalBytes)).toBe(true)
  inside('test', '!', '-e', '/tmp/clipped-e2e/' + normalized)
  expect((await owner.delete(assetUrl, { headers })).status()).toBe(204)
  expect((await getEditor()).audioAssets).toHaveLength(0)
  inside('test', '!', '-e', '/tmp/clipped-e2e/audio/' + clip.id + '-' + asset.id)

  await page.getByRole('link', { name: 'Edit video ' + clip.title }).click()
  await expect(page.getByRole('heading', { name: 'Edit video', exact: true })).toBeVisible()
  const actions = page.getByRole('group', { name: 'Timeline actions' })
  for (const name of ['Undo', 'Redo', 'Split at playhead', 'Cut segment', 'Paste segment', 'Delete segment']) {
    const button = actions.getByRole('button', { name, exact: true })
    await expect(button).toBeDisabled()
    await expect(button).toHaveText('')
    await expect(button).toHaveCSS('cursor', 'default')
    await expect(button).toHaveCSS('opacity', '0.55')
  }
  const desktop = page.viewportSize()
  await page.setViewportSize({ width: 360, height: 800 })
  await expect(page.getByRole('slider', { name: 'Playhead', exact: true })).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await page.evaluate(() => window.scrollTo(0, 0))
  await page.screenshot({ path: info.outputPath('editor-mobile-dark.png'), fullPage: true })
  if (desktop) await page.setViewportSize(desktop)
  await page.getByRole('slider', { name: 'Playhead', exact: true }).fill('400')
  const splitButton = actions.getByRole('button', { name: 'Split at playhead' })
  await expect(splitButton).toHaveCSS('opacity', '1')
  await splitButton.click()
  const secondSegment = page.getByRole('button', { name: 'Select segment 2' })
  await expect(secondSegment).toBeVisible()
  await page.getByRole('button', { name: 'Cut segment' }).click()
  await expect(secondSegment).toHaveCount(0)
  await page.getByRole('button', { name: 'Paste segment' }).click()
  await expect(secondSegment).toBeVisible()
  await page.getByRole('button', { name: 'Undo', exact: true }).click()
  await expect(secondSegment).toHaveCount(0)
  await page.getByRole('button', { name: 'Redo', exact: true }).click()
  await expect(secondSegment).toBeVisible()
  await page.getByRole('button', { name: '1:1', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Resize crop area' })).toBeVisible()
  await page.getByRole('checkbox', { name: 'Mute original audio' }).check()
  await page.evaluate(() => window.scrollTo(0, 0))
  await page.screenshot({ path: info.outputPath('editor-desktop-dark.png'), fullPage: true })
  await page.getByRole('button', { name: 'Save edits' }).click()
  await expect(page.getByText(/Version \d+ is ready\./)).toBeVisible({ timeout: 20000 })
  expect(await watch()).toMatchObject({ width: 144, height: 144 })
  const browserOutput = sql(`SELECT output_path FROM videos WHERE id = '${clip.id}'::uuid`)
  const silent = JSON.parse(inside('ffprobe', '-v', 'error', '-of', 'json', '-show_entries', 'stream=codec_type',
    '/tmp/clipped-e2e/' + browserOutput).toString())
  expect(silent.streams).toEqual([{ codec_type: 'video' }])
  await page.getByRole('button', { name: 'Revert to original', exact: true }).click()
  await page.getByRole('dialog', { name: 'Revert to original?' }).getByRole('button', { name: 'Revert to original' }).click()
  await expect(page.getByText('Original restored.', { exact: true })).toBeVisible()
  await page.getByRole('link', { name: 'Back to library' }).click()
  await expect(page.getByRole('heading', { name: 'Your clip library' })).toBeVisible()
}
