import { expect, test } from '@playwright/test'
import { PASSWORD, uniqueEmail } from '../integration/helpers.ts'

const URL_ = process.env.E2E_NOMAIL_URL
test.skip(!URL_, 'потрібен сервер без пошти: docker compose --profile nomail up -d')

test('без пошти реєстрація одразу впускає, про листи не згадуємо', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('install-later', '9999999999999'))
  await page.goto(`${URL_}/app`)
  await expect(page.getByRole('button', { name: 'Створити акаунт' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Забув пароль' })).toHaveCount(0)
  const email = uniqueEmail('ui-nomail')
  const submit = async (button: string, password = PASSWORD) => {
    await page.getByLabel('Email').fill(email)
    await page.getByLabel('Пароль').fill(password)
    await page.getByRole('button', { name: button, exact: true }).click()
  }
  await page.getByRole('button', { name: 'Створити акаунт' }).click()
  await expect(page.getByText('Збережи пароль')).toBeVisible()
  await submit('Створити акаунт')
  await page.getByRole('textbox', { name: 'Ім’я' }).fill('Міша')
  await page.getByRole('button', { name: 'Зберегти' }).click()
  await page.getByRole('link', { name: 'Ще' }).click()
  await expect(page.getByText(email)).toBeVisible()
  await page.getByRole('button', { name: 'Вийти', exact: true }).click()
  await page.getByRole('button', { name: 'Створити акаунт' }).click()
  await submit('Створити акаунт')
  await expect(page.getByRole('alert')).toContainText('уже є')
  await page.getByRole('button', { name: 'У мене вже є акаунт' }).click()
  await submit('Увійти', 'wrong-password')
  await expect(page.getByRole('alert')).toHaveText('Неправильний email або пароль.')
  await submit('Увійти')
  await expect(page.getByRole('navigation')).toBeVisible()
})
