import { defineConfig } from '@playwright/test'
const baseURL = process.env.TEST_URL || 'http://127.0.0.1:5387'
export default defineConfig({
  testDir: 'tests',
  timeout: 45000,
  workers: 1,
  use: {
    baseURL,
    channel: process.env.CHROME_CHANNEL,
    launchOptions: { args: ['--enable-unsafe-swiftshader'] },
    viewport: { width: 1390, height: 900 },
    screenshot: 'only-on-failure'
  },
  webServer: process.env.TEST_URL
    ? undefined
    : {
        command: 'npm run preview -- --host 127.0.0.1 --port 5387 --strictPort',
        url: baseURL,
        reuseExistingServer: false
      }
})
