import { Body, ConflictException, Controller, Delete, Get, HttpCode, NotFoundException, Param, Put, Query, UseGuards } from '@nestjs/common'
import { type AuthUser, CurrentUser, SessionGuard } from '../auth/session.js'
import { Db } from '../common/db.js'
import * as v from '../common/validate.js'
import { LeaderboardQueue, TIME_ZONE } from './queue.js'

/** У меншій групі перцентиль майже називає конкретну людину */
const MIN_COHORT = 5

@Controller('api/leaderboards')
@UseGuards(SessionGuard)
export class LeaderboardController {
  constructor(private readonly db: Db, private readonly queue: LeaderboardQueue) {}

  @Get('profile')
  async profile(@CurrentUser() user: AuthUser) {
    const { rows } = await this.db.pool.query('select nickname, consented_at from leaderboard_profiles where user_id = $1', [user.id])
    return { profile: rows[0] ?? null }
  }

  /** Участь лише за явною згодою. Псевдонім можна змінити повторним викликом. */
  @Put('profile')
  async join(@CurrentUser() user: AuthUser, @Body() body: unknown) {
    const b = v.object(body)
    if (b.consent !== true) v.bad('Потрібна згода на участь у рейтингу')
    const nickname = v.nickname(b.nickname)
    try {
      await this.db.asUser(user.id, async (tx) => {
        await tx.query(`insert into leaderboard_profiles (user_id, nickname) values ($1, $2) on conflict (user_id) do update set nickname = excluded.nickname`, [user.id, nickname])
        await this.queue.enqueueWeeks(tx, user.id, null)
      })
    } catch (e) {
      if ((e as { code?: string }).code === '23505') throw new ConflictException('Цей псевдонім уже зайнято')
      throw e
    }
    return { profile: { nickname } }
  }

  /** Відкликання згоди одразу прибирає всі результати (каскадне видалення) */
  @Delete('profile')
  @HttpCode(204)
  async leave(@CurrentUser() user: AuthUser) {
    await this.db.pool.query('delete from leaderboard_profiles where user_id = $1', [user.id])
  }

  @Get(':exerciseId')
  async board(@CurrentUser() user: AuthUser, @Param('exerciseId') exerciseId: string, @Query('week') weekParam: unknown, @Query('metric') metricParam: unknown) {
    const metric = metricParam === undefined || metricParam === 'e1rm' ? 'e1rm' : metricParam === 'volume' ? 'volume' : v.bad('metric: e1rm або volume')
    const week = weekParam === undefined ? null : typeof weekParam === 'string' && /^\d{4}-\d\d-\d\d$/.test(weekParam) && !Number.isNaN(Date.parse(weekParam)) ? weekParam : v.bad('week: дата РРРР-ММ-ДД')
    const { rows: found } = await this.db.pool.query<{ name: string; week: string }>(
      `select name, date_trunc('week', coalesce($2::timestamp, now() at time zone $3))::date::text as week from catalog_exercises where id = $1`, [exerciseId, week, TIME_ZONE])
    if (!found[0]) throw new NotFoundException('Рейтинг є лише для вправ із каталогу')

    const args = [found[0].week, exerciseId, user.id]
    const [top, me] = await Promise.all([
      this.db.pool.query(
        `select rank() over (order by e.${metric} desc)::int as rank, p.nickname, round(e.${metric}::numeric, 1)::float8 as value, e.weight_class, e.user_id = $3 as me
         from leaderboard_entries e join leaderboard_profiles p using (user_id)
         where e.week = $1 and e.exercise_id = $2 and e.${metric} is not null order by e.${metric} desc, p.nickname limit 50`, args),
      this.db.pool.query<{ rank: number; value: number; weight_class: string | null; cohort: number; below: number }>(
        `with mine as (select ${metric} as value, weight_class from leaderboard_entries where week = $1 and exercise_id = $2 and user_id = $3 and ${metric} is not null)
         select round(m.value::numeric, 1)::float8 as value, m.weight_class,
           (1 + count(*) filter (where e.${metric} > m.value))::int as rank,
           count(*) filter (where e.weight_class = m.weight_class)::int as cohort,
           count(*) filter (where e.weight_class = m.weight_class and e.${metric} < m.value)::int as below
         from mine m join leaderboard_entries e on e.week = $1 and e.exercise_id = $2 and e.${metric} is not null group by m.value, m.weight_class`, args),
    ])
    const m = me.rows[0]
    return {
      exercise: { id: exerciseId, name: found[0].name }, week: found[0].week, metric, top: top.rows,
      me: m ? { rank: m.rank, value: m.value, weight_class: m.weight_class, percentile: m.cohort >= MIN_COHORT ? Math.round((100 * m.below) / (m.cohort - 1)) : null } : null,
    }
  }
}
