import { createHash } from 'node:crypto'
import { ConflictException, Injectable, NotFoundException, UnauthorizedException } from '@nestjs/common'
import type { Request, Response } from 'express'
import { config } from '../common/config.js'
import { Db } from '../common/db.js'
import { enqueue } from '../outbox/enqueue.js'
import { hashPassword, verifyPassword } from './passwords.js'
import { clientKey, RateLimit, tooMany } from './rate-limit.js'
import { hashToken, Sessions } from './session.js'

const emailKey = (prefix: string, email: string) => `${prefix}:${createHash('sha256').update(email).digest('hex')}`

@Injectable()
export class AuthService {
  constructor(private readonly db: Db, private readonly limits: RateLimit, private readonly sessions: Sessions) {}

  /** Відповідь однакова для нового й наявного email: інакше форма видавала б, хто тут зареєстрований. */
  async register(email: string, password: string) {
    const passwordHash = await hashPassword(password)
    if (await this.mailLimited(email)) return
    await this.db.tx(async (tx) => {
      if ((await tx.query('select 1 from users where email = $1', [email])).rowCount) return enqueue(tx, 'mail.exists', { email })
      const { rows } = await tx.query<{ id: string }>('insert into pending_registrations (email, password_hash) values ($1, $2) returning id', [email, passwordHash])
      await enqueue(tx, 'mail.verify', { pendingId: rows[0].id })
    })
  }

  /** Без листів: акаунт діє одразу. Тут форма неминуче видає, що email зайнятий. */
  async registerNow(req: Request, res: Response, email: string, password: string) {
    // Лист більше не стримує масові реєстрації, тому окремий ліміт на адресу; 30, бо зал може бути за одним Wi-Fi
    const wait = await this.limits.hit(`register:${clientKey(req.ip)}`, 30, 3600)
    if (wait) tooMany(res, wait)
    const { rows } = await this.db.pool.query<{ id: string }>('insert into users (email, password_hash) values ($1, $2) on conflict (email) do nothing returning id', [email, await hashPassword(password)])
    if (!rows[0]) throw new ConflictException('Акаунт із таким email уже є. Увійди зі своїм паролем.')
    await this.sessions.create(res, rows[0].id, req.headers['user-agent'])
    return { id: rows[0].id, email }
  }

  async verify(token: string): Promise<boolean> {
    return this.db.tx(async (tx) => {
      const { rows } = await tx.query<{ email: string; password_hash: string }>(
        `select p.email, p.password_hash from email_tokens t join pending_registrations p on p.id = t.pending_id where t.token_hash = $1 and t.expires_at > now()`, [hashToken(token)])
      if (!rows[0]) return false
      const created = await tx.query('insert into users (email, password_hash, email_verified) values ($1, $2, true) on conflict (email) do nothing', [rows[0].email, rows[0].password_hash])
      // Решта заявок на цей email, зокрема чужі, більше не діє
      await tx.query('delete from pending_registrations where email = $1', [rows[0].email])
      return created.rowCount === 1
    })
  }

  async login(req: Request, res: Response, email: string, password: string) {
    const key = emailKey('login', email)
    // Рахуємо спробу до перевірки пароля, щоб паралельні запити не обійшли ліміт
    const wait = await this.limits.hit(key, 5, 15 * 60)
    if (wait) tooMany(res, wait)
    const { rows } = await this.db.pool.query<{ id: string; password_hash: string | null }>('select id, password_hash from users where email = $1', [email])
    if (!(await verifyPassword(password, rows[0]?.password_hash ?? undefined))) {
      throw new UnauthorizedException(`Неправильний email або пароль.${config.mailEnabled ? ' Якщо щойно зареєструвався, спершу підтвердь email за посиланням у листі.' : ''}`)
    }
    await this.limits.clear(key)
    await this.sessions.create(res, rows[0].id, req.headers['user-agent'])
    return { id: rows[0].id, email }
  }

  async forgot(email: string) {
    if (!config.mailEnabled) throw new NotFoundException('Відновлення пароля поки недоступне')
    if (await this.mailLimited(email)) return
    const { rows } = await this.db.pool.query<{ id: string }>('select id from users where email = $1', [email])
    if (rows[0]) await enqueue(this.db.pool, 'mail.reset', { userId: rows[0].id })
  }

  /** Новий пароль завершує всі сесії: якщо акаунт зламали, зловмисник теж виходить. */
  async reset(token: string, password: string): Promise<boolean> {
    const passwordHash = await hashPassword(password)
    const email = await this.db.tx(async (tx) => {
      const { rows } = await tx.query<{ user_id: string }>('delete from email_tokens where token_hash = $1 and user_id is not null and expires_at > now() returning user_id', [hashToken(token)])
      if (!rows[0]) return null
      const id = rows[0].user_id
      const user = await tx.query<{ email: string }>('update users set password_hash = $2 where id = $1 returning email', [id, passwordHash])
      await tx.query('delete from email_tokens where user_id = $1', [id])
      await tx.query('delete from sessions where user_id = $1', [id])
      return user.rows[0].email
    })
    if (email) await this.limits.clear(emailKey('login', email))
    return email !== null
  }

  async checkPassword(userId: string, password: string): Promise<boolean> {
    const { rows } = await this.db.pool.query<{ password_hash: string | null }>('select password_hash from users where id = $1', [userId])
    return verifyPassword(password, rows[0]?.password_hash ?? undefined)
  }
  async hasPassword(userId: string): Promise<boolean> {
    return (await this.db.pool.query('select 1 from users where id = $1 and password_hash is not null', [userId])).rowCount === 1
  }

  /**
   * Адресу підтвердив Google. Якщо акаунт із нею створено за паролем без підтвердження, його міг зайняти хтось чужий:
   * тоді старий пароль і всі сесії перестають діяти.
   */
  async googleLogin(req: Request, res: Response, g: { sub: string; email: string; name: string | null }) {
    const id = await this.db.tx(async (tx) => {
      const known = await tx.query<{ id: string }>('select id from users where google_sub = $1', [g.sub])
      if (known.rows[0]) return known.rows[0].id
      const { rows } = await tx.query<{ id: string }>(
        `insert into users (email, email_verified, google_sub, name) values ($1, true, $2, $3) on conflict (email) do nothing returning id`, [g.email, g.sub, g.name])
      if (rows[0]) return rows[0].id
      const { rows: [old] } = await tx.query<{ id: string; email_verified: boolean; google_sub: string | null }>('select id, email_verified, google_sub from users where email = $1 for update', [g.email])
      if (old.google_sub) throw new ConflictException('Цей email уже пов’язано з іншим акаунтом Google')
      if (!old.email_verified) await tx.query('delete from sessions where user_id = $1', [old.id])
      await tx.query('update users set google_sub = $2, email_verified = true, password_hash = case when email_verified then password_hash end, name = coalesce(name, $3) where id = $1', [old.id, g.sub, g.name])
      return old.id
    })
    await this.sessions.create(res, id, req.headers['user-agent'])
  }

  /** Не даємо засипати чужу скриньку листами */
  private mailLimited = async (email: string) => (await this.limits.hit(emailKey('mail', email), 5, 3600)) > 0
}
