import { Body, Controller, ForbiddenException, Get, HttpCode, Post, Res, UseGuards } from '@nestjs/common'
import type { Response } from 'express'
import { AuthService } from '../auth/auth.service.js'
import { RateLimit, tooMany } from '../auth/rate-limit.js'
import { type AuthUser, CurrentUser, SessionGuard, Sessions } from '../auth/session.js'
import { Db } from '../common/db.js'
import * as v from '../common/validate.js'
import { PLAN } from '../plan/plan.controller.js'
import { columns, TABLE_NAMES } from '../sync/tables.js'

@Controller('api/account')
@UseGuards(SessionGuard)
export class AccountController {
  constructor(private readonly db: Db, private readonly auth: AuthService, private readonly limits: RateLimit, private readonly sessions: Sessions) {}

  /** Той самий формат, що й резервна копія в додатку: файл можна відновити через «Ще» → «Відновити» */
  @Get('export')
  async export(@CurrentUser() user: AuthUser, @Res({ passthrough: true }) res: Response) {
    const data = await this.db.asUser(user.id, async (tx) => {
      const out: Record<string, unknown[]> = {}
      for (const t of TABLE_NAMES) out[t] = (await tx.query(`select ${columns(t).map(([n]) => n).join(', ')} from ${t} where user_id = $1 order by id`, [user.id])).rows
      return out
    })
    const { rows } = await this.db.pool.query(`select email, name, bio, case when avatar_key is not null then '/api/bros/people/' || id || '/avatar' end as avatar, last_seen_at, created_at from users where id = $1`, [user.id])
    const { rows: board } = await this.db.pool.query('select nickname, consented_at from leaderboard_profiles where user_id = $1', [user.id])
    const { rows: friends } = await this.db.pool.query('select u.name, b.status, b.requested_by = $1 as requested_by_me, b.updated_at from bros b join users u on u.id = b.bro_id where b.user_id = $1', [user.id])
    const { rows: posts } = await this.db.pool.query('select month::text, weight_from, weight_to, workouts, tonnage, sets, lifts, created_at from month_posts where user_id = $1 order by month', [user.id])
    const { rows: dirt } = await this.db.pool.query(`select name, author_score, author_comment, created_at, '/api/dirt/' || id || '/photo' as photo, case when video_key is not null then '/api/dirt/' || id || '/video' end as video from dirt_posts where user_id = $1 order by created_at`, [user.id])
    const { rows: scores } = await this.db.pool.query('select d.name as post, s.score, s.comment from dirt_scores s join dirt_posts d on d.id = s.post_id where s.user_id = $1', [user.id])
    const { rows: plan } = await this.db.pool.query(PLAN, [user.id])
    res.set('Content-Disposition', 'attachment; filename="trenuvannia.json"')
    return { app: 'gym-tracker', version: 1, exported_at: new Date().toISOString(), account: { ...rows[0], leaderboard: board[0] ?? null, plan: plan[0] ?? null, friends, month_posts: posts, dirt_posts: dirt, dirt_scores: scores }, data }
  }

  /** Видаляє все каскадом. З резервних копій дані зникають, коли мине строк їх зберігання. */
  @Post('delete')
  @HttpCode(204)
  async remove(@CurrentUser() user: AuthUser, @Body() body: unknown, @Res({ passthrough: true }) res: Response) {
    const key = `delete:${user.id}`
    const wait = await this.limits.hit(key, 5, 15 * 60)
    if (wait) tooMany(res, wait)
    const b = v.object(body)
    // Акаунт із входом через Google пароля не має: просимо вписати свій email, щоб не видалити випадково
    if (await this.auth.hasPassword(user.id)) {
      if (!(await this.auth.checkPassword(user.id, v.text(b.password, 'password', 200)))) throw new ForbiddenException('Неправильний пароль')
    } else if (v.email(b.email) !== user.email) throw new ForbiddenException('Email не збігається')
    await this.db.pool.query('delete from users where id = $1', [user.id])
    await this.limits.clear(key)
    this.sessions.clear(res)
  }
}
