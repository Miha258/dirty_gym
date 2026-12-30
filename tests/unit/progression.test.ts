import { describe, expect, it } from 'vitest'
import { recommend } from '../../src/domain/progression.ts'
import { effectiveLoad, oneRepMax, records, rollingAverage, sessionStats, weekStart, dateKey } from '../../src/domain/stats.ts'
import type { Session } from '../../src/domain/types.ts'

const now = new Date('2026-12-29T12:00:00Z')
const plan = { sets: 3, repMin: 8, repMax: 12, step: 2.5 }
const session = (daysAgo: number, sets: [number, number, boolean?][], bodyweight: number | null = null): Session => ({
  workoutId: `w${daysAgo}`, date: new Date(now.getTime() - daysAgo * 86_400_000).toISOString(),
  sets: sets.map(([weight, reps, w]) => ({ weight, reps, is_warmup: !!w, bodyweight })),
})
const x3 = (w: number, r: number): [number, number][] => [[w, r], [w, r], [w, r]]

describe('зовнішня вага', () => {
  const rec = (...s: Session[]) => recommend(s, plan, 'external', now)
  it('без історії', () => expect(rec()).toMatchObject({ kind: 'start', weight: null, targets: [8, 8, 8] }))
  it('лише розминка не рахується історією', () => expect(rec(session(3, [[40, 10, true]])).kind).toBe('start'))
  it('усі на межі: + крок', () => expect(rec(session(3, x3(80, 12)))).toMatchObject({ kind: 'increase', weight: 82.5, targets: [8, 8, 8] }))
  it('розминка не заважає підвищенню', () => expect(rec(session(3, [[40, 10, true], ...x3(80, 12)])).weight).toBe(82.5))
  it('один підхід нижче межі: та сама вага, +1', () => expect(rec(session(3, [[80, 12], [80, 11], [80, 9]]))).toMatchObject({ kind: 'repeat', weight: 80, targets: [12, 12, 9] }))
  it('мало підходів: не підвищує', () => expect(rec(session(3, [[80, 12], [80, 12]]))).toMatchObject({ kind: 'repeat', weight: 80, targets: [12, 12, 12] }))
  it('21 день ще не перерва, 22 вже так', () => {
    expect(rec(session(21, x3(80, 12))).kind).toBe('increase')
    expect(rec(session(22, x3(80, 12)))).toMatchObject({ kind: 'return', weight: 72.5 })
  })
  it('застій три тренування: −10%', () => expect(rec(session(9, x3(100, 9)), session(6, x3(100, 9)), session(3, x3(100, 8)))).toMatchObject({ kind: 'deload', weight: 90, targets: [8, 8, 8] }))
  it('два тренування ще не застій', () => expect(rec(session(6, x3(100, 9)), session(3, x3(100, 9))).kind).toBe('repeat'))
  it('приріст повторень скидає застій', () => expect(rec(session(9, x3(100, 8)), session(6, x3(100, 8)), session(3, x3(100, 9))).kind).toBe('repeat'))
  it('після розвантаження застою немає', () => expect(rec(session(12, x3(100, 9)), session(9, x3(100, 9)), session(6, x3(100, 9)), session(3, x3(90, 9))).kind).toBe('repeat'))
  it('зберігає сітку ваг снаряда', () => expect(recommend([session(30, x3(47, 10))], { ...plan, step: 7 }, 'external', now).weight).toBe(40))
  it('найлегшу вагу не опускає до нуля', () => expect(recommend([session(30, x3(2, 10))], { ...plan, step: 2 }, 'external', now)).toMatchObject({ weight: 2, targets: [8, 8, 8] }))
  it('за різних ваг робоча та, де більше підходів', () => expect(rec(session(3, [[90, 5], [80, 12], [80, 12], [80, 12]])).weight).toBe(82.5))
})

describe('власна вага', () => {
  it('спершу повторення', () => expect(recommend([session(3, x3(0, 10), 80)], plan, 'bodyweight', now)).toMatchObject({ kind: 'repeat', weight: 0, targets: [11, 10, 10] }))
  it('потім додаткова вага', () => expect(recommend([session(3, x3(0, 12), 80)], plan, 'bodyweight', now)).toMatchObject({ kind: 'increase', weight: 2.5 }))
  it('перерва без обтяження: менше повторень', () => expect(recommend([session(40, x3(0, 10), 80)], plan, 'bodyweight', now)).toMatchObject({ kind: 'return', weight: 0, targets: [8, 8, 8] }))
  it('гравітрон: підтримка меншає', () => expect(recommend([session(3, x3(20, 12), 80)], { ...plan, step: 5 }, 'assisted', now)).toMatchObject({ kind: 'increase', weight: 15 }))
  it('гравітрон після перерви: підтримка більшає', () => expect(recommend([session(40, x3(20, 12), 80)], { ...plan, step: 5 }, 'assisted', now).weight).toBe(25))
  it('гравітрон без підтримки', () => expect(recommend([session(3, x3(0, 12), 80)], { ...plan, step: 5 }, 'assisted', now)).toMatchObject({ kind: 'repeat', weight: 0 }))
})

describe('статистика', () => {
  it('Еплі', () => {
    expect(oneRepMax(100, 1)).toBe(100)
    expect(oneRepMax(100, 10)).toBeCloseTo(133.33, 1)
    expect(oneRepMax(100, 16)).toBeNull()
    expect(oneRepMax(0, 5)).toBeNull()
  })
  it('реальне навантаження', () => {
    const s = { weight: 10, reps: 5, is_warmup: false, bodyweight: 80 }
    expect(effectiveLoad(s, 'external')).toBe(10)
    expect(effectiveLoad(s, 'bodyweight')).toBe(90)
    expect(effectiveLoad(s, 'assisted')).toBe(70)
    expect(effectiveLoad({ ...s, bodyweight: null }, 'bodyweight')).toBeNull()
  })
  it('розминка не входить у показники', () => expect(sessionStats(session(1, [[200, 1, true], [80, 10]]), 'external')).toMatchObject({ tonnage: 800, topLoad: 80, sets: 1 }))
  it('рекорди: перше тренування лише точка відліку, повтор не рекорд', () => {
    const r = records([session(9, [[80, 10]]), session(6, [[80, 10]]), session(3, [[85, 8]])].map((s) => sessionStats(s, 'external')))
    expect(r.map((x) => [x.kind, x.value])).toEqual([['weight', 85], ['e1rm', 85 * (1 + 8 / 30)]].slice(0, r.length))
    expect(r.some((x) => x.kind === 'weight' && x.previous === 80)).toBe(true)
  })
  it('тиждень починається з понеділка', () => {
    expect(dateKey(weekStart(new Date(2026, 11, 27)))).toBe('2026-12-21')
    expect(dateKey(weekStart(new Date(2026, 11, 28)))).toBe('2026-12-28')
  })
  it('середнє за 7 календарних днів', () => {
    const r = rollingAverage([{ date: '2026-12-01', value: 80 }, { date: '2026-12-07', value: 82 }, { date: '2026-12-08', value: 84 }])
    expect(r.map((p) => p.avg)).toEqual([80, 81, 83])
  })
})
