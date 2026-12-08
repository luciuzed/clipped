import { execFileSync } from 'node:child_process'
import { test, expect } from '@playwright/test'
import type { Locator, Page } from '@playwright/test'
import { testVideoLibrary } from './video-flow'
import { testDomainCheck, testPrivateWatch } from './watch-flow'
import { testBrowserHttps } from './https-flow'

async function expectBlueButton(control: Locator, hovered = false) {
  await expect(control).toHaveCSS('background-color', hovered ? 'rgb(49, 95, 215)' : 'rgb(56, 107, 237)')
  await expect(control).toHaveCSS('color', 'rgb(255, 255, 255)')
}

async function expectSurfaceHover(control: Locator, color: string, shade: string) {
  await expect(control).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
  await expect(control).toHaveCSS('color', color)
  await control.hover()
  await expect(control).toHaveCSS('background-color', shade)
  await expect(control).toHaveCSS('color', color)
  await control.page().mouse.move(0, 0)
  await expect(control).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
}

async function expectWorkspaceLayout(page: Page, themeButtonName: string) {
  const header = page.getByRole('banner')
  const sidebar = page.getByRole('complementary')
  await expect(header).toHaveCSS('background-color', await sidebar.evaluate(element => getComputedStyle(element).backgroundColor))
  await expect(header).toHaveCSS('border-bottom-color', await sidebar.evaluate(element => getComputedStyle(element).borderInlineEndColor))
  const brand = header.getByRole('link', { name: 'Clipped home' })
  const themeButton = header.getByRole('button', { name: themeButtonName })
  const [headerBox, sidebarBox, brandBox, themeBox] = await Promise.all([
    header.boundingBox(), sidebar.boundingBox(), brand.boundingBox(), themeButton.boundingBox(),
  ])
  if (!headerBox || !sidebarBox || !brandBox || !themeBox) throw new Error('Workspace navigation is missing from the layout.')
  expect(sidebarBox.y).toBeCloseTo(headerBox.y + headerBox.height, 0)
  expect(brandBox.x - headerBox.x).toBeCloseTo(16, 0)
  expect(brandBox.x + brandBox.width).toBeLessThan(themeBox.x)
  expect(headerBox.x + headerBox.width - (themeBox.x + themeBox.width)).toBeCloseTo(16, 0)
}

async function checkLanding(page: Page, screenshot: (name: string) => string) {
  const guest = await page.context().browser()!.newContext({ viewport: { width: 1440, height: 900 } })
  try {
    const landing = await guest.newPage()
    await landing.goto('/')
    await expect(landing.getByRole('heading', { name: /Your clips\.\s*Your server\./ })).toBeVisible()
    await expect(landing).toHaveTitle('Clipped | Your clips. Your server.')
    await expect(landing.getByRole('figure', { name: /Clipped library preview/ })).toBeVisible()
    await landing.screenshot({ path: screenshot('landing-desktop-dark.png'), fullPage: true })
    await landing.setViewportSize({ width: 360, height: 800 })
    expect(await landing.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    await landing.screenshot({ path: screenshot('landing-mobile-dark.png'), fullPage: true })
    await landing.getByRole('link', { name: 'See how it works' }).click()
    await expect(landing).toHaveURL(/#how-it-works$/)
    await landing.getByRole('button', { name: 'Use light mode' }).click()
    await landing.reload()
    await expect(landing.locator('html')).toHaveAttribute('data-theme', 'light')
    await landing.getByRole('main').getByRole('link', { name: 'Sign in' }).click()
    await expect(landing.getByRole('heading', { name: 'Welcome back' })).toBeVisible()
  } finally {
    await guest.close()
  }
  await page.goto('/welcome')
  await page.getByRole('main').getByRole('link', { name: 'Open library' }).click()
  await expect(page.getByRole('heading', { name: 'Your clip library' })).toBeVisible()
}

test('workspace setup, permissions, video processing, sharing, groups and editing', async ({ page: initialPage, request, playwright }, info) => {
  test.setTimeout(240_000)
  let page = initialPage
  const token = process.env.SETUP_TOKEN
  const project = process.env.TEST_PROJECT
  if (!token || !project?.startsWith('clipped-test-')) throw new Error('Use npm run test:e2e to create an isolated workspace.')
  const origin = 'http://127.0.0.1:3301'
  const faults: string[] = []
  page.on('pageerror', e => faults.push(e.message))
  await page.route('**/api/workspace', route => route.fulfill({ status: 503, json: { error: 'The workspace is unavailable.' } }))
  await page.goto('/')
  await expect(page.getByRole('heading', { name: 'Workspace unavailable' })).toBeVisible()
  await page.unroute('**/api/workspace')
  await page.getByRole('button', { name: 'Try again' }).click()
  await expect(page.getByRole('heading', { name: 'Open your workspace' })).toBeVisible()
  const wordmark = page.getByRole('link', { name: 'Clipped home' }).locator('img[src="/wordmark.svg"]')
  await expect(wordmark).toHaveJSProperty('naturalWidth', 85)
  await expect(page.locator('body')).toHaveCSS('background-color', 'rgb(6, 7, 27)')
  await expect(page.locator('body')).toHaveCSS('background-image', 'none')
  await expect(page.getByRole('heading', { name: 'Open your workspace' })).toHaveCSS('color', 'rgb(255, 255, 255)')
  await page.getByRole('button', { name: 'Use light mode' }).click()
  await page.reload()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')
  await expectBlueButton(page.getByRole('button', { name: 'Copy command' }))
  await page.screenshot({ path: info.outputPath('desktop-light.png'), fullPage: true })
  await page.getByRole('button', { name: 'Use dark mode' }).click()
  await page.reload()
  await expect(page.locator('html')).toHaveAttribute('data-theme','dark')
  await page.setViewportSize({ width: 360, height: 800 })
  await page.screenshot({ path: info.outputPath('mobile-dark.png'), fullPage: true })
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  const creds = { username: 'owner', password: 'correct horse battery' }
  expect((await request.post('/api/setup', { headers: { origin }, data: { ...creds, publicUrl: origin, token: 'bad' } })).status()).toBe(403)
  await page.goto('/setup?token=' + token)
  await page.getByLabel('Username').fill(creds.username)
  await page.getByLabel('Password').fill(creds.password)
  await page.getByRole('button', { name: 'Create workspace' }).click()
  await expect(page.getByRole('heading', { name: 'Your clip library' })).toBeVisible()
  await expect(page).toHaveTitle('Your clip library | Clipped')
  await expect(page.getByRole('heading', { name: 'No clips yet' })).toBeVisible()
  await checkLanding(page, name => info.outputPath(name))
  const tunnel = await playwright.request.newContext({ baseURL: origin })
  try {
    const externalOrigin = 'https://clipped-local.trycloudflare.com'
    const tunnelHeaders = { host: 'clipped-local.trycloudflare.com', origin: externalOrigin }
    const signIn = await tunnel.post('/api/login', {
      headers: { ...tunnelHeaders, 'Sec-Fetch-Site': 'same-origin' }, data: creds,
    })
    expect(signIn.status()).toBe(200)
    expect(signIn.headers()['set-cookie']).toMatch(/; Secure(?:;|$)/i)
    const crossSite = await tunnel.post('/api/login', {
      headers: { ...tunnelHeaders, 'Sec-Fetch-Site': 'cross-site' }, data: creds,
    })
    expect(crossSite.status()).toBe(403)
  } finally {
    await tunnel.dispose()
  }
  const navigation = page.getByRole('complementary').getByRole('navigation', { name: 'Workspace' })
  const libraryLink = navigation.getByRole('link', { name: 'Library' })
  const settingsLink = navigation.getByRole('link', { name: 'Workspace settings' })
  const activePageLink = navigation.locator('a[aria-current="page"]')
  await expect(libraryLink).toHaveAttribute('href', '/')
  await expect(settingsLink).toHaveAttribute('href', '/settings')
  await expectBlueButton(activePageLink)
  await expectWorkspaceLayout(page, 'Use light mode')
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await page.screenshot({ path: info.outputPath('library-mobile-dark.png'), fullPage: true })
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.getByRole('button', { name: 'Use light mode' }).click()
  await expectWorkspaceLayout(page, 'Use dark mode')
  await expect(page.getByRole('banner').getByText(creds.username, { exact: true })).toHaveCount(0)
  await activePageLink.hover()
  await expectBlueButton(activePageLink, true)
  const lightHover = 'rgba(0, 0, 0, 0.08)'
  await expectSurfaceHover(settingsLink, 'rgb(77, 93, 125)', lightHover)
  await expectSurfaceHover(page.getByRole('button', { name: 'Use dark mode' }), 'rgb(0, 0, 0)', lightHover)
  await expectSurfaceHover(page.getByRole('button', { name: 'Sign out' }), 'rgb(0, 0, 0)', lightHover)
  await page.screenshot({ path: info.outputPath('library-desktop-light.png'), fullPage: true })
  expect((await page.context().cookies()).find(c => c.name === 'clipped_session')?.httpOnly).toBe(true)
  expect((await request.post('/api/setup', { headers: { origin }, data: { ...creds, publicUrl: origin, token } })).status()).toBe(409)
  expect((await request.post('/api/register', { headers: { origin }, data: creds })).status()).toBe(403)
  await settingsLink.click()
  await expect(page).toHaveURL('/settings')
  await expect(page).toHaveTitle('Workspace settings | Clipped')
  await expect(settingsLink).toHaveAttribute('aria-current', 'page')
  await page.getByRole('button', { name: 'Use dark mode' }).click()
  await activePageLink.hover()
  await expectBlueButton(activePageLink, true)
  const darkHover = 'rgba(0, 0, 0, 0.24)'
  await expectSurfaceHover(libraryLink, 'rgb(168, 179, 204)', darkHover)
  const saveButton = page.getByRole('button', { name: 'Save changes' })
  await expectBlueButton(saveButton)
  await saveButton.hover()
  await expectBlueButton(saveButton, true)
  await expectSurfaceHover(page.getByRole('button', { name: 'Use light mode' }), 'rgb(255, 255, 255)', darkHover)
  await page.screenshot({ path: info.outputPath('settings-desktop-dark.png'), fullPage: true })
  await page.getByLabel('Public URL').fill(origin + '/folder')
  await page.getByRole('button', { name: 'Save changes' }).click()
  await expect(page.getByRole('alert')).toContainText('without a path')
  await page.getByLabel('Public URL').fill(origin)
  await page.getByLabel('Allow new sign-ups').check()
  await page.getByRole('button', { name: 'Save changes' }).click()
  await expect(page.getByRole('status').filter({hasText:'Changes saved.'})).toBeVisible()
  await testDomainCheck(page, origin)
  const compose = ['compose','-p',project,'-f','docker-compose.dev.yml','-f','tests/compose.e2e.yml','--profile','app']
  await testBrowserHttps(page, compose, origin, creds)
  const browserContext = page.context()
  await page.close()
  execFileSync('docker',[...compose,'restart','app'])
  await expect.poll(async () => { try { return (await request.get('/api/health')).status() } catch { return 0 } }, { timeout: 90000 }).toBe(200)
  page = await browserContext.newPage()
  page.on('pageerror', e => faults.push(e.message))
  await page.goto('/settings')
  await expect(page.getByLabel('Allow new sign-ups')).toBeChecked()
  await page.getByRole('button', { name:'Sign out' }).click()
  await page.getByRole('banner').getByRole('link', { name: 'Sign in' }).click()
  await expect(page.getByRole('heading', { name:'Welcome back' })).toBeVisible()
  await page.getByLabel('Username').fill(creds.username)
  await page.getByLabel('Password').fill('incorrect password')
  await page.getByRole('button', { name:'Sign in' }).click()
  await expect(page.getByRole('alert')).toContainText('Check your username')
  await page.getByLabel('Password').fill(creds.password)
  await page.getByLabel('Password').press('Enter')
  await expect(page.getByRole('heading', { name: 'Your clip library' })).toBeVisible()
  const ownerClip = await testVideoLibrary(page, request, compose, origin, info)
  await page.getByRole('button', { name:'Sign out' }).click()
  await page.getByRole('main').getByRole('link', { name:'Create account' }).click()
  await page.getByLabel('Username').fill('member')
  await page.getByLabel('Password').fill(creds.password)
  await page.getByRole('button', { name: 'Create account' }).click()
  await expect(page.getByRole('heading', { name: 'Your clip library' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'No clips yet' })).toBeVisible()
  expect((await page.request.get('/api/videos/' + ownerClip.id + '/preview')).status()).toBe(404)
  expect((await page.request.get('/api/videos/' + ownerClip.id + '/thumbnail')).status()).toBe(404)
  expect((await page.request.delete('/api/videos/' + ownerClip.id, { headers: { origin } })).status()).toBe(404)
  await testPrivateWatch(page.request, ownerClip)
  await expect(page.getByRole('navigation', { name: 'Workspace' }).getByRole('link', { name: 'Workspace settings' })).toHaveCount(0)
  await page.goto('/settings')
  await expect(page).toHaveURL('/')
  expect((await page.request.patch('/api/settings', { headers: { origin }, data: { publicUrl: origin, allowSignups: false } })).status()).toBe(403)
  expect((await page.request.post('/api/logout', { headers: { origin:'http://elsewhere.test' } })).status()).toBe(403)
  await page.goto('/missing')
  await expect(page).toHaveTitle('Page not found | Clipped')
  await page.getByRole('link', { name: 'Return to workspace' }).click()
  await expect(page.getByRole('heading', { name: 'Your clip library' })).toBeVisible()
  expect(faults).toEqual([])
})
