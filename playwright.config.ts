import { defineConfig, devices } from '@playwright/test'

/** E2E_URL=http://localhost:3100 — проти справжнього сервера (docker compose up) */
const url = process.env.E2E_URL

export default defineConfig({
  testDir: 'tests/e2e',
  fullyParallel: true,
  workers: 4,
  timeout: 20_000,
  reporter: 'list',
  // Пропозиція встановити додаток перекривала б екран; її перевіряє install.spec.ts
  use: { storageState: { cookies: [], origins: [{ origin: url ?? 'http://localhost:4173', localStorage: [{ name: 'install-later', value: '9999999999999' }] }] }, baseURL: url ?? 'http://localhost:4173', locale: 'uk-UA', timezoneId: 'Europe/Kyiv' },
  projects: [
    { name: 'android', use: { ...devices['Pixel 7'], channel: 'chrome', locale: 'uk-UA' } },
    { name: 'iphone', use: { ...devices['iPhone 13'], locale: 'uk-UA' } },
  ],
  webServer: url ? undefined : { command: 'npm run build && npm run preview', url: 'http://localhost:4173', reuseExistingServer: true },
})
