import { defineConfig } from '@playwright/test'
const browserName =
  process.env.TEST_BROWSER === 'webkit' || process.env.TEST_BROWSER === 'firefox'
    ? process.env.TEST_BROWSER
    : 'chromium'
const baseURL = process.env.TEST_URL || 'http://127.0.0.1:5387'
export default defineConfig({
  testDir: 'tests',
  timeout: 45000,
  workers: 1,
  use: {
    baseURL,
    browserName,
    locale: 'en-US',
    channel: browserName === 'chromium' ? process.env.CHROME_CHANNEL : undefined,
    launchOptions: browserName === 'chromium' ? { args: ['--enable-unsafe-swiftshader'] } : {},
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
