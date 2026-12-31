import { dateKey, oneRepMax, sessionStats } from './stats.ts'
import type { LoadType, Session } from './types.ts'

export interface MonthProgress {
  workouts: number
  /** Лише вага снарядів: із тоннажу підтягувань видно було б вагу тіла */
  tonnage: number
  sets: number
  weight: { from: number; to: number } | null
  /** Найкращий підхід місяця (weight × reps) і розрахунковий 1ПМ: до цього місяця або на його початку → найкращий за місяць */
  lifts: { id: string; weight: number; reps: number; from: number; to: number }[]
}
const DAY = 86_400_000
const MAX_LIFTS = 6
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
  let [tonnage, sets] = [0, 0]
  for (const [id, list] of sessions) for (const x of list) if (x.date >= start) {
    const st = sessionStats(x, loadType(id))
    sets += st.sets
    if (loadType(id) === 'external') tonnage += st.tonnage
  }
  const lifts = [...sessions].flatMap(([id, list]) => {
    if (loadType(id) !== 'external') return []
    const points = list.flatMap((s) => s.sets.flatMap((x) => { const v = x.is_warmup || s.date < old ? null : oneRepMax(x.weight, x.reps); return v === null ? [] : [{ date: s.date, workout: s.workoutId, weight: x.weight, reps: x.reps, v }] }))
    const best = (l: typeof points) => l.reduce((a, b) => (b.v > a.v ? b : a))
    const inside = points.filter((p) => p.date >= start)
    if (!inside.length) return []
    const last = points.findLast((p) => p.date < start)
    const base = points.filter((p) => p.workout === (last ?? inside[0]).workout)
    const top = best(inside)
    return [{ id, weight: top.weight, reps: top.reps, from: round(best(base).v), to: round(top.v) }]
  }).sort((a, b) => b.to - a.to).slice(0, MAX_LIFTS)

  const from = weights.findLast((w) => w.id <= start.slice(0, 10) && w.id >= new Date(now.getTime() - 60 * DAY).toISOString().slice(0, 10)) ?? weights.find((w) => w.id > start.slice(0, 10))
  const to = weights.at(-1)
  return {
    workouts: workoutDates.filter((d) => d >= start).length,
    tonnage: Math.round(tonnage),
    sets,
    weight: from && to && to.id > from.id && to.id > start.slice(0, 10) ? { from: round(from.weight), to: round(to.weight) } : null,
    lifts,
  }
}
