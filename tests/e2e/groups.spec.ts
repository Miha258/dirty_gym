import { expect, test, type Browser, type Page } from '@playwright/test'
import { quickUser } from '../integration/helpers.ts'

test.skip(!process.env.E2E_URL, 'потрібен сервер: docker compose up')

async function phone(browser: Browser, signedIn = true) {
  const context = await browser.newContext()
  const page = await context.newPage()
  page.setDefaultTimeout(10_000)
  page.on('dialog', (d) => void d.accept())
  const signIn = async () => {
    const user = await quickUser()
    await user.call('PUT', '/api/bros/me', { name: 'Тестер' })
    const [name, value] = user.cookie.split('=')
    await context.addCookies([{ name, value, url: process.env.E2E_URL! }])
  }
  if (signedIn) await signIn()
  return { page, signIn }
}
const items = (page: Page) => page.getByRole('list', { name: 'Рейтинг' }).getByRole('listitem')
async function add(page: Page, file: string, name: string, score: number) {
  await page.getByLabel('Фото з камери').setInputFiles(file)
  await page.getByLabel('Назва гантелі').fill(name)
  await page.getByRole('button', { name: `Оцінка ${score}`, exact: true }).click()
  await page.getByRole('button', { name: 'Додати в рейтинг' }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
}

test('спільний рейтинг: створити, запросити, оцінити вдвох, вилучити', async ({ browser }, info) => {
  test.setTimeout(60_000)
  const shot = (page: Page, name: string) => page.screenshot({ path: `test-results/shots/${info.project.name}-group-${name}.png` })
  const { page: a } = await phone(browser)
  await a.goto('/app/more')
  await expect(a.getByText(/Синхронізовано о/)).toBeVisible()
  await a.getByRole('link', { name: 'Грязь' }).click()
  await a.getByRole('button', { name: 'Грязнульки' }).click()
  await a.getByRole('button', { name: 'Група', exact: true }).click()
  await a.getByLabel('Назва групи').fill('Зал на Подолі')
  await a.getByLabel('Псевдонім').fill('Капітан')
  await shot(a, 'create')
  await a.getByRole('button', { name: 'Створити', exact: true }).click()
  await expect(a.getByRole('button', { name: 'Зал на Подолі' })).toHaveAttribute('aria-pressed', 'true')
  await add(a, 'public/icon-512.png', 'Гумова 20 кг', 4)
  await add(a, 'public/icon-192.png', 'Хромована 10 кг', 6)
  await expect(items(a)).toHaveText([/^1Хромована.*твоя 6/, /^2Гумова.*твоя 4/])
  await a.getByRole('button', { name: /Запросити · 1 учасник/ }).click()
  await shot(a, 'invite')
  const code = await a.getByTestId('code').innerText()
  await a.getByRole('button', { name: 'Закрити' }).click()

  // Гість відкриває посилання без акаунта, входить і повертається: код не загубився
  const { page: b, signIn } = await phone(browser, false)
  await b.goto(`/app/more/dumbbells#join=${code}`)
  await expect(b.getByRole('button', { name: 'Увійти', exact: true })).toBeVisible()
  expect(b.url()).not.toContain(code)
  await signIn()
  await b.goto('/app')
  await expect(b.getByLabel('Код групи')).toHaveValue(code)
  await b.getByLabel('Псевдонім').fill('капітан')
  await b.getByRole('button', { name: 'Вступити в групу' }).click()
  await expect(b.getByRole('alert')).toContainText('вже зайнято')
  await b.getByLabel('Псевдонім').fill('Гість')
  await b.getByRole('button', { name: 'Вступити в групу' }).click()
  await expect(items(b)).toHaveText([/^1Хромована.*оціни/, /^2Гумова.*Капітан.*оціни/])
  expect(await items(b).nth(0).locator('img').evaluate((i: HTMLImageElement) => i.decode().then(() => i.naturalWidth))).toBeGreaterThan(0)
  await items(b).nth(1).getByRole('button').click()
  await expect(b.getByRole('button', { name: 'Видалити' })).toHaveCount(0)
  await b.getByRole('button', { name: 'Оцінка 10', exact: true }).click()
  await expect(items(b)).toHaveText([/^1Гумова.*2 оцінки, твоя 107$/, /^2Хромована/])
  await add(b, 'public/icon-192.png', 'Зайве фото', 10)

  // Перший телефон бачить зміни сам, без перезавантаження
  await expect(items(a)).toHaveCount(3, { timeout: 20_000 })
  await expect(items(a)).toHaveText([/^1Зайве фото.*Гість/, /^2Гумова/, /^3Хромована/])
  expect(await a.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0)
  await shot(a, 'list')
  await items(a).nth(0).getByRole('button').click()
  await a.getByRole('button', { name: 'Видалити', exact: true }).click()
  await expect(items(a)).toHaveCount(2)

  await a.getByRole('button', { name: 'Дашборд', exact: true }).click()
  const people = a.getByRole('list', { name: 'Усі учасники' }).getByRole('listitem')
  await expect(people).toHaveText([/Капітан \(ти\)не показує/, /Гістьне показує/])
  await a.getByRole('button', { name: 'Показувати групі' }).click()
  await expect(people).toHaveText([/^1Капітан \(ти\)0/, /Гістьне показує/])
  await a.getByRole('button', { name: 'Оцінка фото' }).click()
  await expect(people).toHaveText([/^1Капітан \(ти\)6,72 фото/, /Гістьще без фото/])
  expect(await a.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0)
  await a.screenshot({ path: `test-results/shots/${info.project.name}-group-dashboard.png`, fullPage: true })

  await a.getByRole('button', { name: /Запросити · 2 учасники/ }).click()
  await a.getByRole('button', { name: 'Вилучити Гість' }).click()
  await expect(a.getByRole('list', { name: 'Учасники', exact: true }).getByRole('listitem')).toHaveCount(1)
  await expect(a.getByTestId('code')).not.toHaveText(code)
  await b.reload()
  await expect(b.getByText('Рейтинг порожній')).toBeVisible()
  await expect(b.getByRole('button', { name: 'Зал на Подолі' })).toHaveCount(0)
})
