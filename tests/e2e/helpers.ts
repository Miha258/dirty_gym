import type { Page } from '@playwright/test'

type Mode = 'ok' | 'hang' | 'blocked' | 'missing'
/** Підставний розпізнавач: window.say(...) «вимовляє» фразу, hang мовчить після старту, як у багу WebKit 321436 */
export async function mockSpeech(page: Page, mode: Mode = 'ok') {
  await page.addInitScript((m) => {
    const w = window as any
    delete w.webkitSpeechRecognition
    delete w.SpeechRecognition
    if (m === 'missing') { w.webkitSpeechRecognition = undefined; w.SpeechRecognition = undefined; return }
    w.webkitSpeechRecognition = class {
      start() { w.__rec = this; setTimeout(() => (m === 'blocked' ? (this as any).onerror?.({ error: 'service-not-allowed' }) : (this as any).onstart?.())) }
      abort() {} stop() {}
    }
    w.say = (...alts: string[]) => { const r: any = alts.map((transcript) => ({ transcript })); r.isFinal = true; w.__rec.onresult({ results: [r] }) }
  }, mode)
}
export async function say(page: Page, ...phrases: string[]) {
  await page.getByRole('button', { name: 'Записати голосом' }).click()
  await page.getByRole('button', { name: 'Зупинити запис голосом' }).waitFor()
  await page.evaluate((p) => (window as any).say(...p), phrases)
}
export async function startWith(page: Page, exercise: string) {
  await page.goto('/app')
  await page.getByRole('button', { name: 'Почати тренування' }).click()
  await page.getByRole('button', { name: 'Додати вправу' }).click()
  await page.getByLabel('Пошук вправи').fill(exercise)
  await page.getByRole('button', { name: new RegExp(`^${exercise}`) }).first().click()
  await page.getByRole('heading', { name: exercise, level: 2 }).waitFor()
}

export const daysAgo = (n: number, h = 18) => { const d = new Date(); d.setDate(d.getDate() - n); d.setHours(h, 0, 0, 0); return d.toISOString() }
type S = [number, number]
/** Історія у форматі резервної копії */
export function backup(list: { ago: number; name?: string; ex: Record<string, S[]> }[], weights: Record<number, number> = {}, measurements: object[] = []) {
  const base = (id: string, at: string) => ({ id, updated_at: at, deleted_at: null })
  const data: Record<string, object[]> = { workouts: [], workout_exercises: [], sets: [], body_weights: [], measurements }
  for (const w of list) {
    const at = daysAgo(w.ago)
    const wid = `w${w.ago}`
    data.workouts.push({ ...base(wid, at), name: w.name ?? 'Тренування', started_at: at, finished_at: daysAgo(w.ago, 19) })
    Object.entries(w.ex).forEach(([ex, sets], i) => {
      data.workout_exercises.push({ ...base(`${wid}-${ex}`, at), workout_id: wid, exercise_id: ex, position: i })
      sets.forEach(([weight, reps], j) => data.sets.push({ ...base(`${wid}-${ex}-${j}`, at), workout_id: wid, workout_exercise_id: `${wid}-${ex}`, exercise_id: ex, position: j, weight, reps, is_warmup: false, bodyweight: null, created_at: at }))
    })
  }
  for (const [ago, weight] of Object.entries(weights)) data.body_weights.push({ ...base(daysAgo(+ago, 12).slice(0, 10), daysAgo(+ago)), weight })
  return JSON.stringify({ app: 'gym-tracker', version: 1, data })
}
export async function restore(page: Page, json: string) {
  await page.goto('/app/more')
  await page.getByLabel('Файл резервної копії').setInputFiles({ name: 'b.json', mimeType: 'application/json', buffer: Buffer.from(json) })
  await page.getByText(/^Відновлено/).waitFor()
}
export const x3 = (w: number, r: number): S[] => [[w, r], [w, r], [w, r]]
