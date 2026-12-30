import { bad } from '../common/validate.js'

type Kind = 'text' | 'float' | 'int' | 'bool' | 'time' | 'ids'
type Column = Kind | `${Kind}?`

/**
 * Єдиний список того, що можна синхронізувати. Імена таблиць і колонок потрапляють у SQL лише звідси.
 * Межі навмисно ширші за межі в додатку: один відхилений рядок зупинив би синхронізацію пристрою.
 */
export const TABLES = {
  exercises: { name: 'text', muscle: 'text', load_type: 'text', step: 'float' },
  exercise_settings: { target_sets: 'int', rep_min: 'int', rep_max: 'int', step: 'float', note: 'text' },
  templates: { name: 'text', exercise_ids: 'ids' },
  workouts: { name: 'text', started_at: 'time', finished_at: 'time?' },
  workout_exercises: { workout_id: 'text', exercise_id: 'text', position: 'int' },
  sets: { workout_id: 'text', workout_exercise_id: 'text', exercise_id: 'text', position: 'int', weight: 'float', reps: 'int', is_warmup: 'bool', bodyweight: 'float?', created_at: 'time' },
  body_weights: { weight: 'float' },
  measurements: { chest: 'float?', waist: 'float?', hips: 'float?', biceps: 'float?', thigh: 'float?', calf: 'float?' },
} as const satisfies Record<string, Record<string, Column>>
export type TableName = keyof typeof TABLES
export const TABLE_NAMES = Object.keys(TABLES) as TableName[]

const SQL: Record<Kind, string> = { text: 'text', float: 'double precision', int: 'integer', bool: 'boolean', time: 'timestamptz', ids: 'jsonb' }
const COMMON = { id: 'text', updated_at: 'time', deleted_at: 'time?' } as const

export function tableName(v: unknown): TableName {
  return typeof v === 'string' && Object.hasOwn(TABLES, v) ? (v as TableName) : bad('Невідома таблиця')
}
export function columns(table: TableName): [name: string, sql: string, spec: Column][] {
  return Object.entries({ ...COMMON, ...TABLES[table] } as Record<string, Column>).map(([n, c]) => [n, SQL[c.replace('?', '') as Kind], c])
}

const MIN_TIME = Date.UTC(2000, 0)
const MAX_TIME = Date.UTC(2100, 0)
function valid(v: unknown, kind: Kind): boolean {
  switch (kind) {
    case 'text': return typeof v === 'string' && v.length <= 2000 && !v.includes('\0')
    case 'float': return typeof v === 'number' && Math.abs(v) <= 1e6
    case 'int': return Number.isInteger(v) && Math.abs(v as number) <= 1e6
    case 'bool': return typeof v === 'boolean'
    case 'time': {
      if (typeof v !== 'string' || !/^\d{4}-\d\d-\d\dT[\d:.]+(Z|[+-]\d\d:\d\d)$/.test(v)) return false
      const t = Date.parse(v)
      return t >= MIN_TIME && t < MAX_TIME
    }
    case 'ids': return Array.isArray(v) && v.length <= 200 && v.every((x) => typeof x === 'string' && x.length <= 100 && !x.includes('\0'))
  }
}

export const MAX_ROWS = 500
/** Лишає тільки відомі колонки: user_id, version та все зайве від клієнта відкидається. */
export function cleanRows(table: TableName, input: unknown): Record<string, unknown>[] {
  if (!Array.isArray(input) || input.length > MAX_ROWS) return bad(`Очікується масив до ${MAX_ROWS} рядків`)
  const cols = columns(table)
  const seen = new Set<string>()
  return input.map((raw: Record<string, unknown> | null) => {
    const row: Record<string, unknown> = {}
    for (const [name, , spec] of cols) {
      const value = raw?.[name] ?? null
      const ok = value === null ? spec.endsWith('?') : valid(value, spec.replace('?', '') as Kind)
      if (!ok) bad(`${table}: некоректне поле ${name}`)
      row[name] = value
    }
    const id = row.id as string
    if (!id || id.length > 100) bad(`${table}: некоректний id`)
    if (table === 'exercises' && !['external', 'bodyweight', 'assisted'].includes(row.load_type as string)) bad('exercises: некоректне поле load_type')
    if (seen.has(id)) bad(`${table}: id повторюється в одному запиті`)
    seen.add(id)
    return row
  })
}
