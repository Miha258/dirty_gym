import type { LoadType, Session, SetRow } from './types.ts'
import { workingWeight } from './progression.ts'

type SetLike = Pick<SetRow, 'weight' | 'reps' | 'is_warmup' | 'bodyweight'>

/** Реальне навантаження підходу; null, якщо для вправи з власною вагою вага тіла невідома */
export function effectiveLoad(s: SetLike, loadType: LoadType): number | null {
  if (loadType === 'external') return s.weight
  if (s.bodyweight === null) return null
  return loadType === 'bodyweight' ? s.bodyweight + s.weight : Math.max(0, s.bodyweight - s.weight)
}

/** Понад 15 повторень формула Еплі вже ненадійна, тому оцінки не даємо. */
export const MAX_REPS_FOR_1RM = 15
export function oneRepMax(load: number, reps: number): number | null {
  if (load <= 0 || reps < 1 || reps > MAX_REPS_FOR_1RM) return null
  return reps === 1 ? load : load * (1 + reps / 30)
}

export interface SessionStats {
  workoutId: string
  date: string
  e1rm: number | null
  working: number | null
  tonnage: number
  maxReps: number
  topLoad: number | null
  sets: number
  bodyweight: number | null
}

export function sessionStats(s: Session, loadType: LoadType): SessionStats {
  const work = s.sets.filter((x) => !x.is_warmup)
  let e1rm: number | null = null
  let topLoad: number | null = null
  let tonnage = 0
  for (const x of work) {
    const load = effectiveLoad(x, loadType)
    if (load === null) continue
    tonnage += load * x.reps
    if (topLoad === null || load > topLoad) topLoad = load
    const e = oneRepMax(load, x.reps)
    if (e !== null && (e1rm === null || e > e1rm)) e1rm = e
  }
  return {
    workoutId: s.workoutId,
    date: s.date,
    e1rm,
    working: workingWeight(s, loadType),
    tonnage,
    maxReps: Math.max(0, ...work.map((x) => x.reps)),
    topLoad,
    sets: work.length,
    bodyweight: s.sets.findLast((x) => x.bodyweight !== null)?.bodyweight ?? null,
  }
}

export interface RecordEvent {
  workoutId: string
  date: string
  kind: 'weight' | 'e1rm' | 'reps'
  value: number
  previous: number
}

/** Рекорди в хронологічному порядку. Перше тренування — точка відліку, а не рекорд. */
export function records(stats: SessionStats[]): RecordEvent[] {
  const out: RecordEvent[] = []
  const best: Record<RecordEvent['kind'], number | null> = { weight: null, e1rm: null, reps: null }
  for (const s of stats) {
    if (!s.sets) continue
    const values = { weight: s.topLoad, e1rm: s.e1rm, reps: s.maxReps }
    for (const kind of ['weight', 'e1rm', 'reps'] as const) {
      const v = values[kind]
      if (v === null) continue
      const prev = best[kind]
      if (prev !== null && v > prev + 1e-6) out.push({ workoutId: s.workoutId, date: s.date, kind, value: v, previous: prev })
      if (prev === null || v > prev) best[kind] = v
    }
  }
  return out
}

export function dateKey(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
/** Понеділок того ж тижня, 00:00 за місцевим часом */
export function weekStart(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() - ((d.getDay() + 6) % 7))
}

/** Середнє за останні 7 календарних днів для кожної точки. points: за зростанням дати YYYY-MM-DD */
export function rollingAverage(points: { date: string; value: number }[]): { date: string; value: number; avg: number }[] {
  const day = (k: string) => Date.UTC(+k.slice(0, 4), +k.slice(5, 7) - 1, +k.slice(8, 10)) / 86_400_000
  return points.map((p, i) => {
    const win = points.slice(0, i + 1).filter((q) => day(p.date) - day(q.date) < 7)
    return { ...p, avg: win.reduce((a, q) => a + q.value, 0) / win.length }
  })
}
