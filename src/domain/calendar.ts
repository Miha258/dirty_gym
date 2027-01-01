import { dateKey } from './stats.ts'

/** day: 1 — понеділок … 7 — неділя; at: «18:30» за місцевим часом */
export interface PlanDay { day: number; at: string; title: string | null }
export interface Plan { tz: string; lead: number; days: PlanDay[] }

export const weekday = (d: Date) => ((d.getDay() + 6) % 7) + 1
/** Повні тижні з понеділка, разом із сусідніми днями інших місяців */
export function monthGrid(year: number, month: number): Date[] {
  const lead = weekday(new Date(year, month, 1)) - 1
  const weeks = Math.ceil((lead + new Date(year, month + 1, 0).getDate()) / 7)
  return Array.from({ length: weeks * 7 }, (_, i) => new Date(year, month, i + 1 - lead))
}
export const PRESETS = { month: 'Місяць', quarter: 'Квартал', half: 'Пів року', year: 'Рік', all: 'Весь час' } as const
export type Preset = keyof typeof PRESETS
const MONTHS: Record<Preset, number> = { month: 1, quarter: 3, half: 6, year: 12, all: Infinity }
/** Перший день проміжку, що закінчується сьогодні; null — без межі. Місяць від 1 січня — це з 2 грудня. */
export function presetStart(p: Preset, now = new Date()): string | null {
  if (p === 'all') return null
  const last = new Date(now.getFullYear(), now.getMonth() - MONTHS[p] + 1, 0).getDate()
  return dateKey(new Date(now.getFullYear(), now.getMonth() - MONTHS[p], Math.min(now.getDate(), last) + 1))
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
