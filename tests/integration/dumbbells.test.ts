import { randomUUID } from 'node:crypto'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { AwsClient } from 'aws4fetch'
import { API, asApi, type Client, owner, quickUser, sleep } from './helpers.ts'

const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 0xff, 0xd9])
const url = (b: Buffer) => `data:image/jpeg;base64,${b.toString('base64')}`
const P = '/api/dumbbell-groups'

describe.skipIf(!API)('групи гантелей', () => {
  beforeEach(() => owner.query('truncate rate_limits'))
  afterAll(() => Promise.all([owner.end(), asApi.end()]))

  const get = (c: Client, id: string) => c.call('GET', `${P}/${id}`)
  const add = (c: Client, g: string, extra: object = {}) => c.raw('POST', `${P}/${g}/dumbbells`, { id: randomUUID(), name: 'Гумова', photo: url(JPEG), score: 5, ...extra })
  async function added(c: Client, g: string, extra: object = {}): Promise<string> {
    const res = await add(c, g, extra)
    expect(res.status).toBe(200)
    return ((await res.json()) as { id: string }).id
  }
  async function group(size = 2) {
    const users = await Promise.all(Array.from({ length: size }, quickUser))
    const { id } = await users[0].call('POST', P, { name: 'Зал', nickname: 'Перший' })
    const { code } = await get(users[0], id)
    for (const [i, u] of users.entries()) if (i) await u.call('POST', `${P}/join`, { code, nickname: `Учасник ${i}` })
    return { id: id as string, code: code as string, users }
  }

  it('двоє оцінюють: один голос на людину, середня спільна', async () => {
    const { id, users: [a, b] } = await group()
    const d = await added(a, id, { score: 10 })
    await b.call('PUT', `${P}/${id}/dumbbells/${d}/score`, { score: 3 })
    await b.call('PUT', `${P}/${id}/dumbbells/${d}/score`, { score: 5 })
    const g = await get(b, id)
    expect(g).toMatchObject({ name: 'Зал', admin: false, dumbbells: [{ id: d, name: 'Гумова', author: 'Перший', mine: false, votes: 2, average: 7.5, my_score: 5 }] })
    expect((await get(a, id)).dumbbells[0]).toMatchObject({ mine: true, my_score: 10 })
    expect(g.members.map((m: any) => [m.nickname, m.me, m.admin])).toEqual([['Перший', false, true], ['Учасник 1', true, false]])
    expect(JSON.stringify(g)).not.toContain('@')
    const photo = await b.raw('GET', `${P}/${id}/dumbbells/${d}/photo`)
    expect([photo.headers.get('content-type'), photo.headers.get('x-content-type-options')]).toEqual(['image/jpeg', 'nosniff'])
    expect(photo.headers.get('cache-control')).toContain('private')
    expect(Buffer.from(await photo.arrayBuffer())).toEqual(JPEG)
  })

  it('чужий не бачить і не змінює нічого', async () => {
    const { id, users: [a] } = await group(1)
    const d = await added(a, id)
    const x = await quickUser()
    const own = await x.call('POST', P, { name: 'Інша', nickname: 'Чужий' })
    const tries: [string, string, unknown?][] = [
      ['GET', `${P}/${id}`], ['GET', `${P}/${id}/dumbbells/${d}/photo`], ['PUT', `${P}/${id}/dumbbells/${d}/score`, { score: 0 }], ['DELETE', `${P}/${id}/dumbbells/${d}`],
      ['POST', `${P}/${id}/code`, {}], ['DELETE', `${P}/${id}/members/${a.id}`], ['DELETE', `${P}/${id}/members/me`],
      // Через власну групу до чужої гантелі
      ['GET', `${P}/${own.id}/dumbbells/${d}/photo`], ['PUT', `${P}/${own.id}/dumbbells/${d}/score`, { score: 0 }], ['DELETE', `${P}/${own.id}/dumbbells/${d}`],
      ['GET', `${P}/not-a-uuid`], ['GET', `${P}/${own.id}/dumbbells/not-a-uuid/photo`],
    ]
    for (const [method, path, body] of tries) expect((await x.raw(method, path, body)).status, `${method} ${path}`).toBe(404)
    expect((await add(x, id)).status).toBe(404)
    expect((await add(x, own.id, { id: d })).status, 'чужий id гантелі').toBe(409)
    x.cookie = ''
    expect((await x.raw('GET', `${P}/${id}/dumbbells/${d}/photo`)).status).toBe(401)
    expect((await get(a, id)).dumbbells[0]).toMatchObject({ votes: 1, average: 5 })
  })

  it('автор видаляє своє, адмін будь-яке, інші ні', async () => {
    const { id, users: [a, b, c] } = await group(3)
    const [d1, d2] = [await added(b, id), await added(b, id)]
    expect((await c.raw('DELETE', `${P}/${id}/dumbbells/${d1}`)).status).toBe(403)
    await b.call('DELETE', `${P}/${id}/dumbbells/${d1}`)
    await a.call('DELETE', `${P}/${id}/dumbbells/${d2}`)
    expect((await get(a, id)).dumbbells).toEqual([])
    expect((await b.raw('PUT', `${P}/${id}/dumbbells/${d2}/score`, { score: 1 })).status).toBe(404)
  })

  it('вилучений втрачає доступ, його дані зникають, старий код не діє', async () => {
    const { id, code, users: [a, b] } = await group()
    const [own, bad] = [await added(a, id), await added(b, id)]
    await b.call('PUT', `${P}/${id}/dumbbells/${own}/score`, { score: 0 })
    expect((await b.raw('DELETE', `${P}/${id}/members/${a.id}`)).status).toBe(403)
    expect((await b.raw('POST', `${P}/${id}/code`, {})).status).toBe(403)
    await a.call('DELETE', `${P}/${id}/members/${b.id}`)
    expect((await b.raw('GET', `${P}/${id}/dumbbells/${bad}/photo`)).status).toBe(404)
    expect((await b.raw('POST', `${P}/join`, { code, nickname: 'Знову я' })).status).toBe(404)
    const g = await get(a, id)
    expect(g.dumbbells).toMatchObject([{ id: own, votes: 1, average: 5 }])
    const fresh = (await a.call('POST', `${P}/${id}/code`, {})).code
    expect(fresh).not.toBe(g.code)
    await b.call('POST', `${P}/join`, { code: ` ${fresh.slice(0, 5).toLowerCase()}-${fresh.slice(5)} `, nickname: 'Знову я' })
    expect((await get(a, id)).members).toHaveLength(2)
  })

  it('адмін виходить: права переходять далі; двоє останніх разом: група зникає', async () => {
    const { id, users: [a, b, c] } = await group(3)
    await added(a, id)
    await a.call('DELETE', `${P}/${id}/members/me`)
    expect(await get(b, id)).toMatchObject({ admin: true, dumbbells: [] })
    await added(b, id)
    await Promise.all([b, c].map((u) => u.call('DELETE', `${P}/${id}/members/me`)))
    for (const [t, col] of [['dumbbell_groups', 'id'], ['group_dumbbells', 'group_id'], ['group_dumbbell_scores', 'group_id']]) expect((await owner.query(`select 1 from ${t} where ${col} = $1`, [id])).rowCount, t).toBe(0)
  })

  it('експорт містить своє; видалення акаунта прибирає фото, оцінки й порожню групу', async () => {
    const { id, users: [a, b] } = await group()
    const solo = await b.call('POST', P, { name: 'Соло', nickname: 'Сам' })
    const [d, mine] = [await added(a, id), await added(b, id, { name: 'Моя' })]
    await b.call('PUT', `${P}/${id}/dumbbells/${d}/score`, { score: 0 })
    const { account } = await b.call('GET', '/api/account/export')
    expect(account.dumbbell_groups[0]).toMatchObject({ name: 'Зал', nickname: 'Учасник 1', dumbbells: [{ name: 'Моя', photo: `${P}/${id}/dumbbells/${mine}/photo` }] })
    expect(account.dumbbell_groups[0].scores).toHaveLength(2)
    // Той самий запит, що й у POST /account/delete, під роллю API
    await asApi.query('delete from users where id = $1', [b.id])
    expect(await get(a, id)).toMatchObject({ members: [{ nickname: 'Перший' }], dumbbells: [{ id: d, votes: 1, average: 5 }] })
    expect((await owner.query('select 1 from dumbbell_groups where id = $1', [solo.id])).rowCount).toBe(0)
  })

  it('файл фото: прибирання не чіпає потрібне, а разом із рядком зникає й файл', async () => {
    const { id, users: [a, b] } = await group()
    const s3 = new AwsClient({ accessKeyId: 'local-key', secretAccessKey: 'local-secret', service: 's3', region: 'us-east-1' })
    const inStorage = async (key: string) => (await s3.fetch(`http://localhost:39000/photos/${key}`)).status
    const keyOf = async (d: string): Promise<string> => (await owner.query('select photo_key from group_dumbbells where id = $1', [d])).rows[0].photo_key
    const jobs = async (key: string) => (await owner.query('select run_at > now() as later from outbox where dedupe_key = $1', [`photo:${key}`])).rows
    const done = async (key: string) => { for (let i = 0; i < 100 && (await jobs(key)).length; i++) await sleep(100) }
    const [one, two] = [await added(b, id), await added(b, id)]
    const [k1, k2] = [await keyOf(one), await keyOf(two)]
    expect([await inStorage(k1), await inStorage(k2)]).toEqual([200, 200])
    // Прибирання заплановане ще до завантаження; коли настане його час, потрібний файл лишається
    expect(await jobs(k1)).toEqual([{ later: true }])
    await owner.query('update outbox set run_at = now() where dedupe_key = $1', [`photo:${k1}`])
    await done(k1)
    expect([await jobs(k1), await inStorage(k1)]).toEqual([[], 200])
    // Напряму й каскадом
    await b.call('DELETE', `${P}/${id}/dumbbells/${one}`)
    await a.call('DELETE', `${P}/${id}/members/${b.id}`)
    await Promise.all([done(k1), done(k2)])
    expect([await inStorage(k1), await inStorage(k2)]).toEqual([404, 404])
  })

  it('дашборд: підсумки всіх, але тренування лише за згодою', async () => {
    const { id, users: [a, b, c] } = await group(3)
    const now = (days = 0) => new Date(Date.now() - days * 86_400_000).toISOString()
    const set = (sid: string, extra: object = {}) => ({ id: sid, workout_id: 'w1', workout_exercise_id: 'we', exercise_id: 'bench-press', position: 0, weight: 100, reps: 10, is_warmup: false, bodyweight: null, created_at: now(), updated_at: now(), deleted_at: null, ...extra })
    await b.remote.upsert('exercises', [{ id: 'mine', name: 'Моя', muscle: 'back', load_type: 'bodyweight', step: 1, updated_at: now(), deleted_at: null }] as never)
    await b.remote.upsert('sets', [
      set('1'), set('2', { workout_id: 'w2', exercise_id: 'pull-up', weight: 10, reps: 5, bodyweight: 80 }), set('3', { workout_id: 'w2', exercise_id: 'mine', weight: 0, reps: 10, bodyweight: 80 }),
      set('4', { is_warmup: true }), set('5', { deleted_at: now() }), set('6', { weight: 10_000 }), set('7', { workout_id: 'old', created_at: now(20) }), set('8', { workout_id: 'ancient', created_at: now(40) }),
    ] as never)
    await a.remote.upsert('sets', [set('1')] as never)
    const d = await added(b, id, { score: 10 })
    await a.call('PUT', `${P}/${id}/dumbbells/${d}/score`, { score: 5 })
    const board = async (u: Client, q = '') => (await u.call('GET', `${P}/${id}/dashboard${q}`)).members.map((m: any) => [m.shares, m.workouts, m.tonnage, m.photos, m.average])
    expect(await board(a)).toEqual([[false, null, null, 0, null], [false, null, null, 1, 7.5], [false, null, null, 0, null]])
    await b.call('PUT', `${P}/${id}/sharing`, { training: true })
    await c.call('PUT', `${P}/${id}/sharing`, { training: true })
    // 100×10 + 90×5 + 80×10
    expect(await board(a)).toEqual([[false, null, null, 0, null], [true, 2, 2250, 1, 7.5], [true, 0, 0, 0, null]])
    expect((await board(a, '?days=30'))[1]).toEqual([true, 3, 3250, 1, 7.5])
    await b.call('PUT', `${P}/${id}/sharing`, { training: false })
    expect((await board(a))[1]).toEqual([false, null, null, 1, 7.5])
    const x = await quickUser()
    expect((await x.raw('GET', `${P}/${id}/dashboard`)).status).toBe(404)
    expect((await x.raw('PUT', `${P}/${id}/sharing`, { training: true })).status).toBe(404)
    expect((await a.raw('GET', `${P}/${id}/dashboard?days=9999`)).status).toBe(400)
    expect((await a.raw('PUT', `${P}/${id}/sharing`, { training: 'yes' })).status).toBe(400)
  })

  it('повтор і паралельне надсилання не дублюють гантелю та вступ', async () => {
    const { id, code, users: [a] } = await group(1)
    const d = randomUUID()
    const codes = await Promise.all(Array.from({ length: 5 }, () => add(a, id, { id: d })))
    expect(codes.map((r) => r.status)).toEqual([200, 200, 200, 200, 200])
    const b = await quickUser()
    const joins = await Promise.all(Array.from({ length: 4 }, () => b.raw('POST', `${P}/join`, { code, nickname: 'Швидкий' })))
    expect(joins.map((r) => r.status)).toEqual([200, 200, 200, 200])
    expect(await get(a, id)).toMatchObject({ dumbbells: [{ id: d }], members: [{}, {}] })
  })

  it('некоректні дані відхиляються', async () => {
    const { id, code, users: [a] } = await group(1)
    const bad = [{ score: 11 }, { score: 5.5 }, { score: '5' }, { score: null }, { id: 'x' }, { name: ' ' }, { name: 'x'.repeat(61) }, { photo: 'https://example.com/a.jpg' },
      { photo: url(Buffer.from('<svg onload=alert(1)>')) }, { photo: url(JPEG).replace('jpeg', 'svg+xml') }, { photo: url(Buffer.concat([JPEG, Buffer.alloc(400_000)])) }]
    for (const b of bad) expect((await add(a, id, b)).status, JSON.stringify(b).slice(0, 60)).toBe(400)
    expect((await add(a, id, { photo: url(Buffer.concat([JPEG, Buffer.alloc(399_000)])) })).status, 'майже межа').toBe(200)
    const b = await quickUser()
    expect((await b.raw('POST', `${P}/join`, { code, nickname: 'ПЕРШИЙ' })).status, 'псевдонім зайнято').toBe(409)
    expect((await b.raw('POST', `${P}/join`, { code: 'NOSUCHCODE', nickname: 'Хтось' })).status).toBe(404)
  })

  it('межі: групи на людину, учасники, фото, перебір кодів', async () => {
    const { id, code, users: [a, b] } = await group()
    const made = await Promise.all(Array.from({ length: 12 }, () => a.raw('POST', P, { name: 'Ще', nickname: 'Перший' })))
    expect(made.filter((r) => r.status === 201)).toHaveLength(9)
    await owner.query(`with u as (insert into users (email, password_hash) select gen_random_uuid() || '@example.com', 'x' from generate_series(1, 27) returning id)
      insert into dumbbell_group_members (group_id, user_id, nickname) select $1, id, 'n' || row_number() over () from u`, [id])
    const late = await Promise.all((await Promise.all([quickUser(), quickUser(), quickUser()])).map((u, i) => u.raw('POST', `${P}/join`, { code, nickname: `Пізній ${i}` })))
    expect(late.map((r) => r.status).sort()).toEqual([200, 409, 409])
    await owner.query('insert into group_dumbbells (id, group_id, user_id, name, photo_key) select gen_random_uuid(), $1, $2, $3, gen_random_uuid() from generate_series(1, 98)', [id, b.id, 'x'])
    expect((await Promise.all(Array.from({ length: 4 }, () => add(b, id)))).map((r) => r.status).sort()).toEqual([200, 200, 409, 409])
    const x = await quickUser()
    const guesses = await Promise.all(Array.from({ length: 22 }, (_, i) => x.raw('POST', `${P}/join`, { code: `GUESS${i}`, nickname: 'Хтось' })))
    expect(guesses.filter((r) => r.status === 429)).toHaveLength(2)
  })
})
