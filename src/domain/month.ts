import { dateKey, sessionStats } from './stats.ts'
import type { LoadType, Session } from './types.ts'

export interface MonthProgress {
  workouts: number
  weight: { from: number; to: number } | null
  /** Розрахунковий 1ПМ: до цього місяця (або на його початку) → найкращий за місяць */
  lifts: { id: string; from: number; to: number }[]
}
const DAY = 86_400_000
const round = (n: number) => Math.round(n * 10) / 10

/** Останній день місяця й ще три дні після нього: час поділитися підсумком. Повертає YYYY-MM цього місяця або null. */
export function monthToShare(now: Date): string | null {
  const last = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1).getDate() === 1
  if (!last && now.getDate() > 3) return null
  return dateKey(new Date(now.getFullYear(), now.getMonth() - (last ? 0 : 1), 1)).slice(0, 7)
}

/**
 * Останні 30 днів. Лише вправи з вагою снаряда: у підтягуваннях 1ПМ містить вагу тіла, а нею людина ділиться окремо.
 * sessions і weights — за зростанням дати.
 */
export function monthProgress(sessions: Map<string, Session[]>, loadType: (id: string) => LoadType, weights: { id: string; weight: number }[], workoutDates: string[], now: Date): MonthProgress {
  const start = new Date(now.getTime() - 30 * DAY).toISOString()
  const old = new Date(now.getTime() - 120 * DAY).toISOString()
  const lifts = [...sessions].flatMap(([id, list]) => {
    if (loadType(id) !== 'external') return []
    const points = list.map((s) => sessionStats(s, 'external')).flatMap((s) => (s.e1rm === null || s.date < old ? [] : [{ date: s.date, v: s.e1rm }]))
    const inside = points.filter((p) => p.date >= start)
    const before = points.findLast((p) => p.date < start)
    if (!inside.length || (!before && inside.length < 2)) return []
    return [{ id, from: round((before ?? inside[0]).v), to: round(Math.max(...inside.map((p) => p.v))) }]
  }).sort((a, b) => b.to / b.from - a.to / a.from).slice(0, 5)

  const from = weights.findLast((w) => w.id <= start.slice(0, 10) && w.id >= new Date(now.getTime() - 60 * DAY).toISOString().slice(0, 10)) ?? weights.find((w) => w.id > start.slice(0, 10))
  const to = weights.at(-1)
  return {
    workouts: workoutDates.filter((d) => d >= start).length,
    weight: from && to && to.id > from.id && to.id > start.slice(0, 10) ? { from: round(from.weight), to: round(to.weight) } : null,
    lifts,
  }
}
