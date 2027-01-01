import { describe, expect, it } from 'vitest'
import { entry, groupWorkouts, workoutTitle } from '../../src/domain/groups.ts'
import type { Exercise, LoadType, Muscle, SetRow, WorkoutRow } from '../../src/domain/types.ts'

const base = { updated_at: '', deleted_at: null, dirty: 0 as const }
const ex = (id: string, muscle: Muscle, loadType: LoadType = 'external'): Exercise => ({ id, name: id, aliases: [], muscle, loadType, step: 2.5 })
const workout = (id: string, name: string): WorkoutRow => ({ ...base, id, name, started_at: id, finished_at: id })
const set = (exercise_id: string, weight: number, reps: number, extra: Partial<SetRow> = {}): SetRow => ({ ...base, id: `${weight}-${reps}`, workout_id: 'w', workout_exercise_id: 'we', exercise_id, position: 0, weight, reps, is_warmup: false, bodyweight: null, created_at: '', ...extra })

describe('історія за тренуваннями', () => {
  it('групує за назвою: регістр і пробіли не важать, порядок від нових до старих', () => {
    const list = [['4', 'Спина'], ['3', 'Груди, плечі, руки'], ['2', ' спина '], ['1', 'Ноги']].map(([id, n]) => entry(workout(id, n), [], []))
    expect(groupWorkouts(list).map((g) => [g.title, g.entries.map((e) => e.workout.id)])).toEqual([['Спина', ['4', '2']], ['Груди, плечі, руки', ['3']], ['Ноги', ['1']]])
  })
  it('без власної назви — за м’язами, порядок вправ не важить', () => {
    expect(workoutTitle('Тренування', ['triceps', 'chest', 'chest'])).toBe('Груди, трицепс')
    expect(workoutTitle('Тренування', ['chest', 'triceps'])).toBe('Груди, трицепс')
    expect(workoutTitle('Тренування', ['chest', 'back', 'quads', 'core', 'biceps'])).toBe('Усе тіло')
    expect(workoutTitle('Тренування', [])).toBe('Тренування')
    expect(workoutTitle('Мій день', ['chest'])).toBe('Мій день')
  })
  it('найкращий підхід і тоннаж без розминки; менша підтримка важча', () => {
    const e = entry(workout('1', 'А'), [ex('press', 'chest'), ex('grav', 'back', 'assisted'), ex('empty', 'core')],
      [set('press', 100, 5, { is_warmup: true }), set('press', 80, 8), set('press', 80, 10), set('press', 70, 12), set('grav', 20, 8, { bodyweight: 80 }), set('grav', 10, 6, { bodyweight: 80 })])
    expect(e.exercises.map((x) => x.best && [x.best.weight, x.best.reps])).toEqual([[80, 10], [10, 6], null])
    expect([e.sets, e.tonnage]).toEqual([5, 640 + 800 + 840 + 480 + 420])
  })
})
