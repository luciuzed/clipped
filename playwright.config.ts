import { defineConfig } from '@playwright/test'
export default defineConfig({
  testDir: './tests', workers: 1, timeout: 120_000,
  use: { baseURL: 'http://127.0.0.1:3301', colorScheme: 'light',
    launchOptions: { executablePath: process.env.PW_BROWSER || undefined } },
})
