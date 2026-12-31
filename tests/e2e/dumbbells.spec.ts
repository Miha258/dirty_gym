import { expect, test, type Page } from '@playwright/test'

const add = async (page: Page, input: string, file: string, name: string, score: number) => {
  await page.getByLabel(input).setInputFiles(file)
  await page.getByLabel('Назва гантелі').fill(name)
  await expect(page.getByRole('button', { name: 'Додати в рейтинг' })).toBeDisabled()
  await page.getByRole('button', { name: `Оцінка ${score}`, exact: true }).click()
  await page.screenshot({ path: `test-results/shots/${test.info().project.name}-dumbbell-add.png` })
  await page.getByRole('button', { name: 'Додати в рейтинг' }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
}

test('гантелі: фото, оцінка, рейтинг, скасування, перезавантаження', async ({ page }, info) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  if (info.project.name === 'android') await page.setViewportSize({ width: 360, height: 640 })
  await page.goto('/app')
  await page.getByRole('link', { name: 'Грязь' }).click()
  await page.getByRole('button', { name: 'Грязнульки' }).click()
  await expect(page.getByText('Рейтинг порожній')).toBeVisible()
  await add(page, 'Фото з камери', 'public/icon-512.png', 'Хромована 10 кг', 6)
  await add(page, 'Фото з галереї', 'public/icon-192.png', 'Гумова шестигранна з потертою ручкою 22,5 кг', 9)
  const items = page.getByRole('list', { name: 'Рейтинг' }).getByRole('listitem')
  await expect(items).toHaveText([/^1Гумова.*1 оцінка9$/, /^2Хромована 10 кг1 оцінка6$/])

  await items.nth(0).getByRole('button').click()
  await page.screenshot({ path: `test-results/shots/${info.project.name}-dumbbell-rate.png` })
  await page.getByRole('button', { name: 'Оцінка 0', exact: true }).click()
  await expect(items).toHaveText([/^1Хромована/, /^2Гумова.*2 оцінки4,5$/])
  await page.getByRole('button', { name: 'Скасувати' }).click()
  await expect(items).toHaveText([/^1Гумова/, /^2Хромована/])

  await page.reload()
  await expect(items).toHaveCount(2)
  expect(await items.nth(0).locator('img').evaluate((i: HTMLImageElement) => i.decode().then(() => i.naturalWidth))).toBeGreaterThan(0)
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0)
  await page.screenshot({ path: `test-results/shots/${info.project.name}-dumbbells.png` })

  page.on('dialog', (d) => void d.accept())
  await items.nth(1).getByRole('button').click()
  await page.getByRole('button', { name: 'Видалити', exact: true }).click()
  await expect(items).toHaveCount(1)

  await page.getByLabel('Фото з галереї').setInputFiles({ name: 'a.jpg', mimeType: 'image/jpeg', buffer: Buffer.from('не фото') })
  await expect(page.getByText('Не вдалося відкрити фото')).toBeVisible()
  expect(errors).toEqual([])
})
