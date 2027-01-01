import { expect, test } from '@playwright/test'
import { backup, daysAgo, restore, x3 } from './helpers.ts'

const history = backup(
  [...Array(10)].flatMap((_, i): Parameters<typeof backup>[0] => {
    const w = 9 - i
    return [
      { ago: w * 7 + 3, name: 'Груди й спина', ex: { 'bench-press': x3(70 + Math.floor(i / 2) * 2.5, i % 2 ? 12 : 9), 'lat-pulldown': x3(60, i > 6 ? 10 : 8 + (i % 3)), 'pull-up': x3(0, 6 + Math.floor(i / 3)) } },
      { ago: w * 7 + 1, name: 'Ноги', ex: { squat: x3(90 + i * 2.5, 8), 'leg-curl': x3(40, 12) } },
    ]
  }),
  Object.fromEntries([...Array(30)].map((_, i) => [i * 2, 80 + i * 0.08 + Math.sin(i * 1.7) * 0.6].map((x, j) => (j ? Math.round(x * 10) / 10 : x)))),
  [40, 5].map((ago, i) => ({ id: daysAgo(ago, 12).slice(0, 10), updated_at: daysAgo(ago), deleted_at: null, chest: 100 + i, waist: 86 - i, hips: 98, biceps: 36 + i / 2, thigh: null, calf: null })),
)

for (const [name, sex, theme] of [['dark', 'm', 'dark'], ['light', 'm', 'light'], ['her', 'f', 'light'], ['her-dark', 'f', 'dark']] as const) {
  test(`екрани без помилок і горизонтального переповнення: ${name}`, async ({ page }, info) => {
    const errors: string[] = []
    page.on('pageerror', (e) => errors.push(e.message))
    page.on('console', (m) => m.type() === 'error' && !m.text().startsWith('Failed to load resource') && errors.push(m.text()))
    if (info.project.name === 'android') await page.setViewportSize({ width: 360, height: 640 })
    await page.addInitScript(([s, t]) => { localStorage.setItem('sex', s); localStorage.setItem('theme', t) }, [sex, theme])
    await restore(page, history)
    const shot = async (screen: string, fullPage = true) => {
      const over = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)
      expect(over, `${screen}: горизонтальне переповнення`).toBeLessThanOrEqual(0)
      await page.screenshot({ path: `test-results/shots/${info.project.name}-${name}-${screen}.png`, fullPage })
    }
    await page.waitForTimeout(3600)
    await shot('more')
    await page.getByRole('link', { name: 'Прогрес' }).click()
    await expect(page.locator('.recharts-line-dot').first()).toBeVisible()
    await shot('progress')
    await page.getByRole('button', { name: 'Тіло' }).click()
    await expect(page.locator('.recharts-line-dot').first()).toBeVisible()
    await shot('body')
    await page.getByRole('link', { name: 'Історія' }).click()
    await shot('history', false)
    // Двадцять тренувань — дві картки, а всередині всі дати
    const cards = page.getByRole('main').getByRole('link')
    await expect(cards).toHaveText([/^Ноги.*10 тренувань/, /^Груди й спина.*10 тренувань/])
    await cards.nth(1).click()
    await expect(page.getByRole('heading', { name: 'Груди й спина' })).toBeVisible()
    await expect(page.locator('a[href^="/app/history/"]')).toHaveCount(10)
    await shot('group')
    await page.locator('a[href^="/app/history/"]').nth(1).click()
    await expect(page.getByText('Робочі підходи')).toBeVisible()
    await shot('workout')
    await page.getByRole('link', { name: 'До історії' }).click()
    await expect(page.locator('a[href^="/app/history/"]')).toHaveCount(10)
    await page.getByRole('link', { name: 'Сьогодні' }).click()
    await shot('start', false)
    await page.getByRole('button', { name: /^Груди й спина/ }).first().click()
    await page.getByRole('button', { name: 'Записати підхід' }).click()
    await expect(page.getByRole('list', { name: 'Записані підходи' }).getByRole('listitem')).toHaveCount(1)
    await page.waitForTimeout(1000)
    await shot('today', false)
    await page.getByRole('button', { name: 'Вправа', exact: true }).click()
    await shot('picker', false)
    expect(errors).toEqual([])
  })
}
