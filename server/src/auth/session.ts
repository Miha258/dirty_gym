import { createHash, randomBytes } from 'node:crypto'
import { type CanActivate, createParamDecorator, type ExecutionContext, Injectable, UnauthorizedException } from '@nestjs/common'
import type { Request, Response } from 'express'
import { config } from '../common/config.js'
import { Db } from '../common/db.js'

export const SESSION_DAYS = 90
export interface AuthUser { id: string; email: string; sessionId: string }
type AuthRequest = Request & { user?: AuthUser }

export const newToken = () => randomBytes(32).toString('base64url')
export const hashToken = (token: string) => createHash('sha256').update(token).digest()

// __Host- не дозволяє піддомену підкласти свою cookie; браузери приймають цей префікс лише через HTTPS
const cookieName = () => (config.secureCookies ? '__Host-sid' : 'sid')
/** Коротка cookie для входу через Google: Lax, бо повертаємось із чужого сайту */
export const oauthCookie = () => (config.secureCookies ? '__Host-oauth' : 'oauth')
const cookieOptions = () => ({ httpOnly: true, secure: config.secureCookies, sameSite: 'strict' as const, path: '/' })
export const readCookie = (req: Request, name = cookieName()) =>
  req.headers.cookie?.split(';').map((c) => c.trim()).find((c) => c.startsWith(`${name}=`))?.slice(name.length + 1)

@Injectable()
export class Sessions {
  constructor(private readonly db: Db) {}

  setCookie(res: Response, token: string) {
    res.cookie(cookieName(), token, { ...cookieOptions(), maxAge: SESSION_DAYS * 86_400_000 })
  }
  async create(res: Response, userId: string, userAgent = '') {
    const token = newToken()
    await this.db.pool.query(`insert into sessions (user_id, token_hash, user_agent, expires_at) values ($1, $2, $3, now() + make_interval(days => $4))`, [userId, hashToken(token), userAgent.slice(0, 200), SESSION_DAYS])
    this.setCookie(res, token)
  }
  clear(res: Response) {
    res.clearCookie(cookieName(), cookieOptions())
  }
  async find(req: Request, res: Response): Promise<AuthUser | null> {
    const token = readCookie(req)
    if (!token) return null
    const { rows } = await this.db.pool.query<AuthUser & { stale: boolean }>(
      `select u.id, u.email, s.id as "sessionId", s.last_seen_at < now() - interval '1 day' as stale
       from sessions s join users u on u.id = s.user_id where s.token_hash = $1 and s.expires_at > now()`,
      [hashToken(token)],
    )
    if (!rows[0]) return null
    const { stale, ...user } = rows[0]
    if (stale) {
      // Продовжуємо не частіше разу на добу, щоб не писати в базу на кожен запит
      await this.db.pool.query(`update sessions set last_seen_at = now(), expires_at = now() + make_interval(days => $2) where id = $1`, [user.sessionId, SESSION_DAYS])
      this.setCookie(res, token)
    }
    return user
  }
}

@Injectable()
export class SessionGuard implements CanActivate {
  constructor(private readonly sessions: Sessions) {}
  async canActivate(ctx: ExecutionContext) {
    const req = ctx.switchToHttp().getRequest<AuthRequest>()
    const user = await this.sessions.find(req, ctx.switchToHttp().getResponse<Response>())
    if (!user) throw new UnauthorizedException('Потрібно увійти')
    req.user = user
    return true
  }
}
export const CurrentUser = createParamDecorator((_: unknown, ctx: ExecutionContext) => ctx.switchToHttp().getRequest<AuthRequest>().user!)
