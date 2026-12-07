import { execFileSync } from 'node:child_process'
import { expect, request as playwrightRequest, type APIRequestContext, type Page, type TestInfo } from '@playwright/test'
import type { Clip, GroupDetail, GroupSummary, PublicGroup, WatchClip } from '@clipped/shared/types'

export async function testVideoGroups(
  page: Page, anonymous: APIRequestContext, compose: string[], origin: string,
  landscape: Clip, portrait: Clip, info: TestInfo,
) {
  const owner = page.request
  const headers = { origin }
  const groupApi = '/api/groups'
  const watchApi = (clip: Clip) => '/api/watch/' + clip.slug
  const move = (clipId: string, groupId: string | null, request = owner) =>
    request.patch(`/api/videos/${clipId}/group`, { headers, data: { groupId } })
  const access = (clip: Clip, value: Clip['access']) =>
    owner.patch('/api/videos/' + clip.id, { headers, data: { access: value } })
  const create = async (name: string) => {
    const response = await owner.post(groupApi, { headers, data: { name } })
    expect(response.status()).toBe(201)
    return await response.json() as GroupSummary
  }
  const detail = async (group: GroupSummary) => await (await owner.get(`${groupApi}/${group.id}`)).json() as GroupDetail
  const fetchPublic = async (group: GroupSummary) =>
    await (await anonymous.get('/api/public-groups/' + group.slug)).json() as PublicGroup
  const watch = async (clip: Clip, request = anonymous) =>
    await (await request.get(watchApi(clip))).json() as WatchClip

  expect((await anonymous.get(groupApi)).status()).toBe(401)
  expect((await watch(landscape)).group).toBeUndefined()
  const group = await create('After hours <test>')
  expect(group).toMatchObject({ access: 'private', clipCount: 0, hiddenCount: 0 })
  const groupPath = '/g/' + group.slug
  const publicPath = '/api/public-groups/' + group.slug
  const groupEndpoint = groupApi + '/' + group.id
  expect((await move(landscape.id, group.id)).status()).toBe(204)
  expect((await move(portrait.id, group.id)).status()).toBe(204)
  expect((await anonymous.get(publicPath)).status()).toBe(404)
  const privateHtml = await anonymous.get(groupPath)
  expect(privateHtml.status()).toBe(404)
  expect(await privateHtml.text()).not.toContain('After hours')
  expect((await watch(landscape)).group).toBeUndefined()
  expect((await access(portrait, 'private')).status()).toBe(200)
  expect((await watch(portrait, owner)).group).toBeUndefined()
  expect((await anonymous.get(watchApi(portrait))).status()).toBe(404)
  expect((await owner.patch(groupEndpoint, { headers, data: { access: 'public' } })).status()).toBe(200)
  expect((await detail(group)).hiddenCount).toBe(1)
  const collection = await owner.get(groupApi)
  expect(collection.status()).toBe(200)
  expect((await collection.json()).groups).toContainEqual(expect.objectContaining({
    id: group.id, access: 'public', clipCount: 2, hiddenCount: 1,
  }))
  expect((await fetchPublic(group)).clips.map(clip => clip.id)).toEqual([landscape.id])
  expect((await watch(landscape)).group).toMatchObject({ slug: group.slug, clips: [{ id: landscape.id }] })
  expect((await watch(portrait, owner)).group).toBeUndefined()
  expect((await anonymous.get(watchApi(portrait))).status()).toBe(404)
  expect((await anonymous.get('/media/' + portrait.slug + '/thumbnail.jpg')).status()).toBe(404)

  const member = await playwrightRequest.newContext({ baseURL: origin })
  try {
    const registered = await member.post('/api/register', {
      headers, data: { username: 'groupviewer', password: 'a-group-viewer-password' },
    })
    expect(registered.status()).toBe(200)
    expect((await member.get(groupEndpoint)).status()).toBe(404)
    expect((await move(landscape.id, null, member)).status()).toBe(404)
    expect((await member.get(watchApi(portrait))).status()).toBe(404)
    expect((await member.get(publicPath)).status()).toBe(200)
  } finally {
    await member.dispose()
  }

  expect((await access(portrait, 'link')).status()).toBe(200)
  expect((await owner.patch(groupEndpoint, { headers, data: { order: [portrait.id] } })).status()).toBe(409)
  expect((await owner.patch(groupEndpoint, {
    headers, data: { name: 'After hours revised', order: [portrait.id, landscape.id] },
  })).status()).toBe(200)
  const reordered = await fetchPublic(group)
  expect(reordered.name).toBe('After hours revised')
  expect(reordered.clips.map(clip => clip.id)).toEqual([portrait.id, landscape.id])
  expect((await watch(landscape)).group?.clips.map(clip => clip.id)).toEqual([portrait.id, landscape.id])

  const guest = await page.context().browser()!.newContext({ viewport: { width: 360, height: 800 } })
  try {
    const groupPage = await guest.newPage()
    expect((await groupPage.goto(origin + groupPath))?.status()).toBe(200)
    await expect(groupPage.getByRole('heading', { level: 1, name: 'After hours revised' })).toBeVisible()
    const item = groupPage.getByRole('link', { name: portrait.title, exact: false })
    await expect(item).toBeVisible()
    expect(await groupPage.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    await groupPage.screenshot({ path: info.outputPath('public-group-mobile-dark.png'), fullPage: true })
    await item.click()
    const playlist = groupPage.getByRole('complementary', { name: 'After hours revised' })
    await expect(playlist.locator('[aria-current="page"]')).toContainText(portrait.title)
    const player = groupPage.locator('video')
    await expect(player).toBeVisible()
    const [mobilePlayer, mobilePlaylist] = await Promise.all([player.boundingBox(), playlist.boundingBox()])
    expect(mobilePlaylist!.y).toBeGreaterThanOrEqual(mobilePlayer!.y + mobilePlayer!.height)
    await groupPage.setViewportSize({ width: 1280, height: 800 })
    const [desktopPlayer, desktopPlaylist] = await Promise.all([player.boundingBox(), playlist.boundingBox()])
    expect(desktopPlaylist!.x).toBeGreaterThanOrEqual(desktopPlayer!.x + desktopPlayer!.width)
  } finally {
    await guest.close()
  }
  expect((await owner.patch(groupEndpoint, { headers, data: { access: 'private' } })).status()).toBe(200)
  expect((await anonymous.get(groupPath)).status()).toBe(404)
  expect((await watch(landscape)).group).toBeUndefined()
  expect((await owner.delete(groupEndpoint, { headers })).status()).toBe(204)
  const library = await (await owner.get('/api/videos')).json() as { videos: Clip[] }
  for (const clip of [landscape, portrait]) {
    expect(library.videos.find(item => item.id === clip.id)).toMatchObject({ groupId: null, status: 'ready' })
  }
  await testConcurrentGroupLimit(owner, compose, origin, await create('Concurrent capacity'), landscape.id)
}

async function testConcurrentGroupLimit(
  owner: APIRequestContext, compose: string[], origin: string, group: GroupSummary, ownerClipId: string,
) {
  if (!process.env.TEST_PROJECT?.startsWith('clipped-test-')) throw new Error('Group capacity checks require an isolated test database.')
  const sql = (statement: string) => execFileSync('docker', [
    ...compose, 'exec', '-T', 'db', 'psql', '-U', 'clipped', '-d', 'clipped', '-v', 'ON_ERROR_STOP=1', '-tAq', '-c', statement,
  ], { encoding: 'utf8', timeout: 15_000 }).trim()
  const fixtures = sql(`
    INSERT INTO videos (owner_id, slug, title, source_filename, source_size, source_modified, status, group_id, group_position)
    SELECT owner_id, left(replace(gen_random_uuid()::text, '-', ''), 16), 'Group capacity fixture', 'fixture', 1, 0, 'failed',
      CASE WHEN n < 30 THEN '${group.id}'::uuid ELSE null END, CASE WHEN n < 30 THEN n ELSE null END
    FROM videos CROSS JOIN generate_series(1, 31) AS n WHERE id = '${ownerClipId}'::uuid
    RETURNING id
  `).split(/\s+/)
  const groupEndpoint = '/api/groups/' + group.id
  const headers = { origin }
  try {
    expect(fixtures).toHaveLength(31)
    const attached = new Set(sql(`SELECT id FROM videos WHERE group_id = '${group.id}'::uuid`).split(/\s+/))
    expect(attached.size).toBe(29)
    const candidates = fixtures.filter(id => !attached.has(id))
    const responses = await Promise.all(candidates.map(id => owner.patch(`/api/videos/${id}/group`, {
      headers, data: { groupId: group.id },
    })))
    expect(responses.map(response => response.status()).sort()).toEqual([204, 409])
    const final = await (await owner.get(groupEndpoint)).json() as GroupDetail
    expect(final.clipCount).toBe(30)
  } finally {
    expect((await owner.delete(groupEndpoint, { headers })).status()).toBe(204)
    sql("DELETE FROM videos WHERE title = 'Group capacity fixture' AND status = 'failed'")
  }
}
