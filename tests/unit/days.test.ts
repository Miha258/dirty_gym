import { describe, expect, it } from 'vitest'
import { sessionsByDay, setRuns, trainingDays } from '../../src/domain/days.ts'
import type { Exercise, LoadType, Muscle, SetRow, WorkoutRow } from '../../src/domain/types.ts'

const base = { updated_at: '', deleted_at: null, dirty: 0 as const }
const ex = (id: string, muscle: Muscle, loadType: LoadType = 'external'): Exercise => ({ id, name: id, aliases: [], muscle, loadType, step: 2.5 })
const at = (d: number, h: number) => new Date(2026, 11, d, h).toISOString()
const workout = (id: string, d: number, h: number): WorkoutRow => ({ ...base, id, name: id, started_at: at(d, h), finished_at: at(d, h + 1) })
const set = (exercise_id: string, weight: number, reps: number, extra: Partial<SetRow> = {}): SetRow => ({ ...base, id: `${weight}-${reps}`, workout_id: 'w', workout_exercise_id: 'we', exercise_id, position: 0, weight, reps, is_warmup: false, bodyweight: null, created_at: '', ...extra })

describe('історія за днями', () => {
  it('однакові підходи поспіль згортаються, розминка й інша вага окремо', () => {
    const runs = setRuns([set('a', 20, 8, { is_warmup: true }), set('a', 20, 8), set('a', 20, 8), set('a', 25, 8), set('a', 20, 8)])
    expect(runs.map((r) => [r.set.weight, r.set.is_warmup, r.count])).toEqual([[20, true, 1], [20, false, 2], [25, false, 1], [20, false, 1]])
    expect(setRuns([])).toEqual([])
  })
  it('дві сесії однієї дати стають однією', () => {
    const s = (workoutId: string, date: string, reps: number) => ({ workoutId, date, sets: [set('a', 40, reps)] })
    expect(sessionsByDay([s('1', at(30, 18), 7), s('2', at(31, 18), 8), s('3', at(31, 20), 9)]).map((x) => [x.workoutId, x.sets.map((y) => y.reps)])).toEqual([['1', [7]], ['2', [8, 9]]])
  })
  it('записи з однієї дати — одне тренування, спільна вправа не повторюється', () => {
    const [press, row] = [ex('press', 'chest'), ex('row', 'back')]
    const days = trainingDays([
      { workout: workout('спина', 31, 20), exercises: [row, press], sets: [set('row', 60, 10), set('press', 90, 3)] },
      { workout: workout('груди', 31, 18), exercises: [press], sets: [set('press', 80, 8)] },
      { workout: workout('ноги', 25, 23), exercises: [], sets: [] },
    ])
    expect(days.map((d) => [d.key, d.workouts.map((w) => w.id)])).toEqual([['2026-12-31', ['груди', 'спина']], ['2026-12-25', ['ноги']]])
    expect(days[0]).toMatchObject({ sets: 3, tonnage: 640 + 600 + 270 })
    expect(days[0].exercises.map((e) => [e.exercise.id, e.best?.weight])).toEqual([['press', 90], ['row', 60]])
  })
  it('найкращий підхід і тоннаж без розминки; менша підтримка важча', () => {
    const [d] = trainingDays([{ workout: workout('1', 1, 18), exercises: [ex('press', 'chest'), ex('grav', 'back', 'assisted'), ex('empty', 'core')],
      sets: [set('press', 100, 5, { is_warmup: true }), set('press', 80, 8), set('press', 80, 10), set('press', 70, 12), set('grav', 20, 8, { bodyweight: 80 }), set('grav', 10, 6, { bodyweight: 80 })] }])
    expect(d.exercises.map((x) => x.best && [x.best.weight, x.best.reps])).toEqual([[80, 10], [10, 6], null])
    expect([d.sets, d.tonnage]).toEqual([5, 640 + 800 + 840 + 480 + 420])
  })
})
