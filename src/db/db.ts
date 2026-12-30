import Dexie, { type EntityTable, type Table } from 'dexie'
import type { BodyWeightRow, CustomExerciseRow, DumbbellRow, ExerciseSettingsRow, MeasurementRow, SetRow, Synced, TemplateRow, WorkoutExerciseRow, WorkoutRow } from '../domain/types.ts'

/** Порядок важливий: батьківські рядки відправляються першими. */
export const SYNC_TABLES = ['exercises', 'exercise_settings', 'templates', 'workouts', 'workout_exercises', 'sets', 'body_weights', 'measurements'] as const
export type SyncTable = (typeof SYNC_TABLES)[number]

export class GymDB extends Dexie {
  exercises!: EntityTable<CustomExerciseRow, 'id'>
  exercise_settings!: EntityTable<ExerciseSettingsRow, 'id'>
  templates!: EntityTable<TemplateRow, 'id'>
  workouts!: EntityTable<WorkoutRow, 'id'>
  workout_exercises!: EntityTable<WorkoutExerciseRow, 'id'>
  sets!: EntityTable<SetRow, 'id'>
  body_weights!: EntityTable<BodyWeightRow, 'id'>
  measurements!: EntityTable<MeasurementRow, 'id'>
  /** Лише на пристрої: сервер не зберігає фото */
  dumbbells!: EntityTable<DumbbellRow, 'id'>
  meta!: EntityTable<{ key: string; value: string }, 'key'>

  constructor(name = 'gym-tracker') {
    super(name)
    this.version(1).stores({
      exercises: 'id, dirty',
      exercise_settings: 'id, dirty',
      templates: 'id, dirty',
      workouts: 'id, dirty, started_at',
      workout_exercises: 'id, dirty, workout_id, exercise_id',
      sets: 'id, dirty, workout_id, workout_exercise_id, exercise_id',
      body_weights: 'id, dirty',
      measurements: 'id, dirty',
      meta: 'key',
    })
    this.version(2).stores({ dumbbells: 'id' })
  }
  rows(name: SyncTable): Table<Synced, string> {
    return this.table(name)
  }
}

export const db = new GymDB()
