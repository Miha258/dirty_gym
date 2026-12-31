import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Post, Query, Req, Res, UseGuards } from '@nestjs/common'
import type { Request, Response } from 'express'
import { config } from '../common/config.js'
import { Db } from '../common/db.js'
import * as v from '../common/validate.js'
import { AuthService } from './auth.service.js'
import { messagePage, PAGE_CSP, resetPage, verifyPage } from './pages.js'
import { AuthIpLimit } from './rate-limit.js'
import { type AuthUser, CurrentUser, SessionGuard, Sessions } from './session.js'

const html = (res: Response, status: number, body: string) =>
  void res.status(status).set({ 'Content-Security-Policy': PAGE_CSP, 'Referrer-Policy': 'same-origin', 'Cache-Control': 'no-store' }).type('html').send(body)
const token = (x: unknown) => (typeof x === 'string' && /^[\w-]{43}$/.test(x) ? x : '')
const EXPIRED = messagePage('Посилання не діє', 'Воно застаріло або вже використане. Відкрий додаток і надішли новий лист.')

// AuthIpLimit стоїть там, де можна підбирати паролі чи слати листи. Перевірка сесії й вихід без нього:
// у залі всі за однією адресою Wi-Fi, а додаток питає /me при кожному відкритті.
@Controller('api/auth')
export class AuthController {
  constructor(private readonly auth: AuthService, private readonly sessions: Sessions, private readonly db: Db) {}

  /** Що показувати у формі входу */
  @Get('options')
  options() {
    return { mail: config.mailEnabled, google: config.google !== null, push: config.vapidPublicKey || null }
  }

  @Post('register')
  @UseGuards(AuthIpLimit)
  @HttpCode(202)
  async register(@Req() req: Request, @Res({ passthrough: true }) res: Response, @Body() body: unknown) {
    const b = v.object(body)
    const [email, password] = [v.email(b.email), v.newPassword(b.password)]
    if (!config.mailEnabled) return { user: await this.auth.registerNow(req, res, email, password) }
    await this.auth.register(email, password)
    return { status: 'check_email' }
  }

  @Post('login')
  @UseGuards(AuthIpLimit)
  @HttpCode(200)
  async login(@Req() req: Request, @Res({ passthrough: true }) res: Response, @Body() body: unknown) {
    const b = v.object(body)
    return { user: await this.auth.login(req, res, v.email(b.email), v.text(b.password, 'password', 200)) }
  }

  @Post('logout')
  @HttpCode(204)
  async logout(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const user = await this.sessions.find(req, res)
    if (user) await this.db.pool.query('delete from sessions where id = $1', [user.sessionId])
    this.sessions.clear(res)
  }

  @Get('me')
  @UseGuards(SessionGuard)
  async me(@CurrentUser() user: AuthUser) {
    return { user: { id: user.id, email: user.email, password: await this.auth.hasPassword(user.id) } }
  }

  @Get('sessions')
  @UseGuards(SessionGuard)
  async list(@CurrentUser() user: AuthUser) {
    const { rows } = await this.db.pool.query('select id, user_agent, created_at, last_seen_at, id = $2 as current from sessions where user_id = $1 and expires_at > now() order by last_seen_at desc', [user.id, user.sessionId])
    return { sessions: rows }
  }

  /** Вийти на всіх інших пристроях */
  @Delete('sessions')
  @HttpCode(204)
  @UseGuards(SessionGuard)
  async revokeOthers(@CurrentUser() user: AuthUser) {
    await this.db.pool.query('delete from sessions where user_id = $1 and id <> $2', [user.id, user.sessionId])
  }

  @Delete('sessions/:id')
  @HttpCode(204)
  @UseGuards(SessionGuard)
  async revoke(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    await this.db.pool.query('delete from sessions where user_id = $1 and id = $2', [user.id, id])
  }

  @Post('password/forgot')
  @UseGuards(AuthIpLimit)
  @HttpCode(202)
  async forgot(@Body() body: unknown) {
    await this.auth.forgot(v.email(v.object(body).email))
    return { status: 'check_email' }
  }

  @Get('verify')
  verifyForm(@Query('token') t: unknown, @Res() res: Response) {
    html(res, 200, token(t) ? verifyPage(token(t)) : EXPIRED)
  }
  @Post('verify')
  @UseGuards(AuthIpLimit)
  async verify(@Body() body: unknown, @Res() res: Response) {
    const ok = await this.auth.verify(token(v.object(body).token))
    html(res, ok ? 200 : 410, ok ? messagePage('Email підтверджено', 'Повернись у додаток Dirty Gym й увійди.') : EXPIRED)
  }
  @Get('password/reset')
  resetForm(@Query('token') t: unknown, @Res() res: Response) {
    html(res, 200, token(t) ? resetPage(token(t)) : EXPIRED)
  }
  @Post('password/reset')
  @UseGuards(AuthIpLimit)
  async reset(@Body() body: unknown, @Res() res: Response) {
    const b = v.object(body)
    if (typeof b.password !== 'string' || b.password.length < 8 || b.password.length > 200) return html(res, 400, resetPage(token(b.token), 'Пароль має містити від 8 до 200 символів.'))
    const ok = await this.auth.reset(token(b.token), b.password)
    html(res, ok ? 200 : 410, ok ? messagePage('Пароль змінено', 'Повернись у додаток Dirty Gym й увійди з новим паролем.') : EXPIRED)
  }
}
