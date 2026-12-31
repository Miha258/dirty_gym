import { describe, expect, it } from 'vitest'
import { monthProgress, monthToShare } from '../../src/domain/month.ts'
import type { Session } from '../../src/domain/types.ts'

const now = new Date('2026-12-31T12:00:00Z')
const ago = (n: number) => new Date(now.getTime() - n * 86_400_000).toISOString()
const s = (n: number, weight: number, reps = 1): Session => ({ workoutId: `w${n}`, date: ago(n), sets: [{ weight, reps, is_warmup: false, bodyweight: null }] })
const w = (n: number, weight: number) => ({ id: ago(n).slice(0, 10), weight })
const run = (sessions: Record<string, Session[]>, weights: { id: string; weight: number }[] = [], dates: string[] = []) =>
  monthProgress(new Map(Object.entries(sessions)), (id) => (id === 'pull-up' ? 'bodyweight' : 'external'), weights, dates, now)

it('підсумок пропонуємо в останній день місяця й перші три дні наступного', () => {
  const at = (y: number, m: number, d: number) => monthToShare(new Date(y, m - 1, d, 12))
  expect([at(2026, 12, 30), at(2026, 12, 31), at(2027, 1, 1), at(2027, 1, 3), at(2027, 1, 4)]).toEqual([null, '2026-12', '2026-12', '2026-12', null])
  expect([at(2027, 2, 27), at(2027, 2, 28), at(2028, 2, 28), at(2028, 2, 29), at(2027, 3, 1)]).toEqual([null, '2027-02', null, '2028-02', '2027-02'])
})

describe('прогрес за місяць', () => {
  it('порівнює з останнім тренуванням до місяця, найсильніша вправа першою', () => {
    expect(run({ bench: [s(50, 90), s(35, 100), s(20, 105), s(5, 102)], squat: [s(40, 100), s(3, 120)] }).lifts).toEqual([{ id: 'squat', weight: 120, reps: 1, from: 100, to: 120 }, { id: 'bench', weight: 105, reps: 1, from: 100, to: 105 }])
  })
  it('без старої історії бере початок місяця; одне тренування показує без приросту', () => {
    expect(run({ bench: [s(28, 80), s(1, 85)], row: [s(2, 60)] }).lifts).toEqual([{ id: 'bench', weight: 85, reps: 1, from: 80, to: 85 }, { id: 'row', weight: 60, reps: 1, from: 60, to: 60 }])
  })
  it('пропускає давню історію, власну вагу й вправи без тренувань цього місяця', () => {
    expect(run({ bench: [s(200, 150), s(20, 80), s(1, 82)], 'pull-up': [s(20, 0), s(1, 10)], press: [s(60, 50), s(40, 55)] }).lifts).toEqual([{ id: 'bench', weight: 82, reps: 1, from: 80, to: 82 }])
  })
  it('вага тіла: від стану на початок місяця до останньої', () => {
    expect(run({}, [w(100, 70), w(33, 80), w(20, 81), w(1, 82.54)]).weight).toEqual({ from: 80, to: 82.5 })
    expect(run({}, [w(100, 70), w(20, 81), w(1, 79)]).weight).toEqual({ from: 81, to: 79 })
    expect(run({}, [w(40, 80)]).weight).toBeNull()
    expect(run({}, [w(5, 80)]).weight).toBeNull()
  })
  it('рахує тренування, підходи й тоннаж за 30 днів; власна вага в тоннаж не йде', () => {
    expect(run({}, [], [ago(1), ago(29), ago(31)]).workouts).toBe(2)
    expect(run({ bench: [s(40, 100, 10), s(20, 80, 10), s(1, 50, 4)], 'pull-up': [{ ...s(2, 10, 8), sets: [{ weight: 10, reps: 8, is_warmup: false, bodyweight: 80 }] }] })).toMatchObject({ sets: 3, tonnage: 1000 })
  })
  it('найкращий підхід за розрахунковим максимумом, не більше шести вправ', () => {
    const day = { ...s(3, 0), sets: [[60, 10], [70, 3], [90, 20]].map(([weight, reps]) => ({ weight, reps, is_warmup: false, bodyweight: null })) }
    expect(run({ bench: [day] }).lifts).toEqual([{ id: 'bench', weight: 60, reps: 10, from: 80, to: 80 }])
    expect(run(Object.fromEntries(Array.from({ length: 9 }, (_, i) => [`e${i}`, [s(1, 10 + i)]]))).lifts.map((l) => l.id)).toEqual(['e8', 'e7', 'e6', 'e5', 'e4', 'e3'])
  })
})
