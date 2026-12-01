import { defineConfig, devices } from '@playwright/test'
import { existsSync } from 'node:fs'

const executablePath = [
  process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE,
  '/root/.cache/ms-playwright/chromium-1187/chrome-linux/chrome',
  '/tmp/quant-agent-playwright-chromium-1187/chrome-linux/chrome',
].find((candidate): candidate is string => Boolean(candidate && existsSync(candidate)))

export default defineConfig({
  testDir: './tests',
  fullyParallel: false,
  workers: 1,
  timeout: 30_000,
  expect: { timeout: 8_000 },
  reporter: [['list']],
  use: {
    baseURL: process.env.BASE_URL || 'http://127.0.0.1:4173/',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    serviceWorkers: 'block',
    ...devices['Desktop Chrome'],
    viewport: { width: 1440, height: 1100 },
    launchOptions: { executablePath, args: ['--no-sandbox', '--disable-dev-shm-usage'] },
  },
  // API and result fixtures live only in tests. The default server serves the real build.
  webServer: process.env.BASE_URL ? undefined : {
    command: 'npm run build && npx vite preview --host 127.0.0.1 --port 4173',
    url: 'http://127.0.0.1:4173/',
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
})
