import { expect, test } from '@playwright/test'

test('грязнульки без мережі: старі фото на місці, нове не губиться мовчки', async ({ page }, info) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  if (info.project.name === 'android') await page.setViewportSize({ width: 360, height: 640 })
  await page.goto('/app')
  await page.getByRole('link', { name: 'Грязь' }).click()
  await page.getByRole('button', { name: 'Грязнульки' }).click()
  await expect(page.getByText('Сервер тимчасово недоступний')).toBeVisible()
  await page.context().setOffline(true)
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
  await expect(page.getByText('Рейтинг працює лише з інтернетом')).toBeVisible()
  // Емуляція офлайну у WebKit блокує й blob:, тому далі «немає зв'язку» — це недоступний сервер
  await page.context().setOffline(false)
  const saved = page.getByRole('region', { name: 'Лише на цьому телефоні' })
  await expect(saved).toHaveCount(0)

  await page.getByLabel('Фото з камери').setInputFiles('public/icon-512.png')
  await page.getByLabel('Назва грязнульки').fill('Гиря')
  await page.getByRole('button', { name: 'Запостити' }).click()
  await expect(page.getByRole('dialog').getByRole('alert')).toBeVisible()
  await expect(page.getByLabel('Назва грязнульки'), 'фото й назва лишаються, можна повторити').toHaveValue('Гиря')
  await page.getByRole('button', { name: 'Закрити' }).click()
  await page.getByLabel('Фото з галереї').setInputFiles({ name: 'a.jpg', mimeType: 'image/jpeg', buffer: Buffer.from('не фото') })
  await expect(page.getByText('Не вдалося відкрити фото')).toBeVisible()

  // Фото, зроблене в старій версії
  await page.evaluate(async () => {
    const c = document.createElement('canvas'); c.width = c.height = 40; c.getContext('2d')!.fillRect(0, 0, 40, 40)
    const row = { id: crypto.randomUUID(), name: 'Старе тако', photo: c.toDataURL('image/jpeg'), scores: [10, 10], created_at: new Date().toISOString(), updated_at: new Date().toISOString() }
    const open = indexedDB.open((await indexedDB.databases())[0].name!)
    await new Promise<void>((done) => { open.onsuccess = () => { const tx = open.result.transaction('dumbbells', 'readwrite'); tx.objectStore('dumbbells').put(row); tx.oncomplete = () => { open.result.close(); done() } } })
  })
  await page.reload()
  const items = saved.getByRole('listitem')
  await expect(items).toHaveText(['Старе тако'])
  await items.nth(0).getByRole('button').click()
  await expect(page.getByRole('button', { name: /^Оцінка/ }), 'сам себе не оціниш').toHaveCount(0)
  await expect(page.getByText('Твоя оцінка 10 буде видна як оцінка автора')).toBeVisible()
  await page.screenshot({ path: `test-results/shots/${info.project.name}-dirt-old.png` })
  await page.getByRole('button', { name: 'Показати братві' }).click()
  await expect(page.getByRole('status').filter({ hasText: /зв’яз|сервер/i }).first()).toBeVisible()
  await expect(items, 'не надіслалось, отже лишилось тут').toHaveCount(1)
  page.on('dialog', (d) => void d.accept())
  await page.getByRole('button', { name: 'Видалити', exact: true }).click()
  await expect(items).toHaveCount(0)
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0)
  expect(errors).toEqual([])
})
