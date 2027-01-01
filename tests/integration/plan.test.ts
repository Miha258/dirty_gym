import { afterAll, describe, expect, it } from 'vitest'
import { API, asApi, Client, owner, quickUser } from './helpers.ts'

const P = '/api/plan'
const day = (d: number, at: string, title: string | null = null) => ({ day: d, at, title })

describe.skipIf(!API)('план тренувань', () => {
  afterAll(async () => { await owner.query(`delete from training_plans where user_id in (select id from users where email like 'user-%@example.com')`) })

  it('зберігається цілком, видно лише власнику, погані дані не проходять', async () => {
    const [a, x] = [await quickUser(), await quickUser()]
    expect((await a.call('GET', P)).plan).toBeNull()
    await a.call('PUT', P, { tz: 'Europe/Kyiv', lead: 60, days: [day(5, '07:30'), day(1, '18:00', ' Спина ')] })
    const plan = { tz: 'Europe/Kyiv', lead: 60, days: [day(1, '18:00', 'Спина'), day(5, '07:30')] }
    expect((await a.call('GET', P)).plan).toEqual(plan)
    expect((await x.call('GET', P)).plan).toBeNull()
    expect((await a.call('GET', '/api/account/export')).account.plan).toEqual(plan)
    const good = { tz: 'Europe/Kyiv', lead: 0, days: [day(1, '18:00')] }
    for (const bad of [{ tz: 'Mars/Base' }, { lead: 15 }, { days: [day(8, '18:00')] }, { days: [day(1, '24:00')] }, { days: [day(1, '')] }, { days: [day(1, '18:00'), day(1, '19:00')] }, { days: 'x' }, { days: [{ ...day(1, '18:00'), title: 'x'.repeat(61) }] }])
      expect((await a.raw('PUT', P, { ...good, ...bad })).status, JSON.stringify(bad).slice(0, 60)).toBe(400)
    expect((await a.call('GET', P)).plan, 'помилка нічого не змінила').toEqual(plan)
    expect([(await new Client().raw('GET', P)).status, (await new Client().raw('PUT', P, good)).status]).toEqual([401, 401])
    await a.call('PUT', P, { ...good, days: [] })
    expect((await a.call('GET', P)).plan.days).toEqual([])
  })

  it('нагадує раз, за місцевим часом, і мовчить, якщо людина сьогодні вже тренувалась', async () => {
    const [a, b, done] = [await quickUser(), await quickUser(), await quickUser()]
    await a.call('PUT', P, { tz: 'Europe/Kyiv', lead: 60, days: [day(1, '18:00', 'Спина')] })
    await b.call('PUT', P, { tz: 'America/New_York', lead: 0, days: [day(1, '18:00')] })
    await done.call('PUT', P, { tz: 'Europe/Kyiv', lead: 60, days: [day(1, '18:00')] })
    const ids = [a.id, b.id, done.id]
    // Переносимо план у далеке майбутнє, щоб справжній воркер його не чіпав
    const from = (t: string) => owner.query(`update training_days d set next_at = next_training_reminder(d.day, d.at, p.tz, p.lead, $2) from training_plans p where p.user_id = d.user_id and d.user_id = any($1)`, [ids, t])
    const next = async (id: string) => (await owner.query('select next_at from training_days where user_id = $1', [id])).rows[0].next_at.toISOString()
    const take = async (t: string) => (await owner.query('select * from take_training_reminders($1)', [t])).rows.filter((r) => ids.includes(r.id)).map((r) => [r.id, r.title, r.at, r.lead])
    // 10 березня 2031 — понеділок
    await from('2031-03-08 12:00+02')
    await owner.query(`insert into workouts (user_id, id, name, started_at, updated_at, version) values ($1, 'r', 'Т', '2031-03-10 08:00+02', now(), 1)`, [done.id])
    expect([await next(a.id), await next(b.id)]).toEqual(['2031-03-10T15:00:00.000Z', '2031-03-10T22:00:00.000Z'])
    expect(await take('2031-03-10 16:59+02')).toEqual([])
    expect(await take('2031-03-10 17:00+02')).toEqual([[a.id, 'Спина', '18:00:00', 60]])
    expect(await take('2031-03-10 17:01+02'), 'вдруге не дзвенимо').toEqual([])
    expect(await next(a.id)).toBe('2031-03-17T15:00:00.000Z')
    // Київ переходить на літній час 30 березня: 17:00 лишається 17:00
    await from('2031-03-29 12:00+02')
    expect(await next(a.id)).toBe('2031-03-31T14:00:00.000Z')
    expect(await take('2031-03-31 19:00+03'), 'воркер стояв дві години: пропускаємо').toEqual([])
    expect(await next(a.id)).toBe('2031-04-07T14:00:00.000Z')
    // Нагадування напередодні: тренування о 00:30 понеділка
    expect((await owner.query(`select next_training_reminder(1::smallint, '00:30', 'Europe/Kyiv', 120::smallint, '2031-03-09 12:00+02') t`)).rows[0].t.toISOString()).toBe('2031-03-09T20:30:00.000Z')
    await expect(asApi.query('select * from take_training_reminders()')).rejects.toThrow(/permission/)
    await owner.query('delete from training_plans where user_id = any($1)', [ids])
  })
})
