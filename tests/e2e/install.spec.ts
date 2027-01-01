import { expect, test, type Page } from '@playwright/test'
import { startWith } from './helpers.ts'

// Решта тестів працює з відкладеною пропозицією, див. playwright.config.ts
test.use({ storageState: { cookies: [], origins: [{ origin: 'http://localhost:4173', localStorage: [{ name: 'account', value: '{"id":"local","email":"local@example.com"}' }, { name: 'sex', value: 'm' }] }] } })
const sheet = (p: Page) => p.getByRole('dialog', { name: /^Встанови/ })

test('пропонує встановлення при першому відкритті, потім не набридає', async ({ page }, info) => {
  await page.goto('/app')
  await expect(sheet(page)).toBeVisible()
  await expect(sheet(page)).toContainText(info.project.name === 'iphone' ? 'Поділитися' : /меню браузера|Відкривається з іконки/)
  await page.screenshot({ path: `test-results/shots/${info.project.name}-install.png` })
  await sheet(page).getByRole('button', { name: /Зрозуміло|Пізніше|Не зараз/ }).click()
  await expect(sheet(page)).toHaveCount(0)
  await page.reload()
  await expect(page.getByRole('button', { name: 'Почати тренування' })).toBeVisible()
  await expect(sheet(page)).toHaveCount(0)
  await page.getByRole('link', { name: 'Ще' }).click()
  await page.getByRole('button', { name: 'Встановити додаток' }).click()
  await expect(sheet(page)).toBeVisible()
})

test('кнопка викликає системне вікно, після встановлення пропозиція зникає', async ({ page }, info) => {
  test.skip(info.project.name === 'iphone', 'Safari не має такої події')
  await page.goto('/app')
  await expect(sheet(page)).toBeVisible()
  await page.evaluate(() => {
    const e = Object.assign(new Event('beforeinstallprompt', { cancelable: true }), { prompt: async () => { (window as any).asked = true; dispatchEvent(new Event('appinstalled')) }, userChoice: Promise.resolve({ outcome: 'accepted' }) })
    dispatchEvent(e)
  })
  await page.screenshot({ path: `test-results/shots/${info.project.name}-install-button.png` })
  await sheet(page).getByRole('button', { name: 'Встановити' }).click()
  await expect(sheet(page)).toHaveCount(0)
  expect(await page.evaluate(() => (window as any).asked)).toBe(true)
  expect(Number(await page.evaluate(() => localStorage.getItem('install-later'))) - Date.now(), 'більше не пропонуємо').toBeGreaterThan(365 * 86_400_000)
})

test('посеред тренування не з’являється', async ({ page }) => {
  await page.goto('/app')
  await sheet(page).getByRole('button', { name: /Зрозуміло|Пізніше|Не зараз/ }).click()
  await startWith(page, 'Жим лежачи')
  await page.evaluate(() => localStorage.removeItem('install-later'))
  await page.reload()
  await page.getByRole('heading', { name: 'Жим лежачи', level: 2 }).waitFor()
  await page.waitForTimeout(500)
  await expect(sheet(page)).toHaveCount(0)
})

test('у встановленому додатку немає ні пропозиції, ні рядка в «Ще»', async ({ page }) => {
  await page.addInitScript(() => { const mm = window.matchMedia.bind(window); window.matchMedia = (q) => (q.includes('standalone') ? ({ matches: true } as MediaQueryList) : mm(q)) })
  await page.goto('/app')
  await expect(page.getByRole('button', { name: 'Почати тренування' })).toBeVisible()
  await page.waitForTimeout(500)
  await expect(sheet(page)).toHaveCount(0)
  await page.getByRole('link', { name: 'Ще' }).click()
  await expect(page.getByRole('link', { name: 'Шаблони тренувань' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Встановити додаток' })).toHaveCount(0)
})
