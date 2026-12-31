import { execFileSync } from 'node:child_process'
import { beforeEach, describe, expect, it } from 'vitest'
import { owner, PASSWORD, uniqueEmail } from './helpers.ts'

/** Сервер із MAIL=off: docker compose --profile nomail up -d */
const URL_ = process.env.API_NOMAIL_URL
const post = (path: string, body: object, cookie = '') => fetch(URL_ + path, { method: 'POST', headers: { 'content-type': 'application/json', cookie }, body: JSON.stringify(body) })
const sid = (r: Response) => r.headers.getSetCookie()[0]?.split(';')[0] ?? ''

describe.skipIf(!URL_)('сервер без пошти', () => {
  beforeEach(() => owner.query('truncate rate_limits'))

  it('реєстрація одразу впускає і не створює листів', async () => {
    const email = uniqueEmail('nomail')
    expect(await (await fetch(URL_ + '/api/auth/options')).json()).toMatchObject({ mail: false })
    const res = await post('/api/auth/register', { email: email.toUpperCase(), password: PASSWORD })
    expect(await res.json()).toMatchObject({ user: { email } })
    expect((await fetch(URL_ + '/api/auth/me', { headers: { cookie: sid(res) } })).status).toBe(200)
    expect((await post('/api/auth/login', { email, password: PASSWORD })).status).toBe(200)
    expect((await post('/api/auth/password/forgot', { email })).status).toBe(404)
    expect((await owner.query(`select 1 from outbox where kind like 'mail.%' and payload::text like $1`, [`%${email}%`])).rowCount).toBe(0)
  })

  it('зайнятий email: 409, без сесії, пароль не змінюється', async () => {
    const email = uniqueEmail('nomail')
    await post('/api/auth/register', { email, password: PASSWORD })
    const again = await post('/api/auth/register', { email, password: 'attacker-password' })
    expect([again.status, sid(again)]).toEqual([409, ''])
    expect((await post('/api/auth/login', { email, password: 'attacker-password' })).status).toBe(401)
    const both = uniqueEmail('nomail')
    const race = await Promise.all([1, 2, 3].map(() => post('/api/auth/register', { email: both, password: PASSWORD })))
    expect(race.map((r) => r.status).sort(), 'одночасні реєстрації').toEqual([202, 409, 409])
  })

  it('посилання від адміністратора змінює пароль один раз і завершує сесії', async () => {
    const email = uniqueEmail('nomail')
    const old = sid(await post('/api/auth/register', { email, password: PASSWORD }))
    const run = (e: string) => execFileSync('docker', ['compose', '--profile', 'nomail', 'exec', '-T', 'api-nomail', 'node', 'dist/reset-link.js', e], { encoding: 'utf8', stdio: 'pipe' })
    const link = new URL(/http\S+/.exec(run(email))![0])
    const reset = () => fetch(URL_ + link.pathname, { method: 'POST', body: new URLSearchParams({ token: link.searchParams.get('token')!, password: 'brand-new-password' }) })
    expect([(await reset()).status, (await reset()).status]).toEqual([200, 410])
    expect((await fetch(URL_ + '/api/auth/me', { headers: { cookie: old } })).status).toBe(401)
    expect((await post('/api/auth/login', { email, password: 'brand-new-password' })).status).toBe(200)
    expect(() => run('nobody@example.com')).toThrow()
  })

  it('не більше 30 нових акаунтів за годину з однієї адреси', async () => {
    await post('/api/auth/login', {})
    await owner.query(`insert into rate_limits select replace(key, 'ip:', 'register:'), 30, now() + interval '1 hour' from rate_limits where key like 'ip:%'`)
    expect((await post('/api/auth/register', { email: uniqueEmail('nomail'), password: PASSWORD })).status).toBe(429)
  })
})
