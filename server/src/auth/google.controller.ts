import { createHash } from 'node:crypto'
import { Controller, Get, HttpException, Logger, NotFoundException, Query, Req, Res, UseGuards } from '@nestjs/common'
import type { Request, Response } from 'express'
import { config } from '../common/config.js'
import * as v from '../common/validate.js'
import { AuthService } from './auth.service.js'
import { AuthIpLimit } from './rate-limit.js'
import { newToken, oauthCookie, readCookie } from './session.js'

interface Claims { iss?: string; aud?: string; exp?: number; nonce?: string; sub?: string; email?: string; email_verified?: boolean; given_name?: string; name?: string }
const callback = () => new URL('/api/auth/google/callback', config.publicUrl).href
const name = (c: Claims) => { try { return v.personName((c.given_name ?? c.name ?? '').slice(0, 30)) } catch { return null } }

/** OpenID Connect з кодом авторизації і PKCE. Токени Google не зберігаємо: потрібні лише email та ім'я. */
@Controller('api/auth/google')
@UseGuards(AuthIpLimit)
export class GoogleController {
  private readonly log = new Logger('Google')
  constructor(private readonly auth: AuthService) {}

  @Get()
  start(@Res() res: Response) {
    const g = config.google
    if (!g) throw new NotFoundException('Вхід через Google не налаштовано')
    const [state, nonce, verifier] = [newToken(), newToken(), newToken()]
    res.cookie(oauthCookie(), [state, nonce, verifier].join('.'), { httpOnly: true, secure: config.secureCookies, sameSite: 'lax', path: '/', maxAge: 600_000 })
    const url = new URL(g.authUrl)
    url.search = new URLSearchParams({
      client_id: g.clientId, redirect_uri: callback(), response_type: 'code', scope: 'openid email profile', state, nonce, prompt: 'select_account',
      code_challenge: createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256',
    }).toString()
    res.set('Cache-Control', 'no-store').redirect(302, url.href)
  }

  @Get('callback')
  async finish(@Req() req: Request, @Res() res: Response, @Query('code') code: unknown, @Query('state') state: unknown) {
    const back = (error?: string) => res.set('Cache-Control', 'no-store').redirect(302, error ? `/app#login-error=${encodeURIComponent(error)}` : '/app')
    const [expected, nonce, verifier] = (readCookie(req, oauthCookie()) ?? '').split('.')
    res.clearCookie(oauthCookie(), { httpOnly: true, secure: config.secureCookies, sameSite: 'lax', path: '/' })
    // Без коду = людина натиснула «Скасувати»
    if (!config.google || !expected || state !== expected || typeof code !== 'string') return back('Вхід через Google скасовано. Спробуй ще раз.')
    try {
      const c = await this.exchange(code, verifier)
      if (c.nonce !== nonce || !c.sub || !c.email) throw new Error('Некоректний id_token')
      if (c.email_verified !== true) return back('Google не підтвердив цю адресу')
      await this.auth.googleLogin(req, res, { sub: c.sub, email: v.email(c.email), name: name(c) })
      back()
    } catch (e) {
      if (!(e instanceof HttpException)) this.log.error(e instanceof Error ? e.message : String(e))
      back(e instanceof HttpException ? e.message : 'Google не відповів як слід. Спробуй ще раз.')
    }
  }

  /** Токен прийшов напряму від Google через TLS, тому підпис окремо не перевіряємо (OpenID Connect Core 3.1.3.7) */
  private async exchange(code: string, verifier: string): Promise<Claims> {
    const g = config.google!
    const r = await fetch(g.tokenUrl, {
      method: 'POST', signal: AbortSignal.timeout(10_000), redirect: 'error',
      body: new URLSearchParams({ code, code_verifier: verifier, client_id: g.clientId, client_secret: g.clientSecret, redirect_uri: callback(), grant_type: 'authorization_code' }),
    })
    if (!r.ok) throw new Error(`Обмін коду: ${r.status} ${(await r.text()).slice(0, 200)}`)
    const { id_token } = (await r.json()) as { id_token?: string }
    const c = JSON.parse(Buffer.from(id_token?.split('.')[1] ?? '', 'base64url').toString()) as Claims
    if (!['https://accounts.google.com', 'accounts.google.com'].includes(c.iss ?? '') || c.aud !== g.clientId || !c.exp || c.exp * 1000 < Date.now()) throw new Error('id_token не для нас')
    return c
  }
}
