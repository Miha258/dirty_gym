import { expect, test } from '@playwright/test'
import { PASSWORD, uniqueEmail } from '../integration/helpers.ts'

const URL_ = process.env.E2E_NOMAIL_URL
test.skip(!URL_, 'потрібен сервер без пошти: docker compose --profile nomail up -d')

test('без пошти реєстрація одразу впускає, про листи не згадуємо', async ({ page }) => {
  await page.goto(`${URL_}/more`)
  await expect(page.getByText('Збережи пароль')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Забув пароль' })).toHaveCount(0)
  const email = uniqueEmail('ui-nomail')
  const submit = async (button: string, password = PASSWORD) => {
    await page.getByLabel('Email').fill(email)
    await page.getByLabel('Пароль').fill(password)
    await page.getByRole('button', { name: button }).click()
  }
  await submit('Створити акаунт')
  await expect(page.getByText(/Синхронізовано о/)).toBeVisible()
  await expect(page.getByText(email)).toBeVisible()
  await page.getByRole('button', { name: 'Вийти', exact: true }).click()
  await submit('Створити акаунт')
  await expect(page.getByRole('alert')).toContainText('уже є')
  await submit('Увійти', 'wrong-password')
  await expect(page.getByRole('alert')).toHaveText('Неправильний email або пароль.')
  await submit('Увійти')
  await expect(page.getByText(/Синхронізовано о/)).toBeVisible()
})
