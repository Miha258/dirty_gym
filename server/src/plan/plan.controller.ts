import { Body, Controller, Get, HttpCode, Put, UseGuards } from '@nestjs/common'
import { type AuthUser, CurrentUser, SessionGuard } from '../auth/session.js'
import { Db } from '../common/db.js'
import * as v from '../common/validate.js'
import { title } from '../photos/files.js'

const LEADS = [0, 30, 60, 120]
/** Той самий запит потрібен і для копії даних */
export const PLAN = `select p.tz, p.lead, coalesce((select jsonb_agg(jsonb_build_object('day', d.day, 'at', to_char(d.at, 'HH24:MI'), 'title', d.title) order by d.day) from training_days d where d.user_id = p.user_id), '[]') as days from training_plans p where p.user_id = $1`

@Controller('api/plan')
@UseGuards(SessionGuard)
export class PlanController {
  constructor(private readonly db: Db) {}

  @Get()
  async get(@CurrentUser() user: AuthUser) {
    return { plan: (await this.db.pool.query(PLAN, [user.id])).rows[0] ?? null }
  }

  /** Весь план одразу; без днів нагадувань не буде */
  @Put()
  @HttpCode(204)
  async put(@CurrentUser() user: AuthUser, @Body() body: unknown) {
    const b = v.object(body)
    const tz = v.text(b.tz, 'tz', 60)
    const lead = LEADS.includes(b.lead as number) ? (b.lead as number) : v.bad('Некоректне поле lead')
    if (!Array.isArray(b.days) || b.days.length > 7) return v.bad('Некоректне поле days')
    const days = b.days.map((x) => {
      const d = v.object(x)
      return {
        day: Number.isInteger(d.day) && (d.day as number) >= 1 && (d.day as number) <= 7 ? (d.day as number) : v.bad('Некоректне поле day'),
        at: typeof d.at === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(d.at) ? d.at : v.bad('Вкажи час тренування'),
        title: d.title === null || d.title === undefined ? null : title(d.title, 'Назва'),
      }
    })
    if (new Set(days.map((d) => d.day)).size !== days.length) v.bad('День повторюється')
    if (!(await this.db.pool.query('select 1 from pg_timezone_names where name = $1', [tz])).rowCount) v.bad('Невідомий часовий пояс')
    await this.db.tx(async (tx) => {
      // Рядок плану заблоковано до кінця, тому два одночасні збереження не перемішаються
      await tx.query('insert into training_plans (user_id, tz, lead) values ($1, $2, $3) on conflict (user_id) do update set tz = excluded.tz, lead = excluded.lead', [user.id, tz, lead])
      await tx.query('delete from training_days where user_id = $1', [user.id])
      await tx.query(
        `insert into training_days (user_id, day, at, title, next_at) select $1, d.day, d.at, d.title, next_training_reminder(d.day, d.at, $2, $3::smallint, now())
         from jsonb_to_recordset($4::jsonb) d(day smallint, at time, title text)`, [user.id, tz, lead, JSON.stringify(days)])
    })
  }
}
