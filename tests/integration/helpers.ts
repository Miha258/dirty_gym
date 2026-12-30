import { createHash, randomBytes } from 'node:crypto'
import pg from 'pg'
import type { Remote, RemoteRow } from '../../src/sync/engine.ts'

/** Локальний стек: docker compose up. Тести створюють і видаляють акаунти, тому лише для нього. */
export const API = process.env.API_TEST_URL
const MAIL = process.env.MAIL_TEST_URL ?? 'http://localhost:8025'
const DB = (user: string, password: string) => `postgres://${user}:${password}@localhost:54329/gym`
export const owner = new pg.Pool({ connectionString: DB('gym_owner', 'local-owner'), max: 4, allowExitOnIdle: true })
export const asApi = new pg.Pool({ connectionString: DB('gym_api', 'local-api'), max: 2 })
export const PASSWORD = 'test-password-1'
export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
export const uniqueEmail = (name = 'user') => `${name}-${randomBytes(6).toString('hex')}@example.com`

export class Client {
  cookie = ''
  id = ''
  async raw(method: string, path: string, body?: unknown, headers: Record<string, string> = {}) {
    const res = await fetch(API + path, { method, headers: { ...(body === undefined ? {} : { 'content-type': 'application/json' }), cookie: this.cookie, ...headers }, body: body === undefined ? undefined : JSON.stringify(body) })
    const set = res.headers.getSetCookie()[0]
    if (set) this.cookie = set.split(';')[0]
    return res
  }
  async call<T = any>(method: string, path: string, body?: unknown): Promise<T> {
    const res = await this.raw(method, path, body)
    if (!res.ok) throw new Error(`${res.status} ${await res.text()}`)
    return (res.status === 204 ? undefined : await res.json()) as T
  }
  get remote(): Remote {
    return {
      upsert: async (table, rows) => { await this.call('POST', '/api/sync/push', { table, rows }) },
      pull: async (table, since, limit) => (await this.call<{ rows: RemoteRow[] }>('GET', `/api/sync/pull?${new URLSearchParams({ table, limit: String(limit), ...(since ? { since } : {}) })}`)).rows,
    }
  }
}
/** Акаунт одразу в базі, без листа й без дорогого хешу */
export async function quickUser(): Promise<Client> {
  const c = new Client()
  const token = randomBytes(32).toString('base64url')
  const { rows } = await owner.query(`insert into users (email, password_hash) values ($1, 'x') returning id`, [uniqueEmail()])
  c.id = rows[0].id
  await owner.query(`insert into sessions (user_id, token_hash, expires_at) values ($1, $2, now() + interval '1 day')`, [c.id, createHash('sha256').update(token).digest()])
  c.cookie = `sid=${token}`
  return c
}
/** Останній лист на адресу; чекає, поки його надішле воркер */
export async function mailTo(email: string, count = 1): Promise<{ subject: string; text: string; link: string }> {
  for (let i = 0; i < 80; i++) {
    const found = (await (await fetch(`${MAIL}/api/v1/search?query=${encodeURIComponent(`to:"${email}"`)}`)).json()) as { messages: { ID: string }[] }
    if (found.messages.length >= count) {
      const m = (await (await fetch(`${MAIL}/api/v1/message/${found.messages[0].ID}`)).json()) as { Subject: string; Text: string }
      return { subject: m.Subject, text: m.Text, link: /https?:\S+token=\S+/.exec(m.Text)?.[0] ?? '' }
    }
    await sleep(100)
  }
  throw new Error(`Лист для ${email} не прийшов`)
}
export const postForm = (link: string, fields: Record<string, string> = {}) => {
  const u = new URL(link)
  return fetch(API + u.pathname, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ token: u.searchParams.get('token')!, ...fields }) })
}
export async function until<T>(fn: () => Promise<T>, ok: (v: T) => boolean, ms = 8000): Promise<T> {
  const end = Date.now() + ms
  for (;;) {
    const v = await fn()
    if (ok(v) || Date.now() > end) return v
    await sleep(100)
  }
}
