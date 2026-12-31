import { Body, Controller, ForbiddenException, Get, HttpCode, Post, Res, UseGuards } from '@nestjs/common'
import type { Response } from 'express'
import { AuthService } from '../auth/auth.service.js'
import { RateLimit, tooMany } from '../auth/rate-limit.js'
import { type AuthUser, CurrentUser, SessionGuard, Sessions } from '../auth/session.js'
import { Db } from '../common/db.js'
import * as v from '../common/validate.js'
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
    const { rows } = await this.db.pool.query('select email, name, created_at from users where id = $1', [user.id])
    const { rows: board } = await this.db.pool.query('select nickname, consented_at from leaderboard_profiles where user_id = $1', [user.id])
    const { rows: groups } = await this.db.pool.query(
      `select g.name, m.nickname, m.joined_at, m.share_training,
         (select coalesce(jsonb_agg(jsonb_build_object('name', d.name, 'created_at', d.created_at, 'photo', '/api/dumbbell-groups/' || g.id || '/dumbbells/' || d.id || '/photo') order by d.created_at), '[]') from group_dumbbells d where d.group_id = g.id and d.user_id = $1) as dumbbells,
         (select coalesce(jsonb_agg(jsonb_build_object('dumbbell', d.name, 'score', s.score)), '[]') from group_dumbbell_scores s join group_dumbbells d on d.id = s.dumbbell_id where s.group_id = g.id and s.user_id = $1) as scores
       from dumbbell_group_members m join dumbbell_groups g on g.id = m.group_id where m.user_id = $1 order by m.joined_at`, [user.id])
    const { rows: friends } = await this.db.pool.query('select u.name, b.status, b.requested_by = $1 as requested_by_me, b.updated_at from bros b join users u on u.id = b.bro_id where b.user_id = $1', [user.id])
    const { rows: posts } = await this.db.pool.query('select month::text, weight_from, weight_to, workouts, lifts, created_at from month_posts where user_id = $1 order by month', [user.id])
    res.set('Content-Disposition', 'attachment; filename="trenuvannia.json"')
    return { app: 'gym-tracker', version: 1, exported_at: new Date().toISOString(), account: { ...rows[0], leaderboard: board[0] ?? null, dumbbell_groups: groups, friends, month_posts: posts }, data }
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
