import { CATALOG } from '../domain/catalog.ts'
import { isScore } from '../domain/dumbbells.ts'
import { dateKey } from '../domain/stats.ts'
import type { BodyWeightRow, CustomExerciseRow, DumbbellRow, Exercise, ExerciseSettingsRow, LoadType, Measure, MeasurementRow, Muscle, Plan, Session, SetRow, Synced, TemplateRow, WorkoutExerciseRow, WorkoutRow } from '../domain/types.ts'
import { MEASURES } from '../domain/types.ts'
import { db, SYNC_TABLES, type SyncTable } from './db.ts'

type Fields<T> = Omit<T, keyof Synced>

const writeListeners = new Set<() => void>()
export function onWrite(fn: () => void) {
  writeListeners.add(fn)
  return () => void writeListeners.delete(fn)
}

/** Новий час завжди пізніший за попередній, навіть якщо годинник телефона відстає. */
function stamp(prev?: Synced): string {
  const floor = prev ? new Date(prev.updated_at).getTime() + 1 : 0
  return new Date(Math.max(Date.now(), floor)).toISOString()
}

interface Rows {
  exercises: CustomExerciseRow
  exercise_settings: ExerciseSettingsRow
  templates: TemplateRow
  workouts: WorkoutRow
  workout_exercises: WorkoutExerciseRow
  sets: SetRow
  body_weights: BodyWeightRow
  measurements: MeasurementRow
}

async function save<K extends SyncTable>(table: K, id: string, fields: Partial<Fields<Rows[K]>> & { deleted_at?: string | null }) {
  const t = db.rows(table)
  await db.transaction('rw', t, async () => {
    const prev = await t.get(id)
    await t.put({ ...prev, deleted_at: null, ...fields, id, updated_at: stamp(prev), dirty: 1 } as Synced)
  })
  writeListeners.forEach((fn) => fn())
}
const remove = <K extends SyncTable>(table: K, id: string) => save(table, id, { deleted_at: new Date().toISOString() } as Partial<Fields<Rows[K]>> & { deleted_at: string })
const live = <T extends Synced>(rows: T[]) => rows.filter((r) => !r.deleted_at)
const uid = () => crypto.randomUUID()

// ── Вправи ────────────────────────────────────────────────
/** Видалені власні вправи лишаються з позначкою hidden, щоб історія не втратила назви. */
export async function allExercises(): Promise<Exercise[]> {
  const custom = (await db.exercises.toArray()).map((r): Exercise => ({ id: r.id, name: r.name, muscle: r.muscle, loadType: r.load_type, step: r.step, aliases: [], custom: true, hidden: !!r.deleted_at }))
  return [...custom, ...CATALOG]
}
export async function addExercise(f: { name: string; muscle: Muscle; loadType: LoadType; step: number }) {
  const id = uid()
  await save('exercises', id, { name: f.name.trim(), muscle: f.muscle, load_type: f.loadType, step: f.step })
  return id
}
export const removeExercise = (id: string) => remove('exercises', id)
export const saveSettings = (exerciseId: string, plan: Plan, note: string) =>
  save('exercise_settings', exerciseId, { target_sets: plan.sets, rep_min: plan.repMin, rep_max: plan.repMax, step: plan.step, note: note.trim() })

// ── Шаблони ───────────────────────────────────────────────
export const templates = async () => live(await db.templates.toArray()).sort((a, b) => a.name.localeCompare(b.name, 'uk'))
export async function saveTemplate(t: Pick<TemplateRow, 'name' | 'exercise_ids'> & { id?: string }) {
  const id = t.id ?? uid()
  await save('templates', id, { name: t.name.trim() || 'Без назви', exercise_ids: t.exercise_ids })
  return id
}
export const removeTemplate = (id: string) => remove('templates', id)

// ── Тренування ────────────────────────────────────────────
export async function workouts(): Promise<WorkoutRow[]> {
  return live(await db.workouts.orderBy('started_at').reverse().toArray())
}
export const activeWorkout = async () => (await workouts()).find((w) => !w.finished_at) ?? null
/** Тренування рахується від першого підходу, навіть якщо ще триває. Порожні не показуємо ніде. */
export async function countedWorkouts(): Promise<WorkoutRow[]> {
  const all = await workouts()
  const started = new Set((await Promise.all(all.filter((w) => !w.finished_at).map(async (w) => ((await workoutSets(w.id)).length ? w.id : null)))))
  return all.filter((w) => w.finished_at || started.has(w.id))
}

export async function workoutExercises(workoutId: string): Promise<WorkoutExerciseRow[]> {
  return live(await db.workout_exercises.where('workout_id').equals(workoutId).toArray()).sort((a, b) => a.position - b.position)
}
export async function workoutSets(workoutId: string): Promise<SetRow[]> {
  return live(await db.sets.where('workout_id').equals(workoutId).toArray()).sort((a, b) => a.position - b.position)
}

export async function startWorkout(name: string, exerciseIds: string[]) {
  const id = uid()
  await save('workouts', id, { name, started_at: new Date().toISOString(), finished_at: null })
  for (const [position, exercise_id] of exerciseIds.entries()) await save('workout_exercises', uid(), { workout_id: id, exercise_id, position })
  return id
}
export async function addWorkoutExercise(workoutId: string, exerciseId: string) {
  const list = await workoutExercises(workoutId)
  const existing = list.find((x) => x.exercise_id === exerciseId)
  if (existing) return existing.id
  const id = uid()
  await save('workout_exercises', id, { workout_id: workoutId, exercise_id: exerciseId, position: (list.at(-1)?.position ?? -1) + 1 })
  return id
}
export async function removeWorkoutExercise(id: string) {
  for (const s of live(await db.sets.where('workout_exercise_id').equals(id).toArray())) await remove('sets', s.id)
  await remove('workout_exercises', id)
}
const IDLE = 3 * 3_600_000
/** Забуте на кілька годин тренування закінчуємо часом останнього підходу, а не «зараз». */
export async function finishWorkout(id: string) {
  const last = (await workoutSets(id)).map((s) => s.created_at).sort().at(-1)
  const stale = last && Date.now() - new Date(last).getTime() > IDLE
  await save('workouts', id, { finished_at: stale ? last : new Date().toISOString() })
}
export const workoutMinutes = (w: Pick<WorkoutRow, 'started_at' | 'finished_at'>) => w.finished_at ? Math.round((new Date(w.finished_at).getTime() - new Date(w.started_at).getTime()) / 60_000) : null
/** Порожнє тренування видаляємо і повертаємо null, інакше повертаємо, скільки хвилин воно тривало. */
export async function closeWorkout(id: string): Promise<number | null> {
  if (!(await workoutSets(id)).length) { await removeWorkout(id); return null }
  await finishWorkout(id)
  return workoutMinutes((await db.workouts.get(id))!)
}
/**
 * Кнопки «Завершити» немає: за три години без змін тренування закривається саме.
 * synced = щойно звірились із сервером. Без цього порожні не чіпаємо: підходи могли записати на іншому пристрої.
 */
export async function closeIdle(synced: boolean) {
  for (const w of (await workouts()).filter((x) => !x.finished_at)) {
    const sets = await workoutSets(w.id)
    const last = Math.max(...[w.updated_at, ...sets.map((s) => s.created_at)].map((t) => new Date(t).getTime()))
    if (Date.now() - last > IDLE && (sets.length || synced)) await closeWorkout(w.id)
  }
}
export const renameWorkout = (id: string, name: string) => save('workouts', id, { name: name.trim() })
export async function removeWorkout(id: string) {
  for (const s of await workoutSets(id)) await remove('sets', s.id)
  for (const e of await workoutExercises(id)) await remove('workout_exercises', e.id)
  await remove('workouts', id)
}

// ── Підходи ───────────────────────────────────────────────
export async function logSets(we: WorkoutExerciseRow, loadType: LoadType, input: { weight: number; reps: number; warmup?: boolean; count?: number; at?: string }): Promise<string[]> {
  const existing = live(await db.sets.where('workout_exercise_id').equals(we.id).toArray())
  const start = Math.max(-1, ...existing.map((s) => s.position)) + 1
  const bodyweight = loadType === 'external' ? null : await bodyWeightOn(input.at)
  const ids: string[] = []
  for (let i = 0; i < (input.count ?? 1); i++) {
    const id = uid()
    await save('sets', id, {
      workout_id: we.workout_id, workout_exercise_id: we.id, exercise_id: we.exercise_id, position: start + i,
      weight: input.weight, reps: input.reps, is_warmup: !!input.warmup, bodyweight, created_at: input.at ?? new Date().toISOString(),
    })
    ids.push(id)
  }
  return ids
}
/** Дописує підхід у вже закінчене тренування: датою того дня, а не сьогоднішньою, і не чіпаючи його тривалості. */
export async function logPastSet(day: WorkoutRow[], exerciseId: string, loadType: LoadType, input: { weight: number; reps: number; warmup?: boolean }) {
  let w = day.at(-1)!
  for (const x of day) if ((await workoutExercises(x.id)).some((e) => e.exercise_id === exerciseId)) w = x
  const we = (await db.workout_exercises.get(await addWorkoutExercise(w.id, exerciseId)))!
  const last = (await workoutSets(w.id)).map((s) => s.created_at).sort().at(-1)
  return logSets(we, loadType, { ...input, at: w.finished_at ? (last ?? w.started_at) : undefined })
}
export const updateSet = (id: string, f: Pick<SetRow, 'weight' | 'reps' | 'is_warmup'>) => save('sets', id, f)
export const removeSet = (id: string) => remove('sets', id)

/** Історія вправ за тренуваннями, від старих до нових */
export async function sessionsByExercise(opts: { exerciseId?: string; excludeWorkoutId?: string } = {}): Promise<Map<string, Session[]>> {
  const [ws, sets] = await Promise.all([workouts(), opts.exerciseId ? db.sets.where('exercise_id').equals(opts.exerciseId).toArray() : db.sets.toArray()])
  const byWorkout = new Map(ws.map((w) => [w.id, w]))
  const out = new Map<string, Map<string, Session>>()
  for (const s of live(sets).sort((a, b) => a.position - b.position)) {
    const w = byWorkout.get(s.workout_id)
    if (!w || w.id === opts.excludeWorkoutId) continue
    const m = out.get(s.exercise_id) ?? new Map<string, Session>()
    out.set(s.exercise_id, m)
    const session = m.get(w.id) ?? { workoutId: w.id, date: w.started_at, sets: [] }
    m.set(w.id, session)
    session.sets.push(s)
  }
  return new Map([...out].map(([id, m]) => [id, [...m.values()].sort((a, b) => a.date.localeCompare(b.date))]))
}

// ── Тіло ──────────────────────────────────────────────────
export const bodyWeights = async () => live(await db.body_weights.toArray()).sort((a, b) => a.id.localeCompare(b.id))
export const latestBodyWeight = async () => (await bodyWeights()).at(-1) ?? null
/** Вага тіла на той день; якщо тоді ще не зважувались, найближча пізніша */
async function bodyWeightOn(at?: string): Promise<number | null> {
  const all = await bodyWeights()
  const key = at && dateKey(new Date(at))
  return ((key ? (all.findLast((b) => b.id <= key) ?? all[0]) : all.at(-1))?.weight) ?? null
}
export const saveBodyWeight = (weight: number, day = dateKey(new Date())) => save('body_weights', day, { weight })
export const removeBodyWeight = (day: string) => remove('body_weights', day)
export const measurements = async () => live(await db.measurements.toArray()).sort((a, b) => a.id.localeCompare(b.id))
export async function saveMeasurements(values: Partial<Record<Measure, number | null>>, day = dateKey(new Date())) {
  const blank = Object.fromEntries(Object.keys(MEASURES).map((k) => [k, null]))
  const prev = await db.measurements.get(day)
  await save('measurements', day, { ...(prev && !prev.deleted_at ? {} : blank), ...values })
}
export const removeMeasurements = (day: string) => remove('measurements', day)

// ── Фото старих версій ────────────────────────────────────
/** Раніше особистий рейтинг лежав лише на пристрої. Нових записів немає, старі можна показати братві або видалити. */
export const dumbbells = () => db.dumbbells.toArray()
export const removeDumbbell = (id: string) => db.dumbbells.delete(id)

const isDumbbell = (r: DumbbellRow) =>
  typeof r?.id === 'string' && typeof r.name === 'string' && typeof r.photo === 'string' && r.photo.startsWith('data:image/jpeg;') &&
  Array.isArray(r.scores) && r.scores.length > 0 && r.scores.every(isScore) && !Number.isNaN(Date.parse(r.created_at)) && !Number.isNaN(Date.parse(r.updated_at))

// ── Резервна копія ────────────────────────────────────────
const APP = 'gym-tracker'
export async function exportData(): Promise<string> {
  const data: Record<string, unknown> = {}
  for (const t of SYNC_TABLES) data[t] = (await db.rows(t).toArray()).map(({ dirty: _, ...r }) => r)
  data.dumbbells = await db.dumbbells.toArray()
  return JSON.stringify({ app: APP, version: 1, exported_at: new Date().toISOString(), data })
}
/** Зливає копію з поточними даними: перемагає новіша зміна. Повертає кількість оновлених рядків. */
export async function importData(json: string): Promise<number> {
  let parsed: { app?: unknown; version?: unknown; data?: Record<string, unknown> }
  try {
    parsed = JSON.parse(json)
  } catch {
    throw new Error('Це не файл JSON')
  }
  if (parsed?.app !== APP || parsed.version !== 1 || typeof parsed.data !== 'object' || !parsed.data) throw new Error('Це не резервна копія щоденника')
  let changed = 0
  await db.transaction('rw', [...SYNC_TABLES.map((t) => db.rows(t)), db.dumbbells], async () => {
    for (const t of SYNC_TABLES) {
      const rows = parsed.data![t] ?? []
      if (!Array.isArray(rows)) throw new Error(`Пошкоджений розділ ${t}`)
      for (const r of rows as Synced[]) {
        if (typeof r?.id !== 'string' || Number.isNaN(Date.parse(r.updated_at))) throw new Error(`Пошкоджений запис у розділі ${t}`)
        const cur = await db.rows(t).get(r.id)
        if (cur && cur.updated_at >= r.updated_at) continue
        await db.rows(t).put({ ...r, dirty: 1 })
        changed++
      }
    }
    const photos = parsed.data!.dumbbells ?? []
    if (!Array.isArray(photos) || !photos.every(isDumbbell)) throw new Error('Пошкоджений розділ dumbbells')
    for (const r of photos as DumbbellRow[]) {
      const cur = await db.dumbbells.get(r.id)
      if (cur && cur.updated_at >= r.updated_at) continue
      await db.dumbbells.put(r)
      changed++
    }
  })
  writeListeners.forEach((fn) => fn())
  return changed
}
export async function wipeLocal() {
  await db.transaction('rw', [...SYNC_TABLES.map((t) => db.rows(t)), db.dumbbells, db.meta], async () => {
    for (const t of SYNC_TABLES) await db.rows(t).clear()
    await db.dumbbells.clear()
    await db.meta.clear()
  })
}
