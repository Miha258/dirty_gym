import { type CanActivate, type ExecutionContext, HttpException, Injectable } from '@nestjs/common'
import type { Request, Response } from 'express'
import { Db } from '../common/db.js'

/** Лічильники в PostgreSQL: спільні для всіх подів, без окремого Valkey. */
@Injectable()
export class RateLimit {
  constructor(private readonly db: Db) {}

  /** Повертає 0, якщо ліміт не вичерпано, інакше кількість секунд до скидання. */
  async hit(key: string, limit: number, windowSeconds: number): Promise<number> {
    const { rows } = await this.db.pool.query<{ count: number; wait: number }>(
      `insert into rate_limits as r (key, count, resets_at) values ($1, 1, now() + make_interval(secs => $2))
       on conflict (key) do update set
         count = case when r.resets_at <= now() then 1 else r.count + 1 end,
         resets_at = case when r.resets_at <= now() then excluded.resets_at else r.resets_at end
       returning count, ceil(extract(epoch from resets_at - now()))::int as wait`,
      [key, windowSeconds],
    )
    return rows[0].count > limit ? Math.max(1, rows[0].wait) : 0
  }
  async clear(key: string) {
    await this.db.pool.query('delete from rate_limits where key = $1', [key])
  }
}

/** Для IPv6 рахуємо всю мережу /64: стільки адрес має один клієнт. */
export function clientKey(ip = ''): string {
  const v4 = ip.replace(/^::ffff:/, '')
  if (!v4.includes(':')) return v4
  const [head, tail] = v4.split('::')
  const left = head ? head.split(':') : []
  const right = tail ? tail.split(':') : []
  const full = tail === undefined ? left : [...left, ...Array<string>(Math.max(0, 8 - left.length - right.length)).fill('0'), ...right]
  return full.slice(0, 4).map((g) => g.replace(/^0+(?=.)/, '')).join(':')
}

export function tooMany(res: Response, seconds: number): never {
  res.set('Retry-After', String(seconds))
  throw new HttpException(`Забагато спроб. Спробуй за ${Math.ceil(seconds / 60)} хв.`, 429)
}

@Injectable()
export class AuthIpLimit implements CanActivate {
  constructor(private readonly limits: RateLimit) {}
  async canActivate(ctx: ExecutionContext) {
    const http = ctx.switchToHttp()
    const wait = await this.limits.hit(`ip:${clientKey(http.getRequest<Request>().ip)}`, 20, 60)
    if (wait) tooMany(http.getResponse<Response>(), wait)
    return true
  }
}
