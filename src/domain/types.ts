export type LoadType = 'external' | 'bodyweight' | 'assisted'

export const MUSCLES = {
  chest: 'Груди',
  back: 'Спина',
  shoulders: 'Плечі',
  biceps: 'Біцепс',
  triceps: 'Трицепс',
  quads: 'Квадрицепс',
  hamstrings: 'Біцепс стегна',
  glutes: 'Сідниці',
  calves: 'Литки',
  core: 'Прес',
} as const
export type Muscle = keyof typeof MUSCLES

export interface Exercise {
  id: string
  name: string
  aliases: string[]
  muscle: Muscle
  loadType: LoadType
  step: number
  custom?: boolean
  hidden?: boolean
}

/** Службові поля кожного рядка, що синхронізується. */
export interface Synced {
  id: string
  updated_at: string
  deleted_at: string | null
  /** 1 = є зміни, яких ще немає на сервері (число, бо IndexedDB не індексує boolean) */
  dirty: 0 | 1
}

export interface CustomExerciseRow extends Synced {
  name: string
  muscle: Muscle
  load_type: LoadType
  step: number
}
/** id = id вправи, тому два пристрої не створять дублікат */
export interface ExerciseSettingsRow extends Synced {
  target_sets: number
  rep_min: number
  rep_max: number
  step: number
  note: string
}
export interface TemplateRow extends Synced {
  name: string
  exercise_ids: string[]
}
export interface WorkoutRow extends Synced {
  name: string
  started_at: string
  finished_at: string | null
}
export interface WorkoutExerciseRow extends Synced {
  workout_id: string
  exercise_id: string
  position: number
}
export interface SetRow extends Synced {
  workout_id: string
  workout_exercise_id: string
  exercise_id: string
  position: number
  /** external: вага снаряда; bodyweight: додаткова вага; assisted: підтримка */
  weight: number
  reps: number
  is_warmup: boolean
  /** Вага тіла на момент підходу; null, якщо невідома або не потрібна */
  bodyweight: number | null
  created_at: string
}
/** id = дата YYYY-MM-DD: один запис на день */
export interface BodyWeightRow extends Synced {
  weight: number
}
export const MEASURES = {
  chest: 'Груди',
  waist: 'Талія',
  hips: 'Стегна (обхват таза)',
  biceps: 'Біцепс',
  thigh: 'Стегно',
  calf: 'Литка',
} as const
export type Measure = keyof typeof MEASURES
/** id = дата YYYY-MM-DD */
export type MeasurementRow = Synced & Record<Measure, number | null>

export interface Plan {
  sets: number
  repMin: number
  repMax: number
  step: number
}

/** Одна вправа в межах одного тренування */
export interface Session {
  workoutId: string
  date: string
  sets: Pick<SetRow, 'weight' | 'reps' | 'is_warmup' | 'bodyweight'>[]
}

/** Гантеля з рейтингу. Не синхронізується, тому без dirty та deleted_at. */
export interface DumbbellRow {
  id: string
  name: string
  /** Зменшений знімок, data:image/jpeg */
  photo: string
  /** Усі поставлені оцінки, 0–10 */
  scores: number[]
  created_at: string
  updated_at: string
}
