import { execFileSync } from 'node:child_process'
import { once } from 'node:events'
import { request, type IncomingHttpHeaders } from 'node:http'
import { createServer } from 'node:https'
import { expect, type Page } from '@playwright/test'
import type { Workspace } from '@clipped/shared/types'

function localCertificate(compose: string[]) {
  const pem = execFileSync('docker', [
    ...compose, 'exec', '-T', 'app', 'openssl', 'req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1',
    '-subj', '/CN=127.0.0.1', '-addext', 'subjectAltName=IP:127.0.0.1',
    '-keyout', '/dev/stdout', '-out', '/dev/stdout',
  ], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 15000 })
  const key = pem.match(/-----BEGIN PRIVATE KEY-----[\s\S]+?-----END PRIVATE KEY-----/)?.[0]
  const cert = pem.match(/-----BEGIN CERTIFICATE-----[\s\S]+?-----END CERTIFICATE-----/)?.[0]
  if (!key || !cert) throw new Error('The test HTTPS proxy did not receive a TLS certificate and key.')
  return { key, cert }
}

export async function testBrowserHttps(
  localPage: Page, compose: string[], origin: string, credentials: { username: string; password: string },
) {
  const workspace = await localPage.request.get('/api/workspace')
  expect(workspace.ok()).toBe(true)
  const { publicUrl, allowSignups, user } = await workspace.json() as Workspace
  expect(user?.role).toBe('admin')
  const browser = localPage.context().browser()
  if (!browser) throw new Error('The HTTPS regression check needs a Playwright browser.')
  const target = new URL(origin)
  let rewriteHost = false
  let loginHeaders: Record<string, unknown> | undefined
  const proxy = createServer(localCertificate(compose), (incoming, outgoing) => {
    const headers: IncomingHttpHeaders = { ...incoming.headers, host: rewriteHost ? target.host : incoming.headers.host }
    delete headers.forwarded
    delete headers['x-forwarded-for']
    delete headers['x-forwarded-host']
    delete headers['x-forwarded-proto']
    if (incoming.method === 'POST' && incoming.url === '/api/login') {
      loginHeaders = { host: headers.host, origin: headers.origin, fetchSite: headers['sec-fetch-site'] }
    }
    const upstream = request({
      hostname: target.hostname, port: target.port, path: incoming.url,
      method: incoming.method, headers, agent: false,
    }, response => {
      outgoing.writeHead(response.statusCode ?? 502, response.headers)
      response.pipe(outgoing)
    })
    upstream.on('error', () => {
      if (outgoing.headersSent) outgoing.destroy()
      else outgoing.writeHead(502).end()
    })
    outgoing.on('close', () => upstream.destroy())
    incoming.pipe(upstream)
  })
  proxy.listen(0, '127.0.0.1')

  async function savePublicUrl(value: string) {
    const response = await localPage.request.patch('/api/settings', {
      headers: { origin }, data: { publicUrl: value, allowSignups },
    })
    expect(response.ok()).toBe(true)
  }

  let restorePublicUrl = false
  try {
    await once(proxy, 'listening')
    const address = proxy.address()
    if (!address || typeof address === 'string') throw new Error('The test HTTPS proxy did not bind to loopback.')
    const tunnelUrl = new URL('https://127.0.0.1:' + address.port)

    async function signInThroughProxy(expectedHost: string) {
      const context = await browser!.newContext({ ignoreHTTPSErrors: true })
      try {
        const page = await context.newPage()
        await page.goto(new URL('/login', tunnelUrl).href)
        await page.getByLabel('Username').fill(credentials.username)
        await page.getByLabel('Password').fill(credentials.password)
        const [login] = await Promise.all([
          page.waitForResponse(response => new URL(response.url()).pathname === '/api/login'),
          page.getByRole('button', { name: 'Sign in' }).click(),
        ])
        expect(login.status()).toBe(200)
        expect(loginHeaders).toEqual({ host: expectedHost, origin: tunnelUrl.origin, fetchSite: 'same-origin' })
        await expect(page.getByRole('heading', { name: 'Your clip library' })).toBeVisible()
        const session = (await context.cookies(tunnelUrl.origin)).find(cookie => cookie.name === 'clipped_session')
        expect(session).toMatchObject({ secure: true, httpOnly: true, sameSite: 'Lax' })
        await page.reload()
        await expect(page.getByRole('heading', { name: 'Your clip library' })).toBeVisible()
        await page.getByRole('button', { name: 'Sign out' }).click()
        await expect(page.getByRole('heading', { name: /Your clips\.\s*Your server\./ })).toBeVisible()
        expect((await context.cookies(tunnelUrl.origin)).some(cookie => cookie.name === 'clipped_session')).toBe(false)
      } finally {
        await context.close()
      }
    }

    await signInThroughProxy(tunnelUrl.host)
    restorePublicUrl = true
    await savePublicUrl(tunnelUrl.origin)
    rewriteHost = true
    await signInThroughProxy(target.host)
  } finally {
    const closed = new Promise<void>(resolve => proxy.close(() => resolve()))
    proxy.closeAllConnections()
    await closed
    if (restorePublicUrl) await savePublicUrl(publicUrl)
  }
}
