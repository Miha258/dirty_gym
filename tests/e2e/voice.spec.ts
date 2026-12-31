import { expect, test } from '@playwright/test'
import { mockSpeech, say, startWith } from './helpers.ts'

const sets = (page: import('@playwright/test').Page) => page.getByRole('list', { name: 'Записані підходи' }).getByRole('listitem')

test('фрази: запис, повтор, скасування, інша вправа', async ({ page }) => {
  await mockSpeech(page)
  await startWith(page, 'Жим лежачи')
  await say(page, 'вісімдесят на десять')
  await expect(sets(page)).toHaveCount(1)
  await expect(sets(page).first()).toContainText(/80\s×\s10/)
  await say(page, 'ще один такий самий')
  await expect(sets(page)).toHaveCount(2)
  await say(page, 'скасуй')
  await expect(sets(page)).toHaveCount(1)
  await say(page, 'присідання три по п’ять з вагою 100')
  await expect(page.getByRole('heading', { name: 'Присідання зі штангою', level: 2 })).toBeVisible()
  await expect(sets(page)).toHaveCount(3)
  await page.getByRole('button', { name: 'Скасувати' }).click()
  await expect(sets(page)).toHaveCount(0)
})

test('голосом можна почати порожнє тренування', async ({ page }) => {
  await mockSpeech(page)
  await page.goto('/app')
  await page.getByRole('button', { name: 'Почати тренування' }).click()
  await say(page, 'жим лежачи 82 з половиною на 8')
  await expect(sets(page).first()).toContainText(/82,5\s×\s8/)
})

test('нетипова вага питає підтвердження і не записується сама', async ({ page }) => {
  await mockSpeech(page)
  await startWith(page, 'Жим лежачи')
  await say(page, '80 на 10')
  await expect(sets(page)).toHaveCount(1)
  await say(page, '18 на 10')
  const dialog = page.getByRole('dialog', { name: 'Правильно почув?' })
  await expect(dialog).toContainText('сильно відрізняється')
  await expect(sets(page)).toHaveCount(1)
  await dialog.getByRole('textbox', { name: 'Вага, кг' }).fill('80')
  await dialog.getByRole('button', { name: 'Записати' }).click()
  await expect(sets(page)).toHaveCount(2)
})

test('мовчазне зависання: через 5 с відкривається поле з диктовкою, після другого разу одразу', async ({ page }) => {
  await mockSpeech(page, 'hang')
  await startWith(page, 'Жим лежачи')
  const mic = page.getByRole('button', { name: 'Записати голосом' })
  const dialog = page.getByRole('dialog', { name: 'Скажи або напиши' })
  await mic.click()
  await expect(dialog).toBeVisible({ timeout: 7000 })
  await expect(dialog.getByLabel('Підхід текстом')).toBeFocused()
  await dialog.getByLabel('Підхід текстом').fill('80 на 10')
  await dialog.getByRole('button', { name: 'Записати' }).click()
  await expect(sets(page)).toHaveCount(1)
  await mic.click()
  await expect(dialog).toBeVisible({ timeout: 7000 })
  await dialog.getByRole('button', { name: 'Закрити' }).click()
  await mic.click()
  await expect(dialog).toBeVisible({ timeout: 1000 })
  await expect(dialog.getByRole('button', { name: /Спробувати мікрофон/ })).toBeVisible()
})

for (const mode of ['blocked', 'missing'] as const) {
  test(`розпізнавання ${mode}: одразу поле з диктовкою`, async ({ page }) => {
    await mockSpeech(page, mode)
    await startWith(page, 'Жим лежачи')
    await page.getByRole('button', { name: 'Записати голосом' }).click()
    await expect(page.getByRole('dialog', { name: 'Скажи або напиши' })).toBeVisible({ timeout: 2000 })
  })
}
