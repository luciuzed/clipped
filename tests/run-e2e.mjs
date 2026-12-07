import { execFileSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const project = 'clipped-test-' + randomBytes(5).toString('hex')
const args = ['compose','-p',project,'-f','docker-compose.dev.yml','-f','tests/compose.e2e.yml','--profile','app']
const compose = (...cmd) => execFileSync('docker', [...args, ...cmd], { encoding: 'utf8', stdio: ['ignore','pipe','inherit'] })
try {
  compose('up','--build','-d','--wait','--wait-timeout','360')
  const token = compose('logs','--no-color','app').match(/setup\?token=([\w-]+)/)?.[1]
  if (!token) throw new Error('The test workspace did not print a setup link.')
  const edge = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
  execFileSync(process.execPath, [fileURLToPath(import.meta.resolve('@playwright/test/cli')), 'test'], {
    stdio: 'inherit', env: { ...process.env, SETUP_TOKEN: token, TEST_PROJECT: project,
      PW_BROWSER: process.env.PW_BROWSER || (existsSync(edge) ? edge : '') },
  })
} catch (error) {
  console.error(error.message)
  try {
    const logs = compose('logs', '--no-color', '--tail', '25', 'app')
    console.error(logs.replace(/(setup\?token=)[\w-]+/g, '$1[redacted]'))
  } catch {
    // The app container may not have been created.
  }
  process.exitCode = 1
}
finally { compose('down','-v') }
