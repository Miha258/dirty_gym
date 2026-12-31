import { expect, test, type Page } from '@playwright/test'

const main = (p: Page) => p.getByRole('heading', { name: 'Щоденник силових для тебе і братви' })
const offer = (p: Page, outcome: 'accepted' | 'dismissed') => p.evaluate((outcome) => {
  dispatchEvent(Object.assign(new Event('beforeinstallprompt', { cancelable: true }), { prompt: async () => { (window as any).asked = true; if (outcome === 'accepted') dispatchEvent(new Event('appinstalled')) }, userChoice: Promise.resolve({ outcome }) }))
}, outcome)
const shot = async (p: Page, name: string, fullPage = false) => {
  expect(await p.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0)
  await p.screenshot({ path: `test-results/shots/${test.info().project.name}-landing-${name}.png`, fullPage })
}

test('корінь сайту — лендінг, додаток відкривається з нього', async ({ page }, info) => {
  await page.goto('/')
  await expect(main(page)).toBeVisible()
  await expect(page.getByRole('navigation')).toHaveCount(0)
  if (info.project.name === 'iphone') {
    // Системної пропозиції на iPhone не буває: вікно з кроками відкривається саме
    const alert = page.getByRole('dialog', { name: 'Встанови за 3 кроки' })
    await expect(alert.getByRole('listitem')).toHaveCount(3)
    await expect(alert).toContainText('Прогорни список униз')
    await expect(alert).toContainText('Розгорни список стрілкою')
    await shot(page, 'alert')
    await alert.getByRole('button', { name: 'Не зараз' }).click()
    await expect(alert).toHaveCount(0)
  }
  await expect(page.getByRole('region', { name: 'Як встановити' })).toContainText(info.project.name === 'iphone' ? 'На початковий екран' : 'Відкрий меню браузера')
  await page.evaluate(() => Promise.all([...document.images].map((i) => i.decode().catch(() => {}))))
  await shot(page, 'steps', true)
  await page.getByRole('link', { name: 'Відкрити в браузері' }).click()
  await expect(page).toHaveURL(/\/app$/)
  await expect(page.getByRole('button', { name: 'Почати тренування' })).toBeVisible()
  await expect(page.getByRole('dialog')).toHaveCount(0)
})

test('кнопка відкриває системне вікно; відмова повертає кроки, згода каже, де шукати', async ({ page }, info) => {
  test.skip(info.project.name === 'iphone', 'Safari не має такої події')
  await page.goto('/')
  await expect(main(page)).toBeVisible()
  await offer(page, 'dismissed')
  // Вікно з'являється саме, без жодного дотику
  const alert = page.getByRole('dialog', { name: 'Встанови Dirty Gym' })
  await expect(alert).toBeVisible()
  await shot(page, 'alert')
  await alert.getByRole('button', { name: 'Пізніше' }).click()
  await expect(alert).toHaveCount(0)
  await shot(page, 'button')
  await page.getByRole('button', { name: 'Встановити додаток' }).click()
  await expect(page.getByText('Відкрий меню браузера')).toBeVisible()
  await offer(page, 'accepted')
  await page.getByRole('button', { name: 'Встановити додаток' }).click()
  await expect(page.getByRole('status')).toContainText('з іконки на головному екрані')
  expect(await page.evaluate(() => (window as any).asked)).toBe(true)
})

test('старі адреси ведуть у додаток, встановлений додаток минає лендінг', async ({ page }) => {
  await page.goto('/more/templates')
  await expect(page).toHaveURL(/\/app\/more\/templates$/)
  await page.goto('/dumbbells#x=1')
  await expect(page, 'рейтинг тепер на екрані «Грязнульки»').toHaveURL(/\/app\/feed$/)
  await page.addInitScript(() => { const mm = window.matchMedia.bind(window); window.matchMedia = (q) => (q.includes('standalone') ? ({ matches: true } as MediaQueryList) : mm(q)) })
  await page.goto('/')
  await expect(page).toHaveURL(/\/app$/)
  await expect(page.getByRole('button', { name: 'Почати тренування' })).toBeVisible()
})

test('iPhone: кроки й стрілка залежать від версії Safari та браузера', async ({ browser }, info) => {
  test.skip(info.project.name !== 'iphone')
  const ua = (tail: string) => `Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) ${tail}`
  for (const [name, tail, step, arrow] of [['26', 'Version/26.1 Mobile/15E148 Safari/604.1', 'праворуч унизу екрана', 0.85], ['18', 'Version/18.6 Mobile/15E148 Safari/604.1', '«Поділитися» внизу екрана', 0.5], ['chrome', 'CriOS/143.0.0.0 Mobile/15E148 Safari/604.1', '«Поділитися» біля адреси', null]] as const) {
    const page = await (await browser.newContext({ userAgent: ua(tail), viewport: { width: 393, height: 660 } })).newPage()
    await page.goto('/')
    const alert = page.getByRole('dialog', { name: 'Встанови за 3 кроки' })
    await expect(alert.getByRole('listitem').first()).toContainText(step)
    const box = arrow === null ? null : await alert.locator('.point-down').boundingBox()
    if (box) expect(Math.abs((box.x + box.width / 2) / 393 - arrow!), `стрілка над кнопкою, Safari ${name}`).toBeLessThan(0.06)
    else await expect(alert.locator('.point-down')).toHaveCount(0)
    await shot(page, `alert-${name}`)
  }
})

test('вбудований браузер: ведемо в справжній', async ({ browser }, info) => {
  const ip = info.project.name === 'iphone'
  const userAgent = ip ? 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 360.0'
    : 'Mozilla/5.0 (Linux; Android 15; Pixel 9; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/140.0.0.0 Mobile Safari/537.36'
  const page = await (await browser.newContext({ userAgent })).newPage()
  await page.goto('/')
  await expect(page.getByText('Звідси встановити не вийде')).toBeVisible()
  if (ip) await expect(page.getByRole('button', { name: 'Скопіювати посилання' })).toBeVisible()
  else expect(await page.getByRole('link', { name: 'Відкрити в Chrome' }).getAttribute('href')).toMatch(/^intent:\/\/localhost:4173\/#Intent;scheme=https;package=com\.android\.chrome;/)
  await shot(page, 'embedded')
})

test('комп’ютер: відкрити або встановити', async ({ browser }, info) => {
  test.skip(info.project.name === 'iphone')
  const page = await (await browser.newContext({ userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36', viewport: { width: 1280, height: 800 }, isMobile: false, hasTouch: false })).newPage()
  await page.goto('/')
  await expect(page.getByRole('link', { name: 'Відкрити в браузері' })).toBeVisible()
  await offer(page, 'accepted')
  const alert = page.getByRole('dialog', { name: 'Встанови Dirty Gym' })
  await expect(alert).toBeVisible()
  await shot(page, 'desktop')
  await alert.getByRole('button', { name: 'Встановити' }).click()
  await expect(alert).toHaveCount(0)
  await expect(page.getByRole('status')).toContainText('Встановлено')
})
