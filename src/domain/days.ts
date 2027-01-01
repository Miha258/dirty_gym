import { dateKey, effectiveLoad } from './stats.ts'
import type { Exercise, SetRow, WorkoutRow } from './types.ts'

/** Так називається тренування, почате не за шаблоном */
export const UNNAMED = 'Тренування'

export interface Raw { workout: WorkoutRow; exercises: Exercise[]; sets: SetRow[] }
/** Усе, що зроблено за день. Записи з однієї дати — це одне тренування, навіть якщо їх почато окремо. */
export interface TrainingDay { key: string; workouts: WorkoutRow[]; exercises: { exercise: Exercise; best: SetRow | null }[]; sets: number; tonnage: number }

/** Найважчий робочий підхід, за рівної ваги — де більше повторень. З підтримкою важче там, де її менше. */
function best(sets: SetRow[], e: Exercise): SetRow | null {
  const heavy = (s: SetRow) => (e.loadType === 'assisted' ? -s.weight : s.weight)
  return sets.reduce<SetRow | null>((a, s) => (!a || heavy(s) > heavy(a) || (heavy(s) === heavy(a) && s.reps > a.reps) ? s : a), null)
}

/** Дні від нових до старих; усередині дня — в тому порядку, в якому тренувались */
export function trainingDays(list: Raw[]): TrainingDay[] {
  const days = new Map<string, Raw[]>()
  for (const r of [...list].sort((a, b) => a.workout.started_at.localeCompare(b.workout.started_at))) {
    const key = dateKey(new Date(r.workout.started_at))
    days.set(key, [...(days.get(key) ?? []), r])
  }
  return [...days].reverse().map(([key, raws]) => {
    const exercises = new Map(raws.flatMap((r) => r.exercises).map((e) => [e.id, e]))
    const work = raws.flatMap((r) => r.sets).filter((s) => !s.is_warmup)
    return {
      key, workouts: raws.map((r) => r.workout), sets: work.length,
      exercises: [...exercises.values()].map((e) => ({ exercise: e, best: best(work.filter((s) => s.exercise_id === e.id), e) })),
      tonnage: work.reduce((a, s) => a + (effectiveLoad(s, exercises.get(s.exercise_id)?.loadType ?? 'external') ?? 0) * s.reps, 0),
    }
  })
}
