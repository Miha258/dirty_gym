import { Body, Controller, Delete, HttpCode, Put, UseGuards } from '@nestjs/common'
import { type AuthUser, CurrentUser, SessionGuard } from '../auth/session.js'
import { config } from '../common/config.js'
import { Db } from '../common/db.js'
import * as v from '../common/validate.js'

/** Адресу надсилає клієнт, а запит на неї робить сервер, тому дозволені лише push-сервіси браузерів. */
const HOSTS = /^(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|([\w-]+\.)*push\.apple\.com|[\w-]+\.notify\.windows\.com)$/
function endpoint(x: unknown): string {
  const s = v.text(x, 'endpoint', 1000)
  const u = URL.canParse(s) ? new URL(s) : v.bad('Некоректне поле endpoint')
  const ok = (u.protocol === 'https:' && !u.port && HOSTS.test(u.hostname)) || (config.pushTestHost !== '' && u.host === config.pushTestHost)
  return ok ? u.href : v.bad('Невідомий push-сервіс')
}
const key = (x: unknown, name: string, bytes: number) => (typeof x === 'string' && Buffer.from(x, 'base64url').length === bytes ? x : v.bad(`Некоректне поле ${name}`))

@Controller('api/push')
@UseGuards(SessionGuard)
export class PushController {
  constructor(private readonly db: Db) {}

  @Put()
  @HttpCode(204)
  async subscribe(@CurrentUser() user: AuthUser, @Body() body: unknown) {
    const b = v.object(body)
    const keys = v.object(b.keys)
    await this.db.pool.query(
      `insert into push_subscriptions (endpoint, user_id, session_id, p256dh, auth) values ($1, $2, $3, $4, $5)
       on conflict (endpoint) do update set user_id = excluded.user_id, session_id = excluded.session_id, p256dh = excluded.p256dh, auth = excluded.auth`,
      [endpoint(b.endpoint), user.id, user.sessionId, key(keys.p256dh, 'p256dh', 65), key(keys.auth, 'auth', 16)])
    // Браузер міг видати новий endpoint, старий цієї ж сесії вже зайвий
    await this.db.pool.query('delete from push_subscriptions where session_id = $1 and endpoint <> $2', [user.sessionId, endpoint(b.endpoint)])
  }

  @Delete()
  @HttpCode(204)
  async unsubscribe(@CurrentUser() user: AuthUser) {
    await this.db.pool.query('delete from push_subscriptions where session_id = $1', [user.sessionId])
  }
}
