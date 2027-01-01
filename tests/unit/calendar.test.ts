import { describe, expect, it } from 'vitest'
import { monthGrid, nextPlanned, type Plan, presetStart } from '../../src/domain/calendar.ts'
import { dateKey } from '../../src/domain/stats.ts'

describe('календар', () => {
  it('сітка: повні тижні з понеділка, разом із сусідніми місяцями', () => {
    const jan = monthGrid(2027, 0).map(dateKey) // 1 січня 2027 — п'ятниця
    expect([jan[0], jan[3], jan[4], jan.at(-1), jan.length]).toEqual(['2026-12-28', '2026-12-31', '2027-01-01', '2027-01-31', 35])
    expect(monthGrid(2027, 1).map(dateKey)).toHaveLength(28)
    expect(monthGrid(2028, 1).map(dateKey)).toContain('2028-02-29')
  })
  it('проміжки закінчуються сьогодні, кінець довгого місяця не перестрибує', () => {
    const now = new Date(2027, 0, 1)
    expect((['month', 'quarter', 'half', 'year', 'all'] as const).map((p) => presetStart(p, now))).toEqual(['2026-12-02', '2026-10-02', '2026-07-02', '2026-01-02', null])
    expect(presetStart('month', new Date(2027, 2, 31))).toBe('2027-03-01')
  })
  it('наступне за планом: сьогодні лише до початку й лише якщо ще не тренувався', () => {
    const plan: Plan = { tz: 'Europe/Kyiv', lead: 60, days: [{ day: 1, at: '18:00', title: 'Спина' }, { day: 5, at: '07:30', title: null }] }
    const at = (now: Date, done: string[] = []) => { const n = nextPlanned(plan, new Set(done), now); return n && `${n.date.getMonth() + 1}-${n.date.getDate()} ${n.day.at}` }
    expect(at(new Date(2027, 0, 4, 12))).toBe('1-4 18:00')
    expect(at(new Date(2027, 0, 4, 12), ['2027-01-04'])).toBe('1-8 07:30')
    expect(at(new Date(2027, 0, 4, 19))).toBe('1-8 07:30')
    expect(at(new Date(2027, 0, 8, 8))).toBe('1-11 18:00')
    expect(nextPlanned({ ...plan, days: [] }, new Set())).toBeNull()
    expect(nextPlanned({ ...plan, days: [plan.days[0]] }, new Set(), new Date(2027, 0, 4, 19))?.date.getDate(), 'єдиний день — за тиждень').toBe(11)
  })
})
