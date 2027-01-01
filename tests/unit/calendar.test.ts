import { describe, expect, it } from 'vitest'
import { monthGrid, nextPlanned, type Plan } from '../../src/domain/calendar.ts'

describe('календар', () => {
  it('сітка з понеділка, зокрема лютий високосного року', () => {
    const jan = monthGrid(2027, 0) // 1 січня 2027 — п'ятниця
    expect([jan.findIndex((d) => d), jan.length]).toEqual([4, 35])
    expect(monthGrid(2028, 1).filter(Boolean)).toHaveLength(29)
    expect(monthGrid(2027, 1)[0]?.getDate(), 'лютий 2027 починається в понеділок').toBe(1)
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
