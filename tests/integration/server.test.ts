import 'fake-indexeddb/auto'
import { readFileSync } from 'node:fs'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { GymDB, SYNC_TABLES, type SyncTable } from '../../src/db/db.ts'
import { CATALOG } from '../../src/domain/catalog.ts'
import { syncOnce, type RemoteRow } from '../../src/sync/engine.ts'
import type { Synced } from '../../src/domain/types.ts'
import { API, asApi, Client, mailTo, owner, PASSWORD, postForm, quickUser, sleep, uniqueEmail, until } from './helpers.ts'

it('каталог сервера збігається з каталогом додатка', () => {
  const server = JSON.parse(readFileSync(new URL('../../server/catalog.json', import.meta.url), 'utf8'))
  expect(server, 'виконай: npm run catalog --prefix server').toEqual(CATALOG.map((e) => ({ id: e.id, name: e.name, load_type: e.loadType })))
})

const at = (m: number) => new Date(Date.parse('2026-12-29T09:00:00.123Z') + m * 60_000).toISOString()
const base = (id: string, m = 0) => ({ id, updated_at: at(m), deleted_at: null })
const FULL: Record<SyncTable, { id: string }> = {
  exercises: { ...base('e'), name: 'Моя вправа', muscle: 'chest', load_type: 'assisted', step: 1.25 },
  exercise_settings: { ...base('bench-press'), target_sets: 4, rep_min: 6, rep_max: 10, step: 2.5, note: 'Сидіння «4»' },
  templates: { ...base('t'), name: "Ноги'; drop table sets; --", exercise_ids: ['squat', 'leg-curl'] },
  workouts: { ...base('w'), name: 'Тренування', started_at: at(-60), finished_at: null },
  workout_exercises: { ...base('we'), workout_id: 'w', exercise_id: 'squat', position: 0 },
  sets: { ...base('s'), workout_id: 'w', workout_exercise_id: 'we', exercise_id: 'squat', position: 0, weight: 82.5, reps: 8, is_warmup: false, bodyweight: null, created_at: at(-50) },
  body_weights: { ...base('2026-12-29'), weight: 81.4 },
  measurements: { ...base('2026-12-29'), chest: 100, waist: null, hips: 98.5, biceps: null, thigh: null, calf: null },
} as never
const set = (id: string, extra: object = {}) => ({ ...FULL.sets, id, updated_at: new Date().toISOString(), created_at: new Date().toISOString(), ...extra })

describe.skipIf(!API)('сервер', () => {
  let n = 0
  const device = () => new GymDB(`it${++n}`)
  beforeEach(() => owner.query('truncate rate_limits'))
  afterAll(() => Promise.all([owner.end(), asApi.end()]))

  describe('акаунт', () => {
    const register = async (email: string, password = PASSWORD) => (await new Client().raw('POST', '/api/auth/register', { email, password })).status
    async function verified(email = uniqueEmail()) {
      await register(email)
      expect((await postForm((await mailTo(email)).link)).status).toBe(200)
      return email
    }

    it('реєстрація → лист → підтвердження → вхід → вихід', async () => {
      const email = uniqueEmail()
      const c = new Client()
      expect(await register(email.toUpperCase())).toBe(202)
      const { link } = await mailTo(email)
      expect((await c.raw('POST', '/api/auth/login', { email, password: PASSWORD })).status, 'до підтвердження входу немає').toBe(401)
      expect((await fetch(link.replace(/^https?:\/\/[^/]+/, API!))).status, 'поштовий сканер відкрив посилання').toBe(200)
      expect((await postForm(link)).status).toBe(200)
      expect((await postForm(link)).status, 'посилання одноразове').toBe(410)
      const res = await c.raw('POST', '/api/auth/login', { email, password: PASSWORD })
      expect(res.headers.getSetCookie()[0]).toMatch(/HttpOnly.*SameSite=Strict/)
      expect(await c.call('GET', '/api/auth/me')).toMatchObject({ user: { email } })
      const old = c.cookie
      await c.call('POST', '/api/auth/logout', {})
      c.cookie = old
      expect((await c.raw('GET', '/api/auth/me')).status, 'cookie після виходу не діє').toBe(401)
    })

    it('наявний email: та сама відповідь, інший лист', async () => {
      const email = await verified()
      expect(await register(email, 'another-password')).toBe(202)
      expect((await mailTo(email, 2)).subject).toContain('вже є акаунт')
      expect((await new Client().raw('POST', '/api/auth/login', { email, password: 'another-password' })).status).toBe(401)
    })

    it('чужа заявка на той самий email не підміняє пароль', async () => {
      const email = uniqueEmail()
      await register(email)
      const { link } = await mailTo(email)
      await register(email, 'attacker-password')
      await mailTo(email, 2)
      await postForm(link)
      expect((await new Client().raw('POST', '/api/auth/login', { email, password: 'attacker-password' })).status).toBe(401)
      expect((await new Client().raw('POST', '/api/auth/login', { email, password: PASSWORD })).status).toBe(200)
    })

    it('скидання пароля завершує всі сесії', async () => {
      const email = await verified()
      const c = new Client()
      await c.call('POST', '/api/auth/login', { email, password: PASSWORD })
      await c.call('POST', '/api/auth/password/forgot', { email })
      const { link } = await mailTo(email, 2)
      expect((await postForm(link, { password: 'short' })).status).toBe(400)
      expect((await postForm(link, { password: 'brand-new-password' })).status).toBe(200)
      expect((await postForm(link, { password: 'one-more-password' })).status).toBe(410)
      expect((await c.raw('GET', '/api/auth/me')).status).toBe(401)
      expect((await c.raw('POST', '/api/auth/login', { email, password: 'brand-new-password' })).status).toBe(200)
    })

    it('після 5 невдалих входів акаунт блокується, навіть для правильного пароля й паралельних спроб', async () => {
      const email = await verified()
      const tries = await Promise.all(Array.from({ length: 8 }, () => new Client().raw('POST', '/api/auth/login', { email, password: 'wrong-password' })))
      expect(tries.map((r) => r.status).sort()).toEqual([401, 401, 401, 401, 401, 429, 429, 429])
      const res = await new Client().raw('POST', '/api/auth/login', { email, password: PASSWORD })
      expect(res.status).toBe(429)
      expect(Number(res.headers.get('retry-after'))).toBeGreaterThan(600)
    })

    it('20 спроб входу за хвилину з однієї адреси; X-Forwarded-For не обходить ліміт', async () => {
      const codes: number[] = []
      for (let i = 0; i < 22; i++) codes.push((await new Client().raw('POST', '/api/auth/login', {}, { 'x-forwarded-for': `10.0.0.${i}` })).status)
      expect(codes.filter((x) => x === 400)).toHaveLength(20)
      expect(codes.slice(-2)).toEqual([429, 429])
      expect((await new Client().raw('GET', '/api/auth/me')).status, 'перевірка сесії не блокується сусідами по Wi-Fi').toBe(401)
    })

    it('сесії видно й можна відкликати, але не чужі', async () => {
      const [a, b] = [await quickUser(), await quickUser()]
      const { sessions } = await a.call('GET', '/api/auth/sessions')
      expect(sessions).toHaveLength(1)
      await b.call('DELETE', `/api/auth/sessions/${sessions[0].id}`)
      expect((await a.raw('GET', '/api/auth/me')).status).toBe(200)
      await a.call('DELETE', `/api/auth/sessions/${sessions[0].id}`)
      expect((await a.raw('GET', '/api/auth/me')).status).toBe(401)
    })

    it('запит з іншого сайту відхиляється', async () => {
      const a = await quickUser()
      expect((await a.raw('POST', '/api/sync/push', { table: 'sets', rows: [] }, { origin: 'https://evil.example' })).status).toBe(403)
    })

    it('експорт і повне видалення', async () => {
      const email = await verified()
      const c = new Client()
      const { user } = await c.call('POST', '/api/auth/login', { email, password: PASSWORD })
      for (const t of SYNC_TABLES) await c.remote.upsert(t, [FULL[t] as never])
      await c.call('PUT', '/api/leaderboards/profile', { nickname: `N${Date.now()}`, consent: true })
      const file = await c.call('GET', '/api/account/export')
      expect(file).toMatchObject({ app: 'gym-tracker', version: 1, account: { email } })
      for (const t of SYNC_TABLES) expect(file.data[t], t).toEqual([FULL[t]])
      expect((await c.raw('POST', '/api/account/delete', { password: 'wrong-password' })).status).toBe(403)
      await c.call('POST', '/api/account/delete', { password: PASSWORD })
      expect((await c.raw('GET', '/api/auth/me')).status).toBe(401)
      for (const t of [...SYNC_TABLES, 'sync_counters', 'sessions', 'leaderboard_profiles', 'leaderboard_entries']) expect((await owner.query(`select 1 from ${t} where user_id = $1`, [user.id])).rowCount, t).toBe(0)
    })
  })

  describe('синхронізація', () => {
    it('усі таблиці доходять до другого пристрою без змін', async () => {
      const u = await quickUser()
      const [a, b] = [device(), device()]
      for (const t of SYNC_TABLES) await a.rows(t).put({ ...FULL[t], dirty: 1 } as unknown as Synced)
      await syncOnce(a, u.remote, u.id); await syncOnce(b, u.remote, u.id)
      for (const t of SYNC_TABLES) expect(await b.rows(t).toArray(), t).toEqual([{ ...FULL[t], dirty: 0 }])
    })

    it.each([[10, 5, 90], [5, 10, 91], [5, 5, 90]])('конфлікт (хв %i проти %i): обидва пристрої мають %i', async (ma, mb, winner) => {
      const u = await quickUser()
      const [a, b] = [device(), device()]
      await a.body_weights.put({ ...base('d', ma), weight: 90, dirty: 1 }); await b.body_weights.put({ ...base('d', mb), weight: 91, dirty: 1 })
      await syncOnce(a, u.remote, u.id); await syncOnce(b, u.remote, u.id); await syncOnce(a, u.remote, u.id)
      expect([(await a.body_weights.get('d'))?.weight, (await b.body_weights.get('d'))?.weight]).toEqual([winner, winner])
    })

    it('паралельні записи одного користувача: читач не губить жодного рядка', async () => {
      const u = await quickUser()
      const seen = new Set<string>()
      let cursor: string | null = null
      let writing = true
      const read = async () => {
        for (;;) {
          const rows: RemoteRow[] = await u.remote.pull('sets', cursor, 100)
          rows.forEach((r) => seen.add(r.id))
          if (rows.length) cursor = rows.at(-1)!.cursor
          else if (!writing) return
        }
      }
      const reader = read()
      await Promise.all(Array.from({ length: 6 }, async (_, w) => { for (let i = 0; i < 15; i++) await u.remote.upsert('sets', Array.from({ length: 5 }, (_, k) => set(`${w}-${i}-${k}`))) }))
      writing = false
      await reader
      expect(seen.size).toBe(450)
    })

    it('повтор того самого push нічого не змінює', async () => {
      const u = await quickUser()
      const row = set('x')
      expect(await u.call('POST', '/api/sync/push', { table: 'sets', rows: [row] })).toEqual({ accepted: 1 })
      const [first] = await u.remote.pull('sets', null, 10)
      expect(await u.call('POST', '/api/sync/push', { table: 'sets', rows: [row] })).toEqual({ accepted: 0 })
      expect(await u.remote.pull('sets', first.cursor, 10)).toEqual([])
    })

    it('ізоляція: чужих рядків не видно, user_id з тіла ігнорується', async () => {
      const [a, b] = [await quickUser(), await quickUser()]
      await a.remote.upsert('sets', [set('secret')])
      await b.remote.upsert('sets', [set('secret', { weight: 1, user_id: a.id, version: 999 })])
      expect((await a.remote.pull('sets', null, 10)).map((r) => r.weight)).toEqual([82.5])
      expect((await b.remote.pull('sets', null, 10)).map((r) => r.weight)).toEqual([1])
    })

    it('Row-Level Security: роль API без контексту не бачить нічого, з чужим контекстом не пише', async () => {
      const [a, b] = [await quickUser(), await quickUser()]
      await a.remote.upsert('sets', [set('secret')])
      expect((await asApi.query('select 1 from sets')).rowCount).toBe(0)
      const c = await asApi.connect()
      try {
        await c.query('begin')
        await c.query(`select set_config('app.user_id', $1, true)`, [b.id])
        expect((await c.query('select 1 from sets where user_id = $1', [a.id])).rowCount).toBe(0)
        await expect(c.query(`insert into body_weights (user_id, id, weight, updated_at, version) values ($1, 'x', 1, now(), 1)`, [a.id])).rejects.toThrow(/row-level security/)
      } finally {
        await c.query('rollback')
        c.release()
      }
      await expect(asApi.query('alter table sets disable row level security')).rejects.toThrow(/must be owner/)
    })

    it.each<[string, unknown]>([
      ['невідома таблиця', { table: 'users', rows: [] }],
      ['прототип', { table: 'constructor', rows: [] }],
      ['не масив', { table: 'sets', rows: 'x' }],
      ['null замість рядка', { table: 'sets', rows: [null] }],
      ['рядок замість числа', { table: 'sets', rows: [set('x', { weight: '80' })] }],
      ['дробові повторення', { table: 'sets', rows: [set('x', { reps: 8.5 })] }],
      ['зіпсована дата', { table: 'sets', rows: [set('x', { updated_at: 'infinity' })] }],
      ['неможлива дата', { table: 'sets', rows: [set('x', { updated_at: '2026-13-45T00:00:00Z' })] }],
      ['нульовий байт', { table: 'sets', rows: [set('a\0b')] }],
      ['дубль id', { table: 'sets', rows: [set('x'), set('x')] }],
      ['понад 500 рядків', { table: 'sets', rows: Array.from({ length: 501 }, (_, i) => set(`${i}`)) }],
    ])('відхиляє: %s', async (_, body) => {
      const u = await quickUser()
      expect((await u.raw('POST', '/api/sync/push', body)).status).toBe(400)
    })
    it('відхиляє зіпсований курсор і JSON, без сесії — 401', async () => {
      const u = await quickUser()
      expect((await u.raw('GET', '/api/sync/pull?table=sets&since=2026-12-29')).status).toBe(400)
      expect((await fetch(`${API}/api/sync/push`, { method: 'POST', headers: { cookie: u.cookie, 'content-type': 'application/json' }, body: '{' })).status).toBe(400)
      expect((await new Client().raw('GET', '/api/sync/pull?table=sets')).status).toBe(401)
    })
  })

  describe('рейтинг', () => {
    const join = (c: Client, nickname: string) => c.call('PUT', '/api/leaderboards/profile', { nickname, consent: true })
    const nick = () => `N${Math.random().toString(36).slice(2, 12)}`
    const board = (c: Client, ex = 'bench-press', q = '') => c.call('GET', `/api/leaderboards/${ex}${q}`)
    const today = new Date().toISOString().slice(0, 10)
    const bw = (weight: number) => ({ ...base(today), updated_at: new Date().toISOString(), weight })

    it('без згоди результатів немає; згода без consent=true не приймається', async () => {
      const u = await quickUser()
      await u.remote.upsert('sets', [set('a', { exercise_id: 'bench-press', weight: 100 })])
      expect((await u.raw('PUT', '/api/leaderboards/profile', { nickname: nick() })).status).toBe(400)
      await sleep(1500)
      expect((await board(u)).me).toBeNull()
      expect((await owner.query('select 1 from leaderboard_entries where user_id = $1', [u.id])).rowCount).toBe(0)
    })

    it('згода рахує поточний тиждень, зміни оновлюють, відкликання прибирає все', async () => {
      const u = await quickUser()
      const name = nick()
      await u.remote.upsert('body_weights', [bw(82)])
      await u.remote.upsert('sets', [
        set('a', { exercise_id: 'bench-press', weight: 90, reps: 10 }), set('b', { exercise_id: 'bench-press', weight: 200, reps: 1, is_warmup: true }),
        set('c', { exercise_id: 'pull-up', weight: 10, reps: 5, bodyweight: 80 }), set('d', { exercise_id: 'assisted-pull-up', weight: 20, reps: 5, bodyweight: 80 }), set('e', { exercise_id: 'my-own', weight: 100 }),
      ])
      await join(u, name)
      const b = await until(() => board(u), (x) => x.me)
      expect(b.me).toMatchObject({ value: 120, weight_class: '80-90' })
      expect(JSON.stringify(b)).not.toContain(u.id)
      expect((await board(u, 'bench-press', '?metric=volume')).me.value).toBe(900)
      expect((await board(u, 'pull-up')).me.value).toBe(105)
      expect((await board(u, 'assisted-pull-up')).me.value).toBe(70)

      await u.remote.upsert('sets', [set('a', { exercise_id: 'bench-press', weight: 120, reps: 1 })])
      expect((await until(() => board(u), (x) => x.me?.value === 120 && x.me)).me.value).toBe(120)
      await until(async () => (await board(u, 'bench-press', '?metric=volume')).me.value, (v) => v === 120)
      expect((await board(u, 'bench-press', '?metric=volume')).me.value).toBe(120)
      await u.remote.upsert('sets', [set('a', { exercise_id: 'bench-press', deleted_at: new Date().toISOString() })])
      expect((await until(() => board(u), (x) => !x.me)).me).toBeNull()

      await u.call('DELETE', '/api/leaderboards/profile')
      expect((await owner.query('select 1 from leaderboard_entries where user_id = $1', [u.id])).rowCount).toBe(0)
      await u.remote.upsert('sets', [set('z', { exercise_id: 'bench-press' })])
      expect((await owner.query(`select 1 from outbox where dedupe_key like $1`, [`lb:${u.id}%`])).rowCount, 'без згоди навіть задача не створюється').toBe(0)
    })

    it('місце й перцентиль лише в групі від 5 людей', async () => {
      const users = await Promise.all(Array.from({ length: 5 }, quickUser))
      const ex = 'good-morning'
      await owner.query('delete from leaderboard_entries where exercise_id = $1', [ex])
      for (const [i, u] of users.entries()) {
        if (i === 4) { await until(() => board(users[0], ex), (x) => x.top.length === 4); expect((await board(users[0], ex)).me.percentile).toBeNull() }
        await u.remote.upsert('body_weights', [bw(75)])
        await u.remote.upsert('sets', [set('a', { exercise_id: ex, weight: 50 + i * 10, reps: 1 })])
        await join(u, nick())
      }
      const mid = await until(() => board(users[2], ex), (x) => x.top.length === 5)
      expect(mid.me).toEqual({ rank: 3, value: 70, weight_class: '70-80', percentile: 50 })
      expect(mid.top.map((t: { value: number }) => t.value)).toEqual([90, 80, 70, 60, 50])
      expect(mid.top.filter((t: { me: boolean }) => t.me)).toHaveLength(1)
    })

    it('псевдонім унікальний без урахування регістру', async () => {
      const [a, b] = [await quickUser(), await quickUser()]
      const name = nick()
      await join(a, name)
      expect((await b.raw('PUT', '/api/leaderboards/profile', { nickname: name.toUpperCase(), consent: true })).status).toBe(409)
      expect((await b.raw('PUT', '/api/leaderboards/profile', { nickname: '<b>x</b>', consent: true })).status).toBe(400)
      expect((await b.raw('GET', '/api/leaderboards/my-own')).status).toBe(404)
    })
  })

  it('невідома задача не блокує чергу', async () => {
    await owner.query(`insert into outbox (kind, payload, run_at) values ('unknown', '{}', now() - interval '1 hour')`)
    const email = uniqueEmail()
    await new Client().raw('POST', '/api/auth/register', { email, password: PASSWORD })
    expect((await mailTo(email)).subject).toBe('Підтвердь email')
    await owner.query(`delete from outbox where kind = 'unknown'`)
  })
})
