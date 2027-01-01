import { dateKey } from './stats.ts'

/** day: 1 — понеділок … 7 — неділя; at: «18:30» за місцевим часом */
export interface PlanDay { day: number; at: string; title: string | null }
export interface Plan { tz: string; lead: number; days: PlanDay[] }

export const weekday = (d: Date) => ((d.getDay() + 6) % 7) + 1
/** Дні місяця сіткою з понеділка; null — порожні клітинки перед першим числом */
export function monthGrid(year: number, month: number): (Date | null)[] {
  const first = new Date(year, month, 1)
  const days = new Date(year, month + 1, 0).getDate()
  return [...Array<null>(weekday(first) - 1).fill(null), ...Array.from({ length: days }, (_, i) => new Date(year, month, i + 1))]
}
/** Найближче тренування за планом. done — дні (YYYY-MM-DD), коли людина вже тренувалась: сьогодні вдруге не чекаємо. */
export function nextPlanned(plan: Plan, done: ReadonlySet<string>, now = new Date()): { date: Date; day: PlanDay } | null {
  for (let i = 0; i < 8; i++) {
    const date = new Date(now.getFullYear(), now.getMonth(), now.getDate() + i)
    const day = plan.days.find((d) => d.day === weekday(date))
    if (!day || done.has(dateKey(date))) continue
    const [h, m] = day.at.split(':').map(Number)
    const at = new Date(date.getFullYear(), date.getMonth(), date.getDate(), h, m)
    if (at > now) return { date: at, day }
  }
  return null
}
