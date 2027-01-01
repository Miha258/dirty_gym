import { expect, test, type Page } from '@playwright/test'
import { startWith } from './helpers.ts'

// Ще не питали, хто ти
const empty = (signedIn: boolean) => ({ cookies: [], origins: [{ origin: 'http://localhost:4173', localStorage: [{ name: 'install-later', value: '9999999999999' }, { name: 'intro', value: '1' }, ...(signedIn ? [{ name: 'account', value: '{"id":"local","email":"local@example.com"}' }] : [])] }] })
const look = (p: Page) => p.evaluate(() => ({ sex: document.documentElement.dataset.sex, theme: document.documentElement.dataset.theme, page: getComputedStyle(document.documentElement).backgroundColor, bar: document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')!.content, manifest: document.querySelector('link[rel="manifest"]')!.getAttribute('href'), touch: document.querySelector('link[rel="apple-touch-icon"]')!.getAttribute('href') }))
const PINK = { sex: 'f', theme: 'light', page: 'rgb(255, 243, 248)', bar: '#fff3f8', manifest: '/her/app.webmanifest', touch: '/her/apple-touch-icon.png' }
const shot = async (p: Page, name: string, fullPage = false) => {
  expect(await p.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0)
  await p.screenshot({ path: `test-results/shots/${test.info().project.name}-look-${name}.png`, fullPage })
}

test.describe('гість', () => {
  test.use({ storageState: empty(false) })
  test('лендінг і вхід: відповідь змінює кольори, тексти й іконку', async ({ page, request }) => {
    await page.goto('/')
    await expect(page.getByRole('heading', { name: 'Хто ти?' })).toBeVisible()
    await page.waitForTimeout(500)
    await shot(page, 'ask')
    await page.getByRole('button', { name: /^Дівчина/ }).click()
    await expect(page.getByRole('heading', { name: 'Щоденник тренувань для тебе і твоїх сестер' })).toBeVisible()
    expect(await look(page)).toEqual(PINK)
    const manifest = await (await request.get(PINK.manifest)).json()
    for (const { src } of [...manifest.icons, ...manifest.screenshots, { src: PINK.touch }]) expect((await request.get(src)).headers()['content-type'], src).toMatch(/^image\//)
    const close = page.getByRole('button', { name: 'Не зараз' })
    if (await close.isVisible()) { await shot(page, 'install'); await close.click() }
    await shot(page, 'landing', true)
    // У тому самому браузері вдруге не питаємо
    await page.goto('/app')
    await expect(page.getByRole('heading', { name: 'Хто ти?' })).toHaveCount(0)
    expect(await look(page)).toEqual(PINK)
    await page.goto('/')
    await page.getByRole('button', { name: 'Не зараз' }).click({ timeout: 2000 }).catch(() => {})
    await page.getByRole('button', { name: 'Хлопець' }).click()
    await expect(page.getByRole('heading', { name: 'Щоденник силових для тебе і братви' })).toBeVisible()
    expect(await look(page)).toMatchObject({ theme: 'dark', page: 'rgb(7, 18, 41)', manifest: '/manifest.webmanifest' })
  })
})

test.describe('вже в акаунті', () => {
  test.use({ storageState: empty(true) })
  test('питаємо раз; далі все говорить у жіночому роді', async ({ page }) => {
    await page.goto('/app')
    await page.getByRole('button', { name: /^Дівчина/ }).click()
    await expect(page.getByRole('link', { name: 'Сестри' })).toBeVisible()
    expect(await look(page)).toEqual(PINK)
    // WebKit губить кеш, якщо піти зі сторінки посеред встановлення service worker
    await page.evaluate(async () => void (await navigator.serviceWorker.ready))
    await startWith(page, 'Жим лежачи')
    await page.getByRole('spinbutton', { name: 'Вага, кг' }).or(page.getByRole('textbox', { name: 'Вага, кг' })).fill('20')
    await page.getByRole('button', { name: 'Записати підхід' }).click()
    await page.getByRole('button', { name: 'Я вийшла із залу' }).click()
    await expect(page.getByText('Гарно попрацювала!')).toBeVisible()
    await expect.poll(() => page.evaluate(async () => !!(await caches.match('/her', { cacheName: 'look' }))), 'сповіщення теж жіночі').toBe(true)
    await page.goto('/app/more')
    await page.getByRole('button', { name: 'Темна' }).click()
    await page.reload()
    expect(await look(page)).toMatchObject({ sex: 'f', theme: 'dark', page: 'rgb(29, 10, 22)', bar: '#1d0a16' })
    for (const path of ['', '/progress', '/history', '/bros', '/more']) {
      await page.goto(`/app${path}`)
      await expect(page.getByRole('navigation')).toBeVisible()
      expect(await page.locator('body').innerText(), path).not.toMatch(/братв|банд|грязнул/i)
    }
    await expect(page.getByRole('navigation').getByRole('link')).toHaveText(['Сьогодні', 'Прогрес', 'Історія', 'Сестри', 'Ще'])
    // Старі сповіщення й закладки не ведуть у порожнечу
    await page.goto('/app/feed?person=1')
    await expect(page).toHaveURL(/\/app\/bros\?person=1$/)
    await page.goto('/app/dumbbells')
    await expect(page).toHaveURL(/\/app\/bros$/)
  })
})
