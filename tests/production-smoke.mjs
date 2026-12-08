import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { copyFileSync, existsSync, mkdtempSync, rmdirSync, unlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium, expect } from '@playwright/test'
import { testBrowserHttps } from './https-flow.ts'

const hex = (bytes = 32) => randomBytes(bytes).toString('hex')
const id = hex(5)
const origin = 'http://127.0.0.1:3304'
const env = {
  ...process.env,
  PUBLIC_URL: origin,
  CLIPPED_IMAGE: 'clipped:production-smoke',
  CLIPPED_DB_PASSWORD: hex() + ':/?#[]@%',
  POSTGRES_ADMIN_PASSWORD: hex(),
  SESSION_SECRET: hex(),
}
const installDir = mkdtempSync(join(tmpdir(), 'clipped-install-'))
const composeFile = join(installDir, 'compose.yml')
const smokeOverride = join(installDir, 'smoke.yml')
const args = ['compose', '-p', 'clipped-prod-test-' + id, '-f', composeFile, '-f', smokeOverride]
const compose = (...cmd) => execFileSync('docker', [...args, ...cmd], {
  env, stdio: ['ignore', 'pipe', 'inherit'], timeout: 600_000,
})
const app = (...cmd) => compose('exec', '-T', 'app', ...cmd)
const db = (...cmd) => compose('exec', '-T', 'db', ...cmd)
const psql = (...cmd) => db('psql', '-XAt', '-v', 'ON_ERROR_STOP=1', '-U', 'postgres', ...cmd)
const edge = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
let browser
let started = false

try {
  copyFileSync('compose.yml', composeFile)
  copyFileSync('tests/compose.production.yml', smokeOverride)
  execFileSync('docker', ['build', '-t', env.CLIPPED_IMAGE, '.'], { env, stdio: 'inherit', timeout: 600_000 })
  started = true
  compose('up', '--no-build', '-d', '--wait', '--wait-timeout', '120')
  assert.equal(app('id', '-u').toString().trim(), '1000')
  assert.equal(psql('-c', "select rolsuper from pg_roles where rolname = 'clipped'").toString().trim(), 'f')
  assert.equal(compose('port', 'app', '3000').toString().trim(), '127.0.0.1:3304')

  const token = compose('logs', '--no-color', 'app').toString().match(/setup\?token=([\w-]+)/)?.[1]
  assert.ok(token, 'The production app must print a first-run setup link.')
  const health = await fetch(origin + '/api/health')
  assert.equal(health.status, 200)
  assert.equal((await health.json()).database, 'connected')

  browser = await chromium.launch({ executablePath: process.env.PW_BROWSER || (existsSync(edge) ? edge : undefined) })
  const context = await browser.newContext()
  const page = await context.newPage()
  const policyViolations = []
  page.on('console', message => {
    if (message.type() === 'error' && message.text().includes('Content Security Policy')) {
      policyViolations.push(message.text())
    }
  })
  const response = await page.goto(origin + '/setup?token=' + token)
  assert.match(response.headers()['content-security-policy'], /script-src 'self'/)
  assert.equal(response.headers()['x-content-type-options'], 'nosniff')
  await page.getByLabel('Public URL').fill(origin)
  const credentials = { username: 'owner', password: hex() }
  await page.getByLabel('Username').fill(credentials.username)
  await page.getByLabel('Password').fill(credentials.password)
  await page.getByRole('button', { name: 'Create workspace' }).click()
  await expect(page.getByRole('heading', { name: 'Your clip library' })).toBeVisible()
  assert.equal((await context.cookies(origin)).find(cookie => cookie.name === 'clipped_session')?.secure, false)
  await testBrowserHttps(page, args, origin, credentials)
  await page.getByRole('button', { name: 'Use light mode' }).click()
  await page.reload()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')

  app('ffmpeg', '-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=size=160x90:rate=24',
    '-t', '1', '-y', '/tmp/production.mp4')
  const buffer = app('cat', '/tmp/production.mp4')
  await page.getByRole('button', { name: 'Upload video' }).click()
  const uploader = page.getByRole('dialog', { name: 'Upload video' })
  await uploader.getByLabel('Video file').setInputFiles({ name: 'production.mp4', mimeType: 'video/mp4', buffer })
  await expect(uploader.getByRole('status').filter({ hasText: 'Ready' })).toBeVisible({ timeout: 30_000 })
  await uploader.getByRole('button', { name: 'Close upload' }).click()
  const clips = await (await page.request.get(origin + '/api/videos')).json()
  const [clip] = clips.videos
  assert.equal(clip.status, 'ready')
  const publicPage = await browser.newPage()
  await publicPage.goto(origin + '/v/' + clip.slug)
  const player = publicPage.locator('video')
  await expect.poll(() => player.evaluate(video => video.readyState)).toBeGreaterThanOrEqual(1)
  const range = await publicPage.request.get(origin + '/media/' + clip.slug + '/video.mp4', { headers: { Range: 'bytes=0-31' } })
  assert.equal(range.status(), 206)
  assert.equal((await range.body()).length, 32)
  await publicPage.close()

  // Stop writes so the database and media describe the same clips.
  compose('stop', 'app')
  const dump = db('pg_dump', '-U', 'postgres', '-d', 'clipped', '-Fc')
  const media = compose('run', '--rm', '--no-deps', '-T', '--entrypoint', 'tar', 'app', '-C', '/data', '-czf', '-', '.')
  const restore = (input, ...cmd) => execFileSync('docker', [...args, ...cmd], { env, input, timeout: 60_000 })
  psql('-c', 'CREATE DATABASE clipped_smoke_restore OWNER clipped')
  restore(dump, 'exec', '-T', 'db', 'pg_restore', '-U', 'postgres', '-d', 'clipped_smoke_restore',
    '--no-owner', '--role=clipped', '--exit-on-error')
  assert.equal(psql('-d', 'clipped_smoke_restore', '-c', 'select count(*) from videos').toString().trim(), '1')
  const archive = restore(media, 'exec', '-T', 'db', 'tar', '-tzf', '-').toString()
  assert.ok(archive.includes('./originals/' + clip.id))
  assert.ok(archive.includes('./videos/' + clip.id + '.mp4'))
  restore(media, 'run', '--rm', '--no-deps', '-T', '--entrypoint', 'sh', 'app', '-ec',
    'mkdir /tmp/restored; tar -xzf - -C /tmp/restored; cmp "/tmp/restored/videos/$1.mp4" "/data/videos/$1.mp4"',
    'restore-media', clip.id)

  compose('up', '-d', '--wait', 'app')
  await page.reload()
  await expect(page.getByRole('button', { name: 'Play production.mp4' })).toBeVisible()
  await page.getByRole('link', { name: 'Edit video production.mp4' }).click()
  await expect(page.getByRole('heading', { name: 'Edit video' })).toBeVisible()
  assert.deepEqual(policyViolations, [])
  console.log('Production smoke passed (LAN HTTP, HTTPS proxy sign-in, setup, upload, public playback, backup, restore, restart).')
} catch (error) {
  console.error(error instanceof Error ? error.stack : error)
  if (started) {
    const logs = compose('logs', '--tail', '20', 'app', 'db').toString()
    console.error(logs.replace(/(setup\?token=)[\w-]+/g, '$1[redacted]'))
  }
  process.exitCode = 1
} finally {
  try {
    await browser?.close()
    if (started) compose('down', '-v')
  } finally {
    for (const file of [smokeOverride, composeFile]) {
      if (existsSync(file)) unlinkSync(file)
    }
    rmdirSync(installDir)
  }
}
