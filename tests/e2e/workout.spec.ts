import { expect, test } from '@playwright/test'
import { backup, restore, startWith, x3 } from './helpers.ts'

const sets = (page: import('@playwright/test').Page) => page.getByRole('list', { name: 'Записані підходи' }).getByRole('listitem')

test('перше тренування: вага вручну, далі один дотик, завершення та історія', async ({ page }) => {
  await startWith(page, 'Жим лежачи')
  await expect(page.getByRole('button', { name: 'Вкажи вагу' })).toBeDisabled()
  await page.getByRole('textbox', { name: 'Вага, кг' }).fill('82,5')
  await page.getByRole('button', { name: 'Записати підхід' }).click()
  await expect(sets(page)).toHaveCount(1)
  await page.getByRole('button', { name: 'Записати підхід' }).click()
  await expect(sets(page)).toHaveCount(2)
  await expect(sets(page).nth(1)).toContainText('82,5')
  await page.getByRole('button', { name: 'Повторення: більше' }).click()
  await page.getByRole('button', { name: 'Записати підхід' }).click()
  await expect(sets(page).nth(2)).toContainText(/82,5\s×\s9/)

  // В історії воно одразу, без жодного «завершити»
  await expect(page.getByRole('button', { name: /Завершити|Скасувати тренування/ })).toHaveCount(0)
  await page.getByRole('link', { name: 'Історія' }).click()
  await page.getByRole('link', { name: /3 робочі підходи.*Жим лежачи/ }).click()
  await expect(page.getByText(/ще триває/)).toBeVisible()
  await expect(page.getByText(/2\s?063\sкг/)).toBeVisible()
  await page.getByRole('link', { name: 'Сьогодні' }).click()
  await expect(sets(page)).toHaveCount(3)
  // Дві години перерви ще те саме тренування, понад три — вже закінчене, часом останнього підходу
  await page.clock.setFixedTime(Date.now() + 2 * 3_600_000)
  await page.reload()
  await expect(sets(page)).toHaveCount(3)
  await page.clock.setFixedTime(Date.now() + 3.1 * 3_600_000)
  await page.reload()
  await expect(page.getByRole('button', { name: 'Почати тренування' })).toBeVisible()
  await page.getByRole('link', { name: 'Історія' }).click()
  await page.getByRole('link', { name: /Жим лежачи/ }).click()
  await expect(page.getByText(/(^| )0 хв$/)).toBeVisible()
  // Дописаний заднім числом підхід не відкриває тренування і не змінює тривалості
  await page.getByRole('button', { name: /^Ще підхід/ }).click()
  await expect(page.getByText('4', { exact: true })).toBeVisible()
  await page.reload()
  await expect(page.getByText(/(^| )0 хв$/)).toBeVisible()
})

test('випадково почате тренування скасовується і не лишає сліду', async ({ page }) => {
  await startWith(page, 'Жим лежачи')
  await page.getByRole('button', { name: 'Скасувати тренування' }).click()
  await expect(page.getByRole('button', { name: 'Почати тренування' })).toBeVisible()
  await page.getByRole('link', { name: 'Історія' }).click()
  await expect(page.getByText('Тренувань ще немає')).toBeVisible()
})

test('рекомендація підставлена: перший підхід одним дотиком', async ({ page }) => {
  await restore(page, backup([{ ago: 3, name: 'Груди', ex: { 'bench-press': x3(80, 12) } }]))
  await page.getByRole('link', { name: 'Сьогодні' }).click()
  await page.getByRole('button', { name: /^Груди,/ }).click()
  await expect(page.getByText(/Додай вагу: 82,5 кг × 8/)).toBeVisible()
  await page.getByRole('button', { name: 'Записати підхід' }).click()
  await expect(sets(page)).toHaveCount(1)
  await expect(sets(page).first()).toContainText(/82,5\s×\s8/)
})

test('редагування, розминка, видалення підходу', async ({ page }) => {
  await startWith(page, 'Жим лежачи')
  await page.getByRole('textbox', { name: 'Вага, кг' }).fill('40')
  await page.getByRole('button', { name: 'Розминковий' }).click()
  await page.getByRole('button', { name: 'Записати розминку' }).click()
  await expect(sets(page).first()).toContainText('розминка')
  await sets(page).first().getByRole('button').click()
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('button', { name: 'Повторення: більше' }).click()
  await dialog.getByRole('checkbox').uncheck()
  await dialog.getByRole('button', { name: 'Зберегти' }).click()
  await expect(sets(page).first()).toContainText(/40\s×\s9/)
  await expect(sets(page).first()).not.toContainText('розминка')
  await sets(page).first().getByRole('button').click()
  await page.getByRole('dialog').getByRole('button', { name: 'Видалити' }).click()
  await expect(sets(page)).toHaveCount(0)
})

test('перезавантаження посеред тренування нічого не губить', async ({ page }) => {
  await startWith(page, 'Присідання зі штангою')
  await page.getByRole('textbox', { name: 'Вага, кг' }).fill('100')
  await page.getByRole('button', { name: 'Записати підхід' }).click()
  await expect(sets(page)).toHaveCount(1)
  await page.reload()
  await expect(page.getByRole('heading', { name: 'Присідання зі штангою', level: 2 })).toBeVisible()
  await expect(sets(page)).toHaveCount(1)
})

test('шаблон: створити й почати за ним', async ({ page }) => {
  await page.goto('/app/more/templates')
  await page.getByRole('button', { name: 'Створити шаблон' }).click()
  await page.getByLabel('Назва шаблону').fill('День ніг')
  for (const n of ['Жим ногами', 'Згинання ніг']) {
    await page.getByRole('button', { name: 'Додати вправу' }).click()
    await page.getByLabel('Пошук вправи').fill(n)
    await page.getByRole('button', { name: new RegExp(`^${n}`) }).first().click()
  }
  await page.getByRole('button', { name: 'Зберегти шаблон' }).click()
  await page.getByRole('link', { name: 'Сьогодні' }).click()
  await page.getByRole('button', { name: /^День ніг/ }).click()
  await expect(page.getByRole('navigation', { name: 'Вправи тренування' }).getByRole('button', { name: /ногами|ніг/ })).toHaveCount(2)
})

test('налаштування вправи й нотатка впливають на екран', async ({ page }) => {
  await startWith(page, 'Жим ногами')
  await page.getByRole('button', { name: 'Налаштувати вправу' }).click()
  await page.getByRole('button', { name: 'Підходи: більше' }).click()
  await page.getByLabel(/Нотатка/).fill('Сидіння 4')
  await page.getByRole('dialog').getByRole('button', { name: 'Зберегти' }).click()
  await expect(page.getByText('4 × 8–12')).toBeVisible()
  await expect(page.getByText('Сидіння 4')).toBeVisible()
})

test('вага тіла й заміри', async ({ page }) => {
  await page.goto('/app/body')
  await page.getByRole('textbox', { name: /Вага сьогодні/ }).fill('81,4')
  await page.getByRole('button', { name: 'Записати вагу' }).click()
  await expect(page.getByRole('button', { name: 'Оновити вагу' })).toBeVisible()
  await page.getByRole('button', { name: 'Записати', exact: true }).click()
  await page.getByRole('dialog').getByLabel('Талія').fill('84,5')
  await page.getByRole('button', { name: 'Зберегти заміри' }).click()
  await expect(page.getByRole('button', { name: /Талія/ })).toContainText('84,5')
})

test('зіпсована резервна копія відхиляється', async ({ page }) => {
  await page.goto('/app/more')
  await page.getByLabel('Файл резервної копії').setInputFiles({ name: 'b.json', mimeType: 'application/json', buffer: Buffer.from('{"a":1}') })
  await expect(page.getByText('Це не резервна копія щоденника')).toBeVisible()
})

test('офлайн: додаток відкривається і записує', async ({ page, context, browserName }) => {
  test.skip(browserName !== 'chromium', 'Playwright не вміє service worker офлайн у WebKit')
  await page.goto('/app')
  await page.evaluate(() => navigator.serviceWorker.ready)
  await page.reload()
  await context.setOffline(true)
  await startWith(page, 'Жим лежачи')
  await page.getByRole('textbox', { name: 'Вага, кг' }).fill('60')
  await page.getByRole('button', { name: 'Записати підхід' }).click()
  await expect(sets(page)).toHaveCount(1)
  await page.reload()
  await expect(sets(page)).toHaveCount(1)
  await page.getByRole('link', { name: 'Прогрес' }).click()
  await expect(page.getByRole('heading', { name: 'Прогрес' })).toBeVisible()
})

test('рекорд святкуємо один раз і лише проти минулих тренувань', async ({ page }) => {
  await restore(page, backup([{ ago: 3, ex: { 'bench-press': x3(60, 8) } }]))
  await startWith(page, 'Жим лежачи')
  const layers = () => page.evaluate(() => (window as any).__bursts)
  await page.evaluate(() => { const w = window as any; w.__bursts = 0; new MutationObserver((l) => l.forEach((m) => m.addedNodes.forEach((n) => { if ((n as HTMLElement).style?.zIndex === '60') w.__bursts++ }))).observe(document.body, { childList: true }) })
  await page.getByRole('textbox', { name: /^Вага/ }).fill('70')
  await page.getByRole('button', { name: /Записати підхід/i }).click()
  await expect(page.getByText('Новий рекорд: Жим лежачи')).toBeVisible()
  expect(await layers()).toBe(1)
  await page.getByRole('button', { name: /Записати підхід/i }).click()
  await expect(page.getByRole('list', { name: 'Записані підходи' }).getByRole('listitem')).toHaveCount(2)
  expect(await layers()).toBe(1)
  // «Я вийшов із залу» закінчує тренування і без мережі
  await page.getByRole('button', { name: 'Я вийшов із залу' }).click()
  await expect(page).toHaveURL(/history\/.+/)
  // Конфеті прибирає за собою
  await expect(page.locator('body > [aria-hidden=true] > i')).toHaveCount(0)
})
