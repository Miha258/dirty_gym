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
  it('порівнює з останнім тренуванням до місяця, найбільший приріст першим', () => {
    expect(run({ bench: [s(50, 90), s(35, 100), s(20, 105), s(5, 102)], squat: [s(40, 100), s(3, 120)] }).lifts).toEqual([{ id: 'squat', from: 100, to: 120 }, { id: 'bench', from: 100, to: 105 }])
  })
  it('без старої історії бере початок місяця; одного тренування замало', () => {
    expect(run({ bench: [s(28, 80), s(1, 85)], row: [s(2, 60)] }).lifts).toEqual([{ id: 'bench', from: 80, to: 85 }])
  })
  it('пропускає давню історію, власну вагу й вправи без тренувань цього місяця', () => {
    expect(run({ bench: [s(200, 150), s(20, 80), s(1, 82)], 'pull-up': [s(20, 0), s(1, 10)], press: [s(60, 50), s(40, 55)] }).lifts).toEqual([{ id: 'bench', from: 80, to: 82 }])
  })
  it('вага тіла: від стану на початок місяця до останньої', () => {
    expect(run({}, [w(100, 70), w(33, 80), w(20, 81), w(1, 82.54)]).weight).toEqual({ from: 80, to: 82.5 })
    expect(run({}, [w(100, 70), w(20, 81), w(1, 79)]).weight).toEqual({ from: 81, to: 79 })
    expect(run({}, [w(40, 80)]).weight).toBeNull()
    expect(run({}, [w(5, 80)]).weight).toBeNull()
  })
  it('рахує тренування за 30 днів', () => expect(run({}, [], [ago(1), ago(29), ago(31)]).workouts).toBe(2))
})
