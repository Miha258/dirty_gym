import { effectiveLoad } from './stats.ts'
import { type Exercise, MUSCLES, type Muscle, type SetRow, type WorkoutRow } from './types.ts'

/** Так називається тренування, почате не за шаблоном */
export const UNNAMED = 'Тренування'
/** Тренування без власної назви називаємо за групами м'язів, інакше всі вони злилися б в одну купу */
export function workoutTitle(name: string, muscles: Muscle[]): string {
  if (name.trim() !== UNNAMED || !muscles.length) return name.trim() || UNNAMED
  const used = (Object.keys(MUSCLES) as Muscle[]).filter((m) => muscles.includes(m))
  if (used.length > 4) return 'Усе тіло'
  return used.map((m, i) => (i ? MUSCLES[m].toLowerCase() : MUSCLES[m])).join(', ')
}
export const groupKey = (title: string) => title.normalize('NFC').replace(/\s+/g, ' ').toLowerCase()

export interface Entry { workout: WorkoutRow; title: string; exercises: { exercise: Exercise; best: SetRow | null }[]; sets: number; tonnage: number }
export interface Group { key: string; title: string; entries: Entry[] }

/** Найважчий робочий підхід, за рівної ваги — де більше повторень. З підтримкою важче там, де її менше. */
function best(sets: SetRow[], e: Exercise): SetRow | null {
  const heavy = (s: SetRow) => (e.loadType === 'assisted' ? -s.weight : s.weight)
  return sets.reduce<SetRow | null>((a, s) => (!a || heavy(s) > heavy(a) || (heavy(s) === heavy(a) && s.reps > a.reps) ? s : a), null)
}

export function entry(workout: WorkoutRow, exercises: Exercise[], sets: SetRow[]): Entry {
  const work = sets.filter((s) => !s.is_warmup)
  const by = new Map(exercises.map((e) => [e.id, e]))
  return {
    workout, title: workoutTitle(workout.name, exercises.map((e) => e.muscle)), sets: work.length,
    exercises: exercises.map((e) => ({ exercise: e, best: best(work.filter((s) => s.exercise_id === e.id), e) })),
    tonnage: work.reduce((a, s) => a + (effectiveLoad(s, by.get(s.exercise_id)?.loadType ?? 'external') ?? 0) * s.reps, 0),
  }
}

/** Вхід від нових до старих; групи й тренування в них лишаються в тому самому порядку, назва — з останнього */
export function groupWorkouts(entries: Entry[]): Group[] {
  const groups = new Map<string, Group>()
  for (const e of entries) {
    const key = groupKey(e.title)
    const g = groups.get(key)
    if (g) g.entries.push(e)
    else groups.set(key, { key, title: e.title, entries: [e] })
  }
  return [...groups.values()]
}
