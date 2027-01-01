import { createDecipheriv, createECDH, createHash, createHmac, randomBytes, randomUUID, type ECDH } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { createServer, request, type Server } from 'node:http'
import { AwsClient } from 'aws4fetch'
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

    // Закінчив: братва дізнається, скільки тривало тренування. Коротке й повторне — тиша.
    await a.call('PUT', `${B}/gym`, { here: false, minutes: 72 })
    await a.call('PUT', `${B}/gym`, { here: false, minutes: 72 })
    await until(async () => got.length, (n) => n >= 4)
    await a.call('PUT', `${B}/gym`, { here: true })
    await a.call('PUT', `${B}/gym`, { here: false, minutes: 4 })
    await sleep(1200)
    expect([inbox(db).length, inbox(dc).length, inbox(dx).length]).toEqual([2, 2, 0])
    expect(inbox(db)[1]).toMatchObject({ title: 'Міша: тренування завершено', body: '1 год 12 хв у залі' })
    expect(await status(a, 'PUT', `${B}/gym`, { here: false, minutes: 'довго' })).toBe(400)
  }, 15_000)

  it('місце на карті: лише братві, лише поки людина в залі', async () => {
    const [a, b, x] = await Promise.all(['Міша', 'Петро', 'Чужий'].map(person))
    await befriend(a, b)
    await x.call('POST', `${B}/requests`, { code: (await a.call('GET', B)).me.code })
    const kept = async () => (await owner.query('select 1 from gym_places where user_id = $1', [a.id])).rowCount
    const seen = async () => (await b.call('GET', B)).bros[0].place
    await a.call('PUT', `${B}/gym/place`, { lat: 50.123456, lon: 30.654321 })
    expect(await kept(), 'поза залом не зберігаємо').toBe(0)
    await a.call('PUT', `${B}/gym`, { here: true })
    expect(await seen()).toBeNull()
    await a.call('PUT', `${B}/gym/place`, { lat: 50.123456, lon: 30.654321 })
    expect(await seen()).toEqual({ lat: 50.1235, lon: 30.6543 })
    expect((await x.call('GET', B)).outgoing[0].place, 'заявка ще не дружба').toBeNull()
    await a.call('DELETE', `${B}/gym/place`)
    expect(await seen()).toBeNull()
    await a.call('PUT', `${B}/gym/place`, { lat: 50, lon: 30 })
    await a.call('PUT', `${B}/gym`, { here: false })
    expect(await kept()).toBe(0)
    for (const bad of [{ lat: 91, lon: 0 }, { lat: 'x', lon: 0 }, {}]) expect(await status(a, 'PUT', `${B}/gym/place`, bad)).toBe(400)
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
    expect(inbox(d), 'виправлення допису не дзвенить удруге').toMatchObject([{ kind: 'month', url: `/app/feed?person=${b.id}` }])
    for (const bad of [{ ...post, weight_from: null }, { ...post, lifts: 'x' }, { ...post, lifts: [{ name: 'x', from: 0, to: 1e9 }] }, { ...post, weight_from: null, weight_to: null, lifts: [], workouts: 0 }]) expect(await status(b, 'PUT', `${B}/month`, bad)).toBe(400)
    // Досить одного показника; решта лишається прихованою
    const only = { weight_from: null, weight_to: null, workouts: null, tonnage: 12_400, sets: null, lifts: [] }
    await b.call('PUT', `${B}/month`, only)
    expect((await a.call('GET', `${B}/people/${b.id}`)).post).toMatchObject(only)
    expect(await status(b, 'PUT', `${B}/month`, { ...only, tonnage: null })).toBe(400)
    await b.call('DELETE', `${B}/month/latest`)
    expect((await a.call('GET', `${B}/people/${b.id}`)).post).toBeNull()
  })

  const JPEG = `data:image/jpeg;base64,${Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 0xff, 0xd9]).toString('base64')}`
  const D = '/api/dirt'
  const post = async (c: Client, name: string, author_score?: number): Promise<string> => (await c.call('POST', D, { id: randomUUID(), name, photo: JPEG, author_score })).id

  it('онлайн: лише для друзів і лише поки додаток на екрані', async () => {
    const [a, b, x] = await Promise.all(['Міша', 'Петро', 'Чужий'].map(person))
    await a.call('POST', `${B}/requests`, { code: (await b.call('GET', B)).me.code })
    await a.call('GET', `${B}?here=1`)
    const [asked] = (await b.call('GET', B)).incoming
    expect([asked.online, asked.seen_at], 'заявка ще не дружба').toEqual([false, null])
    await b.call('POST', `${B}/requests/${a.id}/accept`, {})
    const seen = async () => { const { online, seen_at } = (await b.call('GET', B)).bros[0]; return { online, seen_at } }
    expect(await seen()).toEqual({ online: true, seen_at: expect.any(String) })
    expect(await b.call('GET', `${B}/people/${a.id}`)).toMatchObject({ online: true })
    // b питав стан у фоні: заходом це не рахується
    expect((await a.call('GET', B)).bros[0]).toMatchObject({ online: false, seen_at: null })
    await owner.query(`update users set last_seen_at = '2026-12-31T10:00:00Z' where id = $1`, [a.id])
    await a.call('GET', B)
    expect(await seen()).toEqual({ online: false, seen_at: '2026-12-31T10:00:00.000Z' })
    await a.call('GET', `${B}?here=1`)
    expect((await seen()).online).toBe(true)
    expect(await status(x, 'GET', `${B}/people/${a.id}`)).toBe(404)
  })

  it('профіль: фото й опис бачать друзі й ті, кому людина надіслала заявку', async () => {
    const [a, b, x] = await Promise.all(['Міша', 'Петро', 'Чужий'].map(person))
    await a.call('PUT', `${B}/me`, { name: 'Міша', bio: '  Жим \n 100 \u0000 ', avatar: JPEG })
    const { me } = await a.call('GET', B)
    expect(me).toMatchObject({ id: a.id, bio: 'Жим 100', avatar: expect.stringMatching(/^[\da-f]{8}$/) })
    const photo = (u: Client) => status(u, 'GET', `${B}/people/${a.id}/avatar`)
    expect([await photo(a), await photo(b), await photo(x)]).toEqual([200, 404, 404])
    expect(await status(x, 'GET', `${B}/people/${x.id}/avatar`), 'без фото').toBe(404)
    // Хто лише надіслав заявку мені, мого профілю ще не бачить; а я його бачу
    await a.call('POST', `${B}/requests`, { code: (await b.call('GET', B)).me.code })
    expect((await b.call('GET', B)).incoming).toMatchObject([{ name: 'Міша', bio: 'Жим 100', avatar: me.avatar }])
    expect((await a.call('GET', B)).outgoing).toMatchObject([{ name: 'Петро', bio: null, avatar: null }])
    await b.call('PUT', `${B}/me`, { name: 'Петро', avatar: JPEG })
    expect(await photo(b)).toBe(200)
    expect(await status(a, 'GET', `${B}/people/${b.id}/avatar`), 'заявку ще не прийнято').toBe(404)
    await b.call('POST', `${B}/requests/${a.id}/accept`, {})
    expect(await status(a, 'GET', `${B}/people/${b.id}/avatar`)).toBe(200)
    expect((await b.call('GET', B)).bros).toMatchObject([{ bio: 'Жим 100', avatar: me.avatar }])
    expect(await b.call('GET', `${B}/people/${a.id}`)).toMatchObject({ bio: 'Жим 100', avatar: me.avatar })
    expect((await a.call('GET', '/api/account/export')).account).toMatchObject({ bio: 'Жим 100', avatar: `/api/bros/people/${a.id}/avatar` })
    // Старий додаток надсилає лише ім'я: решта лишається
    await a.call('PUT', `${B}/me`, { name: 'Михайло' })
    expect((await a.call('GET', B)).me).toMatchObject({ name: 'Михайло', bio: 'Жим 100', avatar: me.avatar })
    for (const bad of [{ bio: 'а'.repeat(161) }, { bio: 5 }, { avatar: 'data:image/png;base64,AAAA' }, { avatar: 1 }]) expect(await status(a, 'PUT', `${B}/me`, { name: 'Міша', ...bad }), JSON.stringify(bad).slice(0, 40)).toBe(400)
    // Замінений файл одразу стає в чергу на видалення, новий лишається
    const key = async () => (await owner.query('select avatar_key from users where id = $1', [a.id])).rows[0].avatar_key as string | null
    const due = async (k: string) => (await owner.query('select 1 from outbox where dedupe_key = $1 and run_at > now()', [`photo:${k}`])).rowCount
    const old = (await key())!
    await a.call('PUT', `${B}/me`, { name: 'Міша', avatar: JPEG })
    const next = (await key())!
    expect([next === old, await due(old), await due(next)]).toEqual([false, 0, 1])
    // Воркер не чіпає файл, на який ще посилається профіль
    await owner.query('update outbox set run_at = now() where dedupe_key = $1', [`photo:${next}`])
    await until(async () => (await owner.query('select 1 from outbox where dedupe_key = $1', [`photo:${next}`])).rowCount, (n) => n === 0)
    expect(await photo(a)).toBe(200)
    await a.call('PUT', `${B}/me`, { name: 'Міша', bio: '', avatar: null })
    expect((await a.call('GET', B)).me).toMatchObject({ bio: null, avatar: null })
    expect(await photo(a)).toBe(404)
    await a.call('DELETE', `${B}/${b.id}`)
    expect(await status(a, 'GET', `${B}/people/${b.id}/avatar`), 'більше не друзі').toBe(404)
  })

  it('грязнульки: бачить братва, кожен оцінює раз, автор своє не оцінює', async () => {
    const [a, b, c, x] = await Promise.all(['Міша', 'Петро', 'Оля', 'Чужий'].map(person))
    await befriend(a, b); await befriend(a, c)
    const id = await post(a, 'Тако', 10)
    const mine = async (u: Client) => (await u.call('GET', D)).posts
    expect(await mine(a)).toMatchObject([{ id, name: 'Тако', author: 'Міша', mine: true, votes: 0, average: 0, author_score: 10, my_score: null }])
    const own = await a.raw('PUT', `${D}/${id}/score`, { score: 10 })
    expect([own.status, await own.text()]).toEqual([403, expect.stringContaining('оцінюють інші')])
    // Скільки не тисни, голос один, і діє останній
    for (const score of [1, 2, 9]) await b.call('PUT', `${D}/${id}/score`, { score })
    await Promise.all(Array.from({ length: 5 }, () => c.call('PUT', `${D}/${id}/score`, { score: 6 })))
    expect(await mine(b)).toMatchObject([{ mine: false, votes: 2, average: 7.5, author_score: 10, my_score: 9 }])
    expect(await mine(a)).toMatchObject([{ votes: 2, average: 7.5, my_score: null }])
    for (const score of [11, -1, 5.5, '5', null]) expect(await status(b, 'PUT', `${D}/${id}/score`, { score }), String(score)).toBe(400)
    const photo = await b.raw('GET', `${D}/${id}/photo`)
    expect([photo.status, photo.headers.get('content-type')]).toEqual([200, 'image/jpeg'])
    // Чужий і друг друга не бачать нічого
    expect(await mine(x)).toEqual([])
    const other = await post(b, 'Гиря')
    expect((await mine(c)).map((p: any) => p.id), 'Оля не дружить із Петром').toEqual([id])
    for (const [m, p] of [['GET', `${other}/photo`], ['PUT', `${other}/score`], ['DELETE', other]]) for (const u of [x, c]) expect(await status(u, m, `${D}/${p}`, m === 'PUT' ? { score: 0 } : undefined), `${m} ${p}`).toBe(404)
    expect(await status(b, 'DELETE', `${D}/${id}`)).toBe(403)
    expect((await b.call('GET', '/api/account/export')).account).toMatchObject({ dirt_posts: [{ name: 'Гиря', author_score: null }], dirt_scores: [{ post: 'Тако', score: 9 }] })
    // Більше не друзі: фото зникає
    await a.call('DELETE', `${B}/${b.id}`)
    expect(await status(b, 'GET', `${D}/${id}/photo`)).toBe(404)
    await a.call('DELETE', `${D}/${id}`)
    expect(await mine(a)).toEqual([])
  })

  it('грязнульки: коментар лише до своєї оцінки, бачать усі, хто бачить фото', async () => {
    const [a, b, c, x] = await Promise.all(['Міша', 'Петро', 'Оля', 'Чужий'].map(person))
    await befriend(a, b); await befriend(a, c)
    const add = (over: object) => a.raw('POST', D, { id: randomUUID(), name: 'Тако', photo: JPEG, ...over })
    expect((await add({ author_comment: 'без оцінки' })).status).toBe(400)
    const { id } = await (await add({ author_score: 10, author_comment: ' Соус\n тече\u0000 ' })).json() as { id: string }
    const rate = (u: Client, score: number, comment?: unknown) => status(u, 'PUT', `${D}/${id}/score`, { score, comment })
    expect(await rate(b, 4, 'Мало м’яса')).toBe(204)
    expect(await rate(c, 7, '<b>Норм</b>')).toBe(204)
    const seen = async (u: Client) => (await u.call('GET', D)).posts[0]
    const [petro, olya] = [{ name: 'Петро', score: 4, comment: 'Мало м’яса' }, { name: 'Оля', score: 7, comment: '<b>Норм</b>' }]
    expect(await seen(a)).toMatchObject({ author_comment: 'Соус тече', votes: 2, average: 5.5, comments: [{ ...olya, me: false }, { ...petro, me: false }] })
    expect((await seen(b)).comments).toEqual([{ ...olya, me: false }, { ...petro, me: true }])
    expect((await b.call('GET', `${B}/feed?photos=1`)).items[0].data).toMatchObject({ author_comment: 'Соус тече', votes: 2, comments: [{ me: false }, { me: true }] })
    // Нова оцінка замінює й коментар, порожній його прибирає
    await rate(b, 9, 'Розкуштував')
    expect((await seen(a)).comments).toMatchObject([{ name: 'Петро', score: 9, comment: 'Розкуштував' }, { name: 'Оля' }])
    await rate(b, 9, '  ')
    expect(await seen(a)).toMatchObject({ votes: 2, comments: [{ name: 'Оля' }] })
    for (const bad of ['x'.repeat(201), 5, {}]) expect(await rate(b, 1, bad), String(bad)).toBe(400)
    expect(await rate(b, 9, 'x'.repeat(200))).toBe(204)
    expect(await rate(a, 9, 'сам собі')).toBe(403)
    expect(await rate(x, 9, 'чужий')).toBe(404)
    expect((await c.call('GET', '/api/account/export')).account.dirt_scores).toEqual([{ post: 'Тако', score: 7, comment: '<b>Норм</b>' }])
  })

  it('грязнульки: відео вантажиться потоком, грає частинами, бачить лише братва, зникає разом із постом', async () => {
    const [a, b, x] = await Promise.all(['Міша', 'Петро', 'Чужий'].map(person))
    await befriend(a, b)
    const clip = readFileSync('tests/fixtures/clip.mov')
    const upload = (u: Client, body: Buffer) => fetch(`${API}${D}/videos`, { method: 'POST', headers: { cookie: u.cookie, 'content-type': 'video/mp4' }, body: new Uint8Array(body) })
    const { key } = await (await upload(a, clip)).json() as { key: string }
    const add = (u: Client, video: unknown, id: string = randomUUID()) => u.raw('POST', D, { id, name: 'Рух', photo: JPEG, video })
    const id = randomUUID()
    expect((await add(a, key, id)).status).toBe(200)
    expect((await add(a, key, id)).status, 'повтор').toBe(200)
    expect((await add(b, key)).status, 'те саме відео вдруге').toBe(409)
    for (const bad of ['x', 5, `${randomUUID()}.mp4`, `../${key}`, key.replace('mp4', 'jpg')]) expect((await add(a, bad)).status, String(bad)).toBe(400)
    expect((await b.call('GET', D)).posts).toMatchObject([{ id, video: true }])
    expect((await b.call('GET', `${B}/feed?photos=1`)).items[0].data).toMatchObject({ id, video: true })
    const plain = await post(a, 'Фото')
    expect((await a.call('GET', D)).posts.find((p: any) => p.id === plain).video).toBe(false)
    expect(await status(a, 'GET', `${D}/${plain}/video`)).toBe(404)

    const watch = (u: Client, range?: string) => u.raw('GET', `${D}/${id}/video`, undefined, range ? { range } : {})
    const all = await watch(b)
    expect([all.status, all.headers.get('content-type'), all.headers.get('accept-ranges'), all.headers.get('content-length')]).toEqual([200, 'video/mp4', 'bytes', String(clip.length)])
    expect(Buffer.from(await all.arrayBuffer()).equals(clip)).toBe(true)
    const part = await watch(b, 'bytes=0-1')
    expect([part.status, part.headers.get('content-range')]).toEqual([206, `bytes 0-1/${clip.length}`])
    expect(Buffer.from(await part.arrayBuffer()).equals(clip.subarray(0, 2))).toBe(true)
    expect(Buffer.from(await (await watch(b, 'bytes=16000-')).arrayBuffer()).equals(clip.subarray(16000))).toBe(true)
    expect((await watch(b, `bytes=${clip.length + 5}-`)).status).toBe(416)
    expect((await watch(x)).status).toBe(404)
    expect((await a.call('GET', '/api/account/export')).account.dirt_posts[0]).toMatchObject({ name: 'Рух', video: `/api/dirt/${id}/video` })

    // Завантажене, та не опубліковане, прибирає воркер; опубліковане лишається
    const lost = (await (await upload(a, clip)).json() as { key: string }).key
    const s3 = new AwsClient({ accessKeyId: 'local-key', secretAccessKey: 'local-secret', service: 's3', region: 'us-east-1' })
    const file = async (k: string) => (await s3.fetch(`http://localhost:39000/photos/${k}`)).status
    const jobs = async () => (await owner.query('select 1 from outbox where dedupe_key = any($1)', [[`photo:${key}`, `photo:${lost}`]])).rowCount
    await owner.query('update outbox set run_at = now() where dedupe_key = any($1)', [[`photo:${key}`, `photo:${lost}`]])
    await until(jobs, (n) => !n)
    expect([await file(key), await file(lost)]).toEqual([200, 404])
    await a.call('DELETE', `${D}/${id}`)
    await until(jobs, (n) => !n)
    expect(await file(key)).toBe(404)
  })

  it('грязнульки: відео не того типу, завелике чи двадцять перше не проходить', async () => {
    const a = await person('Міша')
    const send = (body: Buffer, headers: Record<string, string> = {}) => fetch(`${API}${D}/videos`, { method: 'POST', headers: { cookie: a.cookie, 'content-type': 'video/mp4', ...headers }, body: new Uint8Array(body) })
    expect((await send(Buffer.alloc(5000, '<svg onload=alert(1)>'))).status).toBe(400)
    expect((await send(Buffer.alloc(10))).status).toBe(400)
    expect((await send(Buffer.alloc(5000), { cookie: '' })).status).toBe(401)
    // Лише заголовок: сервер має відмовити, не чекаючи на саме відео
    const huge = await new Promise<number>((ok, fail) => { const r = request(`${API}${D}/videos`, { method: 'POST', headers: { cookie: a.cookie, 'content-type': 'video/mp4', 'content-length': 100_000_001 } }, (res) => { ok(res.statusCode!); r.destroy() }); r.on('error', fail); r.flushHeaders() })
    expect(huge).toBe(413)
    // Обрив посеред завантаження нічого не ламає
    await new Promise<void>((ok) => { const r = request(`${API}${D}/videos`, { method: 'POST', headers: { cookie: a.cookie, 'content-type': 'video/mp4', 'content-length': 1_000_000 } }); r.on('error', () => ok()); r.write(readFileSync('tests/fixtures/clip.mov')); setTimeout(() => r.destroy(new Error('обрив')), 300) })
    const { key } = await (await send(readFileSync('tests/fixtures/clip.mov'))).json() as { key: string }
    await owner.query(`insert into dirt_posts (id, user_id, name, photo_key, video_key) select gen_random_uuid(), $1, 'x', gen_random_uuid(), gen_random_uuid() from generate_series(1, 20)`, [a.id])
    expect(await status(a, 'POST', D, { id: randomUUID(), name: 'Х', photo: JPEG, video: key })).toBe(409)
    expect((await send(readFileSync('tests/fixtures/clip.mov'))).status).toBe(409)
  })

  it('грязнульки: повтор не дублює, погане відхиляється, файл зникає разом із постом', async () => {
    const a = await person('Міша')
    const id = randomUUID()
    const again = await Promise.all(Array.from({ length: 4 }, () => a.raw('POST', D, { id, name: 'Х', photo: JPEG })))
    expect(again.map((r) => r.status)).toEqual([200, 200, 200, 200])
    expect((await a.call('GET', D)).posts).toHaveLength(1)
    expect(await status(await person('Петро'), 'POST', D, { id, name: 'Х', photo: JPEG }), 'чужий id').toBe(409)
    for (const bad of [{ id: 'x' }, { name: ' ' }, { name: 'x'.repeat(61) }, { photo: 'https://example.com/a.jpg' }, { author_score: 11 }, { author_score: '5' },
      { photo: JPEG.replace('jpeg', 'svg+xml') }, { photo: `data:image/jpeg;base64,${Buffer.from('<svg onload=alert(1)>').toString('base64')}` }, { photo: JPEG.replace(/=*$/, '') + 'A'.repeat(600_000) }]) expect(await status(a, 'POST', D, { id: randomUUID(), name: 'Х', photo: JPEG, ...bad })).toBe(400)
    const key = (await owner.query('select photo_key from dirt_posts where id = $1', [id])).rows[0].photo_key
    const s3 = new AwsClient({ accessKeyId: 'local-key', secretAccessKey: 'local-secret', service: 's3', region: 'us-east-1' })
    const file = async () => (await s3.fetch(`http://localhost:39000/photos/${key}`)).status
    const job = async () => (await owner.query('select 1 from outbox where dedupe_key = $1', [`photo:${key}`])).rowCount
    // Настав час прибирання, але фото ще потрібне
    await owner.query('update outbox set run_at = now() where dedupe_key = $1', [`photo:${key}`])
    await until(job, (n) => !n)
    expect(await file()).toBe(200)
    await a.call('DELETE', `${D}/${id}`)
    await until(job, (n) => !n)
    expect(await file()).toBe(404)
    await owner.query('insert into dirt_posts (id, user_id, name, photo_key) select gen_random_uuid(), $1, $2, gen_random_uuid() from generate_series(1, 99)', [a.id, 'x'])
    const last = await Promise.all(Array.from({ length: 3 }, () => a.raw('POST', D, { id: randomUUID(), name: 'Х', photo: JPEG })))
    expect(last.map((r) => r.status).sort(), 'до 100 фото').toEqual([200, 409, 409])
  })

  it('стрічка: грязнульки й підсумки місяця від себе та друзів, без тренувань; сторінки', async () => {
    const [a, b, x] = await Promise.all(['Міша', 'Петро', 'Чужий'].map(person))
    await befriend(a, b)
    const at = new Date().toISOString()
    await b.call('POST', '/api/sync/push', { table: 'workouts', rows: [{ id: 'w', name: 'Спина', started_at: at, finished_at: at, updated_at: at, deleted_at: null }] })
    await b.call('POST', '/api/sync/push', { table: 'sets', rows: [{ id: 's', workout_id: 'w', workout_exercise_id: 'e', exercise_id: 'squat', position: 0, weight: 100, reps: 5, is_warmup: false, bodyweight: null, created_at: at, updated_at: at, deleted_at: null }] })
    await b.call('PUT', `${B}/month`, { weight_from: null, weight_to: null, workouts: 2, lifts: [] })
    const id = await post(b, 'Тако')
    await post(x, 'Чуже')
    await a.call('PUT', `${D}/${id}/score`, { score: 8 })
    const feed = await a.call('GET', `${B}/feed?photos=1`)
    expect(feed.next).toBeNull()
    expect(feed.items).toHaveLength(2)
    expect(feed.items).toMatchObject([
      { kind: 'photo', name: 'Петро', me: false, user_id: b.id, data: { id, name: 'Тако', votes: 1, average: 8, author_score: null, my_score: 8 } },
      { kind: 'month', name: 'Петро', data: { workouts: 2, tonnage: null, sets: null, lifts: [], weight_to: null } },
    ])
    expect((await a.call('GET', `${B}/feed`)).items.map((i: any) => i.kind), 'стара версія додатка фото не знає').toEqual(['month'])
    expect((await b.call('GET', `${B}/feed?photos=1`)).items[0]).toMatchObject({ me: true, data: { my_score: null } })
    expect((await b.call('GET', B)).me.posted_at).toBeTruthy()

    await owner.query(`insert into dirt_posts (id, user_id, name, photo_key, created_at) select gen_random_uuid(), $1, 'n', gen_random_uuid(), now() - make_interval(mins => i / 3) from generate_series(1, 45) i`, [a.id])
    const keys: string[] = []
    let next: string | null = ''
    while (next !== null) { const p: any = await a.call('GET', `${B}/feed?${new URLSearchParams({ photos: '1', ...(next && { before: next }) })}`); keys.push(...p.items.map((i: any) => i.key)); next = p.next }
    expect([keys.length, new Set(keys).size], 'однаковий час не губить і не дублює події').toEqual([47, 47])
    for (const bad of ['x', '2026-99-99T00:00:00.000Z|w', `${at}|'`]) expect(await status(a, 'GET', `${B}/feed?${new URLSearchParams({ before: bad })}`), bad).toBe(400)
    await a.call('DELETE', `${B}/${b.id}`)
    expect((await b.call('GET', `${B}/feed?photos=1`)).items.every((i: any) => i.me)).toBe(true)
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
    for (const [m, p] of [['GET', B], ['GET', `${B}/dashboard`], ['GET', `${B}/feed`], ['GET', D], ['POST', D], ['PUT', '/api/push'], ['POST', `${B}/nearby`], ['PUT', `${B}/gym`]]) expect(await status(anon, m, p, m === 'GET' ? undefined : {}), p).toBe(401)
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
