import { createDecipheriv, createECDH, createHash, createHmac, randomBytes, type ECDH } from 'node:crypto'
import { createServer, type Server } from 'node:http'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { API, asApi, Client, owner, PASSWORD, quickUser, sleep, uniqueEmail, until } from './helpers.ts'

const B = '/api/bros'
const day = 86_400_000
const listen = (s: Server, port: number) => new Promise<void>((r) => s.listen(port, () => r()))
const body = async (req: AsyncIterable<Buffer>) => { const c: Buffer[] = []; for await (const x of req) c.push(x); return Buffer.concat(c) }

/** Пристрій із власними ключами: розшифровуємо сповіщення так, як це робить браузер (RFC 8291) */
class Device {
  readonly ecdh: ECDH = createECDH('prime256v1')
  readonly auth = randomBytes(16)
  readonly id = randomBytes(8).toString('hex')
  constructor() { this.ecdh.generateKeys() }
  get subscription() {
    return { endpoint: `http://host.docker.internal:39555/${this.id}`, keys: { p256dh: this.ecdh.getPublicKey().toString('base64url'), auth: this.auth.toString('base64url') } }
  }
  open(b: Buffer) {
    const hkdf = (salt: Buffer, ikm: Buffer, info: Buffer, n: number) => createHmac('sha256', createHmac('sha256', salt).update(ikm).digest()).update(info).update(Buffer.from([1])).digest().subarray(0, n)
    const [salt, server, data] = [b.subarray(0, 16), b.subarray(21, 86), b.subarray(86)]
    const ikm = hkdf(this.auth, this.ecdh.computeSecret(server), Buffer.concat([Buffer.from('WebPush: info\0'), this.ecdh.getPublicKey(), server]), 32)
    const d = createDecipheriv('aes-128-gcm', hkdf(salt, ikm, Buffer.from('Content-Encoding: aes128gcm\0'), 16), hkdf(salt, ikm, Buffer.from('Content-Encoding: nonce\0'), 12))
    d.setAuthTag(data.subarray(-16))
    const plain = Buffer.concat([d.update(data.subarray(0, -16)), d.final()]).toString()
    return JSON.parse(plain.slice(0, plain.lastIndexOf('\u0002')))
  }
}

describe.skipIf(!API)('братва', () => {
  const got: { id: string; body: Buffer; auth: string }[] = []
  let gone = ''
  let claims: Record<string, unknown> = {}
  let challenge = ''
  const push = createServer(async (req, res) => {
    const id = req.url!.slice(1)
    got.push({ id, body: await body(req), auth: req.headers.authorization ?? '' })
    res.writeHead(id === gone ? 410 : 201).end()
  })
  const google = createServer(async (req, res) => {
    const f = new URLSearchParams((await body(req)).toString())
    if (createHash('sha256').update(f.get('code_verifier') ?? '').digest('base64url') !== challenge || f.get('client_secret') !== 'local-secret') return void res.writeHead(400).end('bad')
    const jwt = ['{}', JSON.stringify({ iss: 'https://accounts.google.com', aud: 'local-client', exp: Date.now() / 1000 + 600, ...claims }), 'x'].map((x) => Buffer.from(x).toString('base64url')).join('.')
    res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ id_token: jwt }))
  })
  beforeAll(() => Promise.all([listen(push, 39555), listen(google, 39556)]))
  afterAll(async () => { push.close(); google.close() })
  beforeEach(async () => { await owner.query('truncate rate_limits'); got.length = 0; gone = '' })

  const person = async (name: string) => { const c = await quickUser(); await c.call('PUT', `${B}/me`, { name }); return c }
  const code = async (c: Client): Promise<string> => (await c.call('GET', B)).me.code
  const befriend = async (a: Client, b: Client) => { await a.call('POST', `${B}/requests`, { code: await code(b) }); await b.call('POST', `${B}/requests/${a.id}/accept`, {}) }
  const device = async (c: Client) => { const d = new Device(); await c.call('PUT', '/api/push', d.subscription); return d }
  const inbox = (d: Device) => got.filter((x) => x.id === d.id).map((x) => d.open(x.body))
  const status = async (c: Client, method: string, path: string, b?: unknown) => (await c.raw(method, path, b)).status

  it('заявка → пуш → прийняття → пуш; чужі нічого не бачать', async () => {
    const [a, b, x] = await Promise.all(['Міша', 'Петро', 'Чужий'].map(person))
    const [da, d] = [await device(a), await device(b)]
    expect(await a.call('GET', `${B}/invite/${await code(b)}`)).toEqual({ id: b.id, name: 'Петро', me: false })
    expect(await a.call('POST', `${B}/requests`, { code: await code(b) })).toEqual({ status: 'pending' })
    expect(await a.call('POST', `${B}/requests`, { code: await code(b) }), 'повтор не дублює').toEqual({ status: 'pending' })
    expect((await b.call('GET', B)).incoming).toMatchObject([{ id: a.id, name: 'Міша' }])
    expect((await a.call('GET', B)).outgoing).toMatchObject([{ id: b.id }])
    await until(async () => got.length, (n) => n > 0)
    await sleep(1200)
    expect(inbox(d)).toMatchObject([{ kind: 'request', title: 'Міша хоче в братву', from: a.id }])
    expect(got[0].auth).toMatch(/^vapid t=/)
    expect(await status(a, 'GET', `${B}/people/${b.id}`), 'до згоди статистики немає').toBe(404)
    expect(await status(a, 'POST', `${B}/requests/${b.id}/accept`, {}), 'сам себе не приймеш').toBe(404)
    expect(await status(x, 'POST', `${B}/requests/${a.id}/accept`, {})).toBe(404)
    await b.call('POST', `${B}/requests/${a.id}/accept`, {})
    expect((await a.call('GET', B)).bros).toMatchObject([{ id: b.id, name: 'Петро', gym_since: null }])
    expect((await until(async () => inbox(da), (l) => l.length > 0))[0]).toMatchObject({ kind: 'accepted', from: b.id })
    expect(await status(x, 'GET', `${B}/people/${a.id}`)).toBe(404)
    await a.call('DELETE', `${B}/${b.id}`)
    expect((await b.call('GET', B)).bros).toEqual([])
  })

  it('зустрічні та одночасні заявки стають дружбою; відмова мовчазна й діє тиждень', async () => {
    const [a, b] = await Promise.all([person('Аня'), person('Богдан')])
    await expect(a.call('POST', `${B}/requests`, { code: await code(a) })).rejects.toThrow('409')
    const [ca, cb] = [await code(a), await code(b)]
    const both = await Promise.all([a.call('POST', `${B}/requests`, { code: cb }), b.call('POST', `${B}/requests`, { code: ca })])
    expect(both.map((r) => r.status).sort()).toEqual(['accepted', 'pending'])
    expect((await a.call('GET', B)).bros).toHaveLength(1)
    const c = await person('Вова')
    await c.call('POST', `${B}/requests`, { code: ca })
    await a.call('POST', `${B}/requests/${c.id}/decline`, {})
    expect((await c.call('GET', B)).outgoing, 'про відмову не кажемо').toHaveLength(1)
    await c.call('DELETE', `${B}/${a.id}`)
    expect(await c.call('POST', `${B}/requests`, { code: ca })).toEqual({ status: 'pending' })
    expect((await a.call('GET', B)).incoming, 'знову не турбуємо').toEqual([])
    expect(await a.call('POST', `${B}/requests`, { code: await code(c) }), 'той, хто відмовив, може передумати').toEqual({ status: 'pending' })
    expect((await c.call('GET', B)).incoming).toHaveLength(1)
  })

  it('«Я в залі»: пуш усій братві один раз на годину, після виходу позначка зникає', async () => {
    const [a, b, c, x] = await Promise.all(['Міша', 'Петро', 'Оля', 'Чужий'].map(person))
    await befriend(a, b); await befriend(c, a)
    const [db, dc, dx] = [await device(b), await device(c), await device(x)]
    await Promise.all([1, 2, 3].map(() => a.call('PUT', `${B}/gym`, { here: true })))
    await until(async () => got.length, (n) => n >= 2)
    await sleep(1200)
    expect([inbox(db).length, inbox(dc).length, inbox(dx).length]).toEqual([1, 1, 0])
    expect(inbox(db)[0]).toMatchObject({ kind: 'gym', title: 'Міша у залі' })
    expect((await b.call('GET', B)).bros[0].gym_since).toBeTruthy()
    await a.call('PUT', `${B}/gym`, { here: false })
    expect([(await b.call('GET', B)).bros[0].gym_since, (await a.call('GET', B)).me.gym_since]).toEqual([null, null])
    await a.call('PUT', `${B}/gym`, { here: true })
    await sleep(1500)
    expect(got, 'повторно не дзвенимо').toHaveLength(2)
  })

  it('вихід з акаунта й мертвий пристрій прибирають підписку; чужі адреси заборонені', async () => {
    const [a, b] = await Promise.all([person('Міша'), person('Петро')])
    await befriend(a, b)
    const d = await device(b)
    const count = async () => (await owner.query('select 1 from push_subscriptions where user_id = $1', [b.id])).rowCount
    gone = d.id
    await a.call('PUT', `${B}/gym`, { here: true })
    expect(await until(count, (n) => n === 0)).toBe(0)
    const d2 = await device(b)
    for (const endpoint of ['http://db:5432/', 'https://169.254.169.254/x', 'https://evil.example/x', 'https://fcm.googleapis.com.evil.example/x', 'https://fcm.googleapis.com:8443/x', 'https://user@evil.example/fcm.googleapis.com'])
      expect(await status(b, 'PUT', '/api/push', { ...d2.subscription, endpoint }), endpoint).toBe(400)
    expect(await status(b, 'PUT', '/api/push', { ...d2.subscription, endpoint: 'https://web.push.apple.com/abc' })).toBe(204)
    await b.call('POST', '/api/auth/logout', {})
    expect(await count()).toBe(0)
  })

  it('поруч: лише взаємно, лише близько; без цього заявку за id не надіслати', async () => {
    const [a, b, far] = await Promise.all(['Міша', 'Петро', 'Далекий'].map(person))
    const at = (c: Client, lat: number, lon: number) => c.call('POST', `${B}/nearby`, { lat, lon })
    expect(await status(a, 'POST', `${B}/requests`, { nearby: b.id })).toBe(404)
    await at(far, 50.4601, 30.5234)
    expect(await at(a, 50.4501, 30.5234)).toEqual({ people: [] })
    expect((await at(b, 50.4511, 30.5244)).people, '≈130 м').toEqual([{ id: a.id, name: 'Міша', status: 'none' }])
    await a.call('POST', `${B}/requests`, { nearby: b.id })
    expect((await at(b, 50.4511, 30.5244)).people).toMatchObject([{ status: 'incoming' }])
    expect(await status(a, 'POST', `${B}/requests`, { nearby: far.id })).toBe(404)
    await a.call('DELETE', `${B}/nearby/me`)
    expect((await at(b, 50.4511, 30.5244)).people).toEqual([])
    expect(await status(a, 'POST', `${B}/nearby`, { lat: 91, lon: 0 })).toBe(400)
  })

  it('дашборд і прев’ю: лише друзі, без ваги тіла', async () => {
    const [a, b, x] = await Promise.all(['Міша', 'Петро', 'Чужий'].map(person))
    await befriend(a, b)
    const now = Date.now()
    const iso = (t: number) => new Date(t).toISOString()
    const set = (id: string, exercise_id: string, weight: number, reps: number, t = now, extra = {}) =>
      ({ id, workout_id: `w${t}`, workout_exercise_id: 'we', exercise_id, position: 0, weight, reps, is_warmup: false, bodyweight: null, created_at: iso(t), updated_at: iso(now), deleted_at: null, ...extra })
    const rows = [set('1', 'bench-press', 100, 6), set('2', 'bench-press', 60, 10, now, { is_warmup: true }), set('3', 'bench-press', 50, 10, now - 10 * day), set('4', 'pull-up', 0, 10, now, { bodyweight: 83.4 })]
    await b.call('POST', '/api/sync/push', { table: 'sets', rows })
    await x.call('POST', '/api/sync/push', { table: 'sets', rows })
    expect((await a.call('GET', `${B}/dashboard`)).people).toEqual([{ id: a.id, name: 'Міша', me: true, workouts: 0, tonnage: 0 }, { id: b.id, name: 'Петро', me: false, workouts: 1, tonnage: 600 }])
    expect((await a.call('GET', `${B}/dashboard?days=30`)).people[1]).toMatchObject({ workouts: 2, tonnage: 1100 })
    const p = await a.call('GET', `${B}/people/${b.id}`)
    expect(p).toMatchObject({ name: 'Петро', me: false, month: { workouts: 2, tonnage: 1100 }, lifts: [{ name: 'Жим лежачи', e1rm: 120 }], post: null })
    expect(p.lifts, 'з підтягувань видно було б вагу тіла').toHaveLength(1)

    const post = { weight_from: 80, weight_to: 82.5, workouts: 9, lifts: [{ name: 'Жим лежачи', from: 110, to: 120 }] }
    const d = await device(a)
    await b.call('PUT', `${B}/month`, post)
    await b.call('PUT', `${B}/month`, { ...post, weight_from: null, weight_to: null })
    expect((await a.call('GET', `${B}/people/${b.id}`)).post).toMatchObject({ weight_to: null, workouts: 9, lifts: post.lifts })
    await until(async () => inbox(d), (l) => l.length > 0)
    await sleep(1200)
    expect(inbox(d), 'виправлення допису не дзвенить удруге').toMatchObject([{ kind: 'month', url: '/app/feed' }])
    for (const bad of [{ ...post, weight_from: null }, { ...post, lifts: 'x' }, { ...post, lifts: [{ name: 'x', from: 0, to: 1e9 }] }, { ...post, weight_from: null, weight_to: null, lifts: [], workouts: 0 }]) expect(await status(b, 'PUT', `${B}/month`, bad)).toBe(400)
    await b.call('DELETE', `${B}/month/latest`)
    expect((await a.call('GET', `${B}/people/${b.id}`)).post).toBeNull()
  })

  it('стрічка: тренування й підсумки друзів, рекорди, сторінки; без ваги тіла й чужих', async () => {
    const [a, b, x] = await Promise.all(['Міша', 'Петро', 'Чужий'].map(person))
    await befriend(a, b)
    const now = Date.now()
    const iso = (t: number) => new Date(t).toISOString()
    const push = (c: Client, table: string, rows: object[]) => c.call('POST', '/api/sync/push', { table, rows })
    const workout = (id: string, d: number, extra = {}) => ({ id, name: `Тр ${id}`, started_at: iso(now - d * day - 3_600_000), finished_at: iso(now - d * day), updated_at: iso(now), deleted_at: null, ...extra })
    const set = (id: string, workout_id: string, exercise_id: string, weight: number, reps: number, d: number, extra = {}) =>
      ({ id, workout_id, workout_exercise_id: 'we', exercise_id, position: 0, weight, reps, is_warmup: false, bodyweight: null, created_at: iso(now - d * day - 1_800_000), updated_at: iso(now), deleted_at: null, ...extra })
    await push(b, 'workouts', [workout('old', 70), workout('w1', 5), workout('w2', 1), workout('open', 0, { finished_at: null }), workout('gone', 0, { deleted_at: iso(now) }), workout('empty', 0), workout('future', -5)])
    await push(b, 'sets', [set('0', 'old', 'bench-press', 60, 5, 70), set('1', 'w1', 'bench-press', 90, 1, 5), set('2', 'w2', 'bench-press', 100, 1, 1), set('3', 'w2', 'bench-press', 40, 10, 1, { is_warmup: true }),
      set('4', 'w2', 'pull-up', 10, 6, 1, { bodyweight: 83.4 }), set('5', 'w2', 'pull-up', 0, 12, 1, { bodyweight: 83.4 }), set('6', 'open', 'bench-press', 200, 1, 0), set('7', 'gone', 'bench-press', 200, 1, 0), set('8', 'future', 'bench-press', 200, 1, -5)])
    await push(x, 'workouts', [workout('w', 0)]); await push(x, 'sets', [set('1', 'w', 'bench-press', 50, 5, 0)])
    await b.call('PUT', `${B}/month`, { weight_from: null, weight_to: null, workouts: 2, lifts: [] })
    const feed = await a.call('GET', `${B}/feed`)
    expect(feed.next).toBeNull()
    expect(feed.items).toMatchObject([
      { kind: 'month', name: 'Петро', me: false, user_id: b.id, data: { workouts: 2, lifts: [], weight_to: null } },
      { kind: 'workout', at: iso(now - day), data: { name: 'Тр w2', minutes: 60, sets: 3, tonnage: 100 } },
      { kind: 'workout', data: { name: 'Тр w1', exercises: [{ name: 'Жим лежачи', record: { from: 70, to: 90 } }] } },
    ])
    expect(feed.items[1].data.exercises).toHaveLength(2)
    expect(feed.items[1].data.exercises).toEqual(expect.arrayContaining([
      { name: 'Жим лежачи', load_type: 'external', sets: 1, weight: 100, reps: 1, record: { from: 90, to: 100 } },
      expect.objectContaining({ load_type: 'bodyweight', sets: 2, weight: 10, reps: 6, record: null }),
    ]))
    expect(JSON.stringify(feed), 'вага тіла не видна').not.toContain('83.4')
    expect((await b.call('GET', `${B}/feed`)).items[0]).toMatchObject({ me: true })
    expect((await b.call('GET', B)).me.posted_at).toBeTruthy()

    await push(a, 'workouts', Array.from({ length: 45 }, (_, i) => workout(`p${i}`, i / 10, { finished_at: iso(now - Math.floor(i / 3) * 60_000) })))
    await push(a, 'sets', Array.from({ length: 45 }, (_, i) => set(`p${i}`, `p${i}`, 'squat', 100, 5, 0)))
    const keys: string[] = []
    let next: string | null = ''
    while (next !== null) { const p: any = await a.call('GET', `${B}/feed${next && `?${new URLSearchParams({ before: next })}`}`); keys.push(...p.items.map((i: any) => i.key)); next = p.next }
    expect([keys.length, new Set(keys).size], 'однаковий час не губить і не дублює події').toEqual([48, 48])
    for (const bad of ['x', '2026-99-99T00:00:00.000Z|w', `${iso(now)}|'`]) expect(await status(a, 'GET', `${B}/feed?${new URLSearchParams({ before: bad })}`), bad).toBe(400)
    await a.call('DELETE', `${B}/${b.id}`)
    expect((await b.call('GET', `${B}/feed`)).items.every((i: any) => i.me)).toBe(true)
  })

  it('кінець місяця: нагадуємо раз і лише тим, кому є що показати й кому', async () => {
    const [a, b, idle, lonely, posted] = await Promise.all(['Міша', 'Петро', 'Лінивий', 'Самотній', 'Швидкий'].map(person))
    await Promise.all([a, b, idle, lonely, posted].map(device))
    await befriend(a, b); await befriend(a, idle); await befriend(a, posted)
    // Далеке майбутнє: справжній воркер ці дати не зачепить
    for (const c of [a, b, lonely, posted]) await owner.query(`insert into workouts (user_id, id, name, started_at, finished_at, updated_at, version) values ($1, 'r', 'Т', '2031-02-10', '2031-02-10', now(), 1)`, [c.id])
    await owner.query(`insert into month_posts (user_id, month, workouts, lifts, created_at) values ($1, '2031-02-01', 1, '[]', '2031-02-27')`, [posted.id])
    const all = [a, b, idle, lonely, posted].map((c) => c.id)
    const take = async (t: string) => (await owner.query('select id from take_month_reminders($1) id', [t])).rows.map((r) => r.id).filter((id) => all.includes(id)).sort()
    const both = [a.id, b.id].sort()
    expect(await take('2031-02-27 19:30+02'), 'ще не останній день').toEqual([])
    expect(await take('2031-02-28 18:30+02'), 'ще не вечір').toEqual([])
    expect(await take('2031-02-28 19:30+02')).toEqual(both)
    expect(await take('2031-02-28 20:30+02'), 'вдруге не дзвенимо').toEqual([])
    expect(await take('2031-03-01 12:00+02')).toEqual([])
    await owner.query('delete from month_reminders where user_id = any($1)', [all])
    expect(await take('2031-03-01 03:00+02'), 'вночі мовчимо').toEqual([])
    expect(await take('2031-03-01 12:00+02'), 'надолужуємо першого числа').toEqual(both)
    expect(await take('2031-03-31 19:30+03'), 'у березні тренувань не було').toEqual([])
    await expect(asApi.query('select take_month_reminders()')).rejects.toThrow(/permission/)
  })

  it('без сесії все закрито; погані імена не проходять', async () => {
    const anon = new Client()
    for (const [m, p] of [['GET', B], ['GET', `${B}/dashboard`], ['GET', `${B}/feed`], ['PUT', '/api/push'], ['POST', `${B}/nearby`], ['PUT', `${B}/gym`]]) expect(await status(anon, m, p, m === 'GET' ? undefined : {}), p).toBe(401)
    const a = await quickUser()
    expect((await a.call('GET', B)).me.name).toBeNull()
    for (const name of ['', 'я', 'x'.repeat(31), '<b>Міша</b>', '...', 5]) expect(await status(a, 'PUT', `${B}/me`, { name }), String(name)).toBe(400)
    await a.call('PUT', `${B}/me`, { name: '  Міша   💪 ' })
    expect((await a.call('GET', B)).me.name).toBe('Міша 💪')
  })

  describe('Google', () => {
    async function login(c: Record<string, unknown>, tamper: { state?: string; noCookie?: boolean } = {}) {
      const start = await fetch(API + '/api/auth/google', { redirect: 'manual' })
      const url = new URL(start.headers.get('location')!)
      challenge = url.searchParams.get('code_challenge')!
      claims = { nonce: url.searchParams.get('nonce'), email_verified: true, ...c }
      const res = await fetch(`${API}/api/auth/google/callback?${new URLSearchParams({ code: 'c', state: tamper.state ?? url.searchParams.get('state')! })}`, { redirect: 'manual', headers: tamper.noCookie ? {} : { cookie: start.headers.getSetCookie()[0].split(';')[0] } })
      const client = new Client()
      client.cookie = res.headers.getSetCookie().find((x) => x.startsWith('sid='))?.split(';')[0] ?? ''
      return { to: decodeURIComponent(res.headers.get('location')!), client }
    }

    it('перший вхід створює акаунт з іменем, другий відкриває той самий', async () => {
      const [email, sub] = [uniqueEmail('google'), randomBytes(8).toString('hex')]
      const first = await login({ sub, email, given_name: 'Міша' })
      expect(first.to).toBe('/app')
      const { user } = await first.client.call('GET', '/api/auth/me')
      expect(user).toMatchObject({ email, password: false })
      expect((await first.client.call('GET', B)).me.name).toBe('Міша')
      const second = await login({ sub, email: uniqueEmail('changed') })
      expect((await second.client.call('GET', '/api/auth/me')).user.id).toBe(user.id)
      expect(await status(new Client(), 'POST', '/api/auth/login', { email, password: PASSWORD }), 'пароля немає').toBe(401)
      expect(await status(second.client, 'POST', '/api/account/delete', { email: 'other@example.com' })).toBe(403)
      expect(await status(second.client, 'POST', '/api/account/delete', { email })).toBe(204)
    })

    it('непідтверджений акаунт із цим email: чужий пароль і сесії перестають діяти', async () => {
      const squatter = await quickUser()
      const email = (await squatter.call('GET', '/api/auth/me')).user.email
      const { client } = await login({ sub: randomBytes(8).toString('hex'), email })
      expect((await client.call('GET', '/api/auth/me')).user).toMatchObject({ id: squatter.id, password: false })
      expect(await status(squatter, 'GET', '/api/auth/me')).toBe(401)
      const verified = await quickUser()
      await owner.query('update users set email_verified = true where id = $1', [verified.id])
      const mail = (await verified.call('GET', '/api/auth/me')).user.email
      expect((await (await login({ sub: randomBytes(8).toString('hex'), email: mail })).client.call('GET', '/api/auth/me')).user, 'підтверджений лишається з паролем').toMatchObject({ id: verified.id, password: true })
      expect(await status(verified, 'GET', '/api/auth/me')).toBe(200)
    })

    it('підробки не проходять', async () => {
      const ok = { sub: 's', email: uniqueEmail('google') }
      for (const [what, c, t] of [['state', ok, { state: 'x' }], ['без cookie', ok, { noCookie: true }], ['nonce', { ...ok, nonce: 'x' }, {}], ['aud', { ...ok, aud: 'other' }, {}], ['iss', { ...ok, iss: 'https://evil.example' }, {}], ['exp', { ...ok, exp: 1 }, {}], ['email', { ...ok, email_verified: false }, {}]] as const) {
        const r = await login(c, t)
        expect([r.to.startsWith('/app#login-error='), r.client.cookie], what).toEqual([true, ''])
      }
    })
  })
})
