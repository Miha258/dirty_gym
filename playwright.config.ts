import { defineConfig, devices } from '@playwright/test'

/**
 * Два режими. Без E2E_URL: додаток без сервера, ніби людина вже входила й зараз без мережі.
 * E2E_URL=http://localhost:3100: справжній сервер (docker compose up), вхід і братва.
 */
const url = process.env.E2E_URL
const local = [{ name: 'account', value: JSON.stringify({ id: 'local', email: 'local@example.com' }) }]

export default defineConfig({
  testDir: 'tests/e2e',
  testMatch: url ? /(cloud|bros|nomail)\.spec\.ts/ : /(workout|voice|screens|history|look|dirt|install|landing)\.spec\.ts/,
  fullyParallel: true,
  workers: 4,
  timeout: 20_000,
  reporter: 'list',
  // Запитання «Хто ти?», пропозиція встановити додаток і вітання перекривали б екран; їх перевіряють look.spec.ts, install.spec.ts та bros.spec.ts
  use: { storageState: { cookies: [], origins: [{ origin: url ?? 'http://localhost:4173', localStorage: [{ name: 'install-later', value: '9999999999999' }, { name: 'intro', value: '1' }, { name: 'sex', value: 'm' }, ...(url ? [] : local)] }] }, baseURL: url ?? 'http://localhost:4173', locale: 'uk-UA', timezoneId: 'Europe/Kyiv' },
  projects: [
    { name: 'android', use: { ...devices['Pixel 7'], channel: 'chrome', locale: 'uk-UA' } },
    { name: 'iphone', use: { ...devices['iPhone 13'], locale: 'uk-UA' } },
  ],
  webServer: url ? undefined : { command: 'npm run build && npm run preview', env: { API_URL: 'http://127.0.0.1:9' }, url: 'http://localhost:4173', reuseExistingServer: true },
})
