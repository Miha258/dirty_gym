import { expect, test, type Browser } from '@playwright/test'
import { mailTo, owner, PASSWORD, quickUser, uniqueEmail } from '../integration/helpers.ts'

test.skip(!process.env.E2E_URL, 'потрібен сервер: docker compose up')

async function device(browser: Browser) {
  const page = await (await browser.newContext()).newPage()
  page.setDefaultTimeout(10_000)
  return page
}
const fill = async (page: import('@playwright/test').Page, email: string, button: 'Увійти' | 'Створити акаунт') => {
  if (button === 'Створити акаунт') await page.getByRole('button', { name: button }).click()
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Пароль').fill(PASSWORD)
  await page.getByRole('button', { name: button }).click()
}
const named = async (page: import('@playwright/test').Page, name: string) => {
  await page.getByRole('textbox', { name: 'Ім’я' }).fill(name)
  await page.getByRole('button', { name: 'Зберегти' }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
}

test('без входу не видно жодного екрана', async ({ browser }) => {
  const p = await device(browser)
  for (const path of ['/', '/progress', '/body', '/history', '/bros', '/feed', '/dumbbells', '/more', '/more/templates']) {
    await p.goto(`/app${path}`)
    await expect(p.getByRole('button', { name: 'Увійти', exact: true })).toBeVisible()
    await expect(p.getByRole('navigation')).toHaveCount(0)
  }
  await p.goto('/app#login-error=' + encodeURIComponent('Вхід скасовано'))
  await expect(p.getByRole('alert')).toHaveText('Вхід скасовано')
})

test('реєстрація, два пристрої, вихід, чужий акаунт, видалення', async ({ browser }) => {
  test.setTimeout(60_000)
  await owner.query('truncate rate_limits')
  const email = uniqueEmail('ui')
  const a = await device(browser)
  await a.goto('/app')
  await fill(a, email, 'Створити акаунт')
  await expect(a.getByRole('alert')).toContainText('Лист надіслано')
  const mail = await device(browser)
  await mail.goto((await mailTo(email)).link)
  await mail.getByRole('button', { name: 'Підтвердити email' }).click()
  await expect(mail.getByRole('heading')).toHaveText('Email підтверджено')
  await a.getByRole('button', { name: 'У мене вже є акаунт' }).click()
  await a.getByRole('button', { name: 'Увійти', exact: true }).click()
  await named(a, 'Міша')
  await a.getByRole('button', { name: 'Почати тренування' }).click()
  await a.getByRole('button', { name: 'Додати вправу' }).click()
  await a.getByRole('button', { name: /^Жим лежачи/ }).click()
  await a.getByRole('textbox', { name: 'Вага, кг' }).fill('77,5')
  await a.getByRole('button', { name: 'Записати підхід' }).click()
  await a.getByRole('button', { name: /^Підхід 77,5/ }).waitFor()

  await a.getByRole('link', { name: 'Ще' }).click()
  await expect(a.getByText(/Синхронізовано о/)).toBeVisible()
  await a.getByRole('button', { name: 'Синхронізувати' }).click()
  await expect.poll(async () => (await owner.query('select 1 from sets s join users u on u.id = s.user_id where u.email = $1', [email])).rowCount).toBe(1)

  const b = await device(browser)
  await b.goto('/app')
  await fill(b, email, 'Увійти')
  await expect(b.getByRole('button', { name: /^Підхід 77,5/ })).toHaveCount(1)
  await b.getByRole('button', { name: 'Записати підхід' }).click()
  await expect(b.getByRole('button', { name: /^Підхід 77,5/ })).toHaveCount(2)
  await b.waitForResponse((r) => r.url().includes('/sync/pull') && r.ok())
  await a.getByRole('button', { name: 'Синхронізувати' }).click()
  await a.getByRole('link', { name: 'Сьогодні' }).click()
  await expect(a.getByRole('button', { name: /^Підхід 77,5/ })).toHaveCount(2)

  // Сесію відкликано з іншого пристрою: дані лишаються, просимо увійти
  await a.getByRole('link', { name: 'Ще' }).click()
  await a.getByText('Керувати акаунтом').click()
  await a.getByRole('button', { name: 'Вийти на інших пристроях' }).click()
  await expect(a.getByText('На інших пристроях виконано вихід')).toBeVisible()
  await b.reload()
  await expect(b.getByText(/Сесія завершилась/)).toBeVisible()
  await expect(b.getByRole('navigation')).toHaveCount(0)
  await fill(b, email, 'Увійти')
  await expect(b.getByRole('button', { name: /^Підхід 77,5/ })).toHaveCount(2)

  await a.getByRole('button', { name: 'Видалити акаунт' }).click()
  await a.getByLabel('Пароль для підтвердження').fill(PASSWORD)
  await a.getByRole('dialog').getByRole('button', { name: 'Видалити акаунт' }).click()
  await expect(a.getByLabel('Email')).toBeVisible()
  expect((await owner.query('select 1 from users where email = $1', [email])).rowCount).toBe(0)

  // Інший акаунт на пристрої b: чужі тренування не показуємо й не змішуємо
  await expect(b.getByRole('button', { name: /^Підхід 77,5/ })).toHaveCount(2)
  await b.reload()
  await expect(b.getByLabel('Email')).toBeVisible()
  const [name, value] = (await quickUser()).cookie.split('=')
  await b.context().clearCookies()
  await b.context().addCookies([{ name, value, url: process.env.E2E_URL! }])
  await b.reload()
  await expect(b.getByText('На пристрої дані іншого акаунта')).toBeVisible()
  await expect(b.getByRole('navigation')).toHaveCount(0)
  b.on('dialog', (d) => void d.accept())
  await b.getByRole('button', { name: 'Очистити пристрій і продовжити' }).click()
  await named(b, 'Інший')
  await b.getByRole('link', { name: 'Сьогодні' }).click()
  await expect(b.getByRole('button', { name: 'Почати тренування' })).toBeVisible()
})
