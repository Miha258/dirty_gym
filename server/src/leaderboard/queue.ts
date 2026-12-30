import { Injectable } from '@nestjs/common'
import type { Tx } from '../common/db.js'
import { enqueue } from '../outbox/enqueue.js'
import type { TableName } from '../sync/tables.js'

/** Тиждень рейтингу починається в понеділок за київським часом. */
export const TIME_ZONE = 'Europe/Kyiv'
/** Пізніше надіслані тренування старіші за цей строк рейтинг уже не змінюють. */
const OPEN_DAYS = 28

@Injectable()
export class LeaderboardQueue {
  /** Викликається всередині транзакції push, тому перерахунок не загубиться */
  async onPush(tx: Tx, userId: string, table: TableName, ids: string[]) {
    if (table !== 'sets' && table !== 'body_weights') return
    if (!(await tx.query('select 1 from leaderboard_profiles where user_id = $1', [userId])).rowCount) return
    await this.enqueueWeeks(tx, userId, table === 'sets' ? ids : null)
  }
  /** ids = null: усі відкриті тижні користувача */
  async enqueueWeeks(tx: Tx, userId: string, ids: string[] | null) {
    const { rows } = await tx.query<{ week: string }>(
      `select distinct date_trunc('week', created_at at time zone $2)::date::text as week from sets
       where user_id = $1 and created_at > now() - make_interval(days => $3) and ($4::text[] is null or id = any($4))`,
      [userId, TIME_ZONE, OPEN_DAYS, ids],
    )
    for (const { week } of rows) await enqueue(tx, 'leaderboard.week', { userId, week }, `lb:${userId}:${week}`)
  }
}
