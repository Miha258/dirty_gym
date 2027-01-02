import { expect, test } from '@playwright/test'
import { backup, daysAgo, restore, x3 } from './helpers.ts'

// Фіксуємо «сьогодні»: 1 січня місяць майже порожній, і саме тоді видно помилки з проміжками
const NOW = new Date(2027, 0, 1, 21)
const ago = (d: Date) => Math.round((new Date().setHours(18, 0, 0, 0) - d.getTime()) / 86_400_000)
const on = (y: number, m: number, d: number) => ago(new Date(y, m - 1, d, 18))

test('історія: дні, а не групи м’язів; проміжки, дотик до дати', async ({ page }, info) => {
  const json = JSON.parse(backup([
    { ago: on(2026, 12, 31), name: 'Груди, плечі, руки', ex: { 'bench-press': x3(80, 8) } },
    { ago: on(2026, 12, 21), name: 'Спина', ex: { 'lat-pulldown': x3(60, 10) } },
    { ago: on(2026, 11, 10), name: 'Ноги', ex: { squat: x3(100, 5) } },
    { ago: on(2026, 8, 10), name: 'Ноги', ex: { squat: x3(95, 5) } },
    { ago: on(2026, 3, 10), name: 'Ноги', ex: { squat: x3(90, 5) } },
    { ago: on(2025, 3, 10), name: 'Ноги', ex: { squat: x3(80, 5) } },
  ]))
  // Того самого 31 грудня почато ще одне
  const at = new Date(2026, 11, 31, 20).toISOString()
  const row = { updated_at: at, deleted_at: null }
  json.data.workouts.push({ ...row, id: 'two', name: 'Спина', started_at: at, finished_at: new Date(2026, 11, 31, 21).toISOString() })
  json.data.workout_exercises.push({ ...row, id: 'two-e', workout_id: 'two', exercise_id: 'lat-pulldown', position: 0 })
  json.data.sets.push({ ...row, id: 'two-s', workout_id: 'two', workout_exercise_id: 'two-e', exercise_id: 'lat-pulldown', position: 0, weight: 65, reps: 10, is_warmup: false, bodyweight: null, created_at: at })
  expect(daysAgo(on(2026, 12, 31)).slice(0, 10)).toBe('2026-12-31')
  await page.clock.setFixedTime(NOW)
  await restore(page, JSON.stringify(json))
  await page.goto('/app/history')
  const cards = page.locator('a[href^="/app/history/"]')
  const calendar = page.getByRole('region', { name: 'Календар тренувань' })
  const status = calendar.getByRole('status')
  const shot = async (name: string) => { await page.waitForTimeout(600); expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0); await page.screenshot({ path: `test-results/shots/${info.project.name}-history-${name}.png` }) }

  // Типово місяць; 31 грудня одна картка на обидва записи
  await expect(cards).toHaveText([/^четвер, 31 грудня.*4 робочі підходи.*Жим лежачи80\s×\s8.*Тяга верхнього блока65\s×\s10/i, /21 грудня/])
  await expect(status).toContainText(/2 груд\. – 1 січ\.2 тренування, 7 підходів/)
  await shot('month')
  for (const [name, n] of [['Квартал', 3], ['Пів року', 4], ['Рік', 5], ['Весь час', 6]] as const) { await page.getByRole('button', { name, exact: true }).click(); await expect(cards, name).toHaveCount(n) }

  // День без тренування пояснює, що там
  await calendar.getByRole('button', { name: /^5 січ/ }).click()
  await expect(status).toContainText('Нічого не заплановано')
  await shot('empty-day')
  await expect(cards).toHaveCount(0)
  await calendar.getByRole('button', { name: /^5 січ/ }).click()
  await expect(cards, 'ще один дотик повертає місяць').toHaveCount(2)
  await calendar.getByRole('button', { name: /^31 груд/ }).click()
  await expect(cards).toHaveCount(1)
  await expect(status).toContainText(/четвер, 31 грудня4 підходи/)
  // Другий день в іншому місяці
  await calendar.getByRole('button', { name: 'Попередній місяць' }).click()
  await calendar.getByRole('button', { name: /^20 груд/ }).click()
  await expect(status).toContainText('20 груд. – 31 груд.2 тренування')
  await shot('range')
  await calendar.getByRole('button', { name: 'Попередній місяць' }).click()
  await expect(status).toContainText('листопад 20261 тренування')
  await expect(cards).toHaveCount(1)
  await cards.click()
  await expect(page.getByRole('heading', { name: 'Вівторок, 10 листопада' })).toBeVisible()
  await page.getByRole('link', { name: 'До історії' }).click()
  await expect(status, 'проміжок не загубився').toContainText('листопад 2026')

  await page.getByRole('button', { name: 'Місяць', exact: true }).click()
  await cards.first().click()
  await expect(page.getByText('Груди, плечі, руки · Спина · 120 хв')).toBeVisible()
  await expect(page.getByRole('heading', { level: 2 })).toHaveText([/Нові рекорди/, 'Жим лежачи', 'Тяга верхнього блока'])
  await shot('day')
  page.on('dialog', (d) => void d.accept())
  await page.getByRole('button', { name: 'Видалити' }).click()
  await expect(cards).toHaveText([/21 грудня/])
})

test('день: одна вправа з двох записів разом, повтор підходу, редагування', async ({ page }, info) => {
  const json = JSON.parse(backup([
    { ago: on(2026, 12, 20), name: 'Груди', ex: { 'bench-press': [[40, 7]] } },
    { ago: on(2026, 12, 31), name: 'Груди', ex: { 'bench-press': [[40, 8]], 'barbell-curl': x3(25, 8) } },
  ]))
  const at = new Date(2026, 11, 31, 20).toISOString()
  const row = { updated_at: at, deleted_at: null }
  json.data.workouts.push({ ...row, id: 'two', name: 'Спина', started_at: at, finished_at: new Date(2026, 11, 31, 21).toISOString() })
  json.data.workout_exercises.push({ ...row, id: 'two-e', workout_id: 'two', exercise_id: 'bench-press', position: 0 })
  json.data.sets.push({ ...row, id: 'two-s', workout_id: 'two', workout_exercise_id: 'two-e', exercise_id: 'bench-press', position: 0, weight: 40, reps: 9, is_warmup: false, bodyweight: null, created_at: at })
  await page.clock.setFixedTime(NOW)
  await restore(page, JSON.stringify(json))
  await page.goto('/app/history')
  await page.getByRole('link', { name: /31 грудня/i }).click()
  const bench = page.getByRole('region', { name: 'Жим лежачи' })
  const curl = page.getByRole('region', { name: 'Згинання зі штангою' })
  const shot = async (name: string) => { await page.waitForTimeout(600); expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0); await page.screenshot({ path: `test-results/shots/${info.project.name}-history-${name}.png`, fullPage: true }) }

  await expect(page.getByRole('heading', { level: 2 })).toHaveText(['Нові рекорди', 'Жим лежачи', 'Згинання зі штангою'])
  await expect(bench.getByRole('listitem')).toHaveText([/^1 підхід × 8 повторень40\sкг$/, /^1 підхід × 9 повторень40\sкг$/])
  await expect(curl.getByRole('listitem')).toHaveText([/^3 підходи × 8 повторень25\sкг$/])
  await expect(page.getByText('Жим лежачи: повторення 9'), 'рекорд дня один').toHaveCount(1)
  await expect(page.getByText('Жим лежачи: повторення 8')).toHaveCount(0)
  await shot('compact')

  // Повтор і скасування
  await curl.getByRole('button', { name: /^Ще підхід 25/ }).click()
  await expect(curl.getByRole('listitem')).toHaveText([/^4 підходи × 8/])
  await page.getByRole('button', { name: 'Скасувати' }).click()
  await expect(curl.getByRole('listitem')).toHaveText([/^3 підходи × 8/])
  await bench.getByRole('button', { name: /^Ще підхід 40\s×\s9/ }).click()
  await expect(bench.getByRole('listitem')).toHaveText([/^1 підхід × 8/, /^2 підходи × 9/])
  await expect(page.getByText('Груди · Спина · 120 хв'), 'тривалість та сама').toBeVisible()

  // Редагування: підхід, нова вправа, прибрати вправу
  await expect(page.getByRole('button', { name: 'Продовжити' })).toHaveCount(0)
  await page.getByRole('button', { name: 'Редагувати' }).click()
  await expect(curl.getByRole('listitem')).toHaveCount(3)
  await curl.getByRole('listitem').nth(1).getByRole('button').click()
  await page.getByRole('textbox', { name: 'Вага, кг' }).fill('27,5')
  await page.getByRole('button', { name: 'Зберегти' }).click()
  await expect(curl.getByRole('listitem').nth(1)).toContainText(/2 підхід27,5\s×\s8/)
  await page.getByRole('button', { name: 'Вправа', exact: true }).click()
  await page.getByLabel('Пошук вправи').fill('Присідання')
  await page.getByRole('button', { name: /^Присідання/ }).first().click()
  await expect(page.getByRole('button', { name: 'Додати підхід' })).toBeDisabled()
  await page.getByRole('textbox', { name: 'Вага, кг' }).fill('60')
  await page.getByRole('button', { name: 'Додати підхід' }).click()
  await expect(page.getByRole('region', { name: /^Присідання/ }).getByRole('listitem')).toHaveCount(1)
  await shot('edit')
  page.on('dialog', (d) => void d.accept())
  await page.getByRole('button', { name: 'Прибрати: Жим лежачи' }).click()
  await expect(bench).toHaveCount(0)
  await page.getByRole('button', { name: 'Готово' }).click()
  await expect(curl.getByRole('listitem')).toHaveText([/^1 підхід × 8 повторень25/, /^1 підхід × 8 повторень27,5/, /^1 підхід × 8 повторень25/])
  // Дописане лишилось у тому дні, і нічого не «триває»
  await page.reload()
  await expect(page.getByText('Груди · Спина · 120 хв')).toBeVisible()
  await page.getByRole('link', { name: 'Сьогодні' }).click()
  await expect(page.getByRole('button', { name: 'Почати тренування' })).toBeVisible()
})
