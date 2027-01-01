import { Logger } from '@nestjs/common'
import type { Db } from '../common/db.js'
import { outboxFailed, outboxLag } from '../common/metrics.js'
import { recomputeWeek } from '../leaderboard/recompute.js'
import { PhotoStorage } from '../photos/storage.js'
import { sendPush } from '../push/send.js'
import type { Jobs } from './enqueue.js'
import { sendExists, sendReset, sendVerify } from './mail.js'

const MAX_ATTEMPTS = 10
const log = new Logger('Outbox')
const photos = new PhotoStorage()

/** Виконує одну задачу. SKIP LOCKED дозволяє кілька воркерів без дублювання роботи. */
export function runOne(db: Db): Promise<boolean> {
  return db.tx(async (tx) => {
    const { rows } = await tx.query<{ id: string; kind: keyof Jobs; payload: never; attempts: number }>(
      `select id, kind, payload, attempts from outbox where failed_at is null and run_at <= now() order by run_at, id limit 1 for update skip locked`)
    const job = rows[0]
    if (!job) return false
    await tx.query('savepoint job')
    try {
      switch (job.kind) {
        case 'mail.verify': await sendVerify(tx, (job.payload as Jobs['mail.verify']).pendingId); break
        case 'mail.reset': await sendReset(tx, (job.payload as Jobs['mail.reset']).userId); break
        case 'mail.exists': await sendExists((job.payload as Jobs['mail.exists']).email); break
        case 'photo.delete': {
          const { key } = job.payload as Jobs['photo.delete']
          if (!(await tx.query('select 1 from dirt_posts where photo_key = $1 or video_key = $1 union all select 1 from users where avatar_key = $1', [key])).rowCount) await photos.delete(key)
          break
        }
        case 'push.send': await sendPush(tx, job.payload as Jobs['push.send']); break
        case 'leaderboard.week': { const p = job.payload as Jobs['leaderboard.week']; await recomputeWeek(tx, p.userId, p.week); break }
        default: throw new Error(`Невідома задача ${String(job.kind)}`)
      }
      await tx.query('delete from outbox where id = $1', [job.id])
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e)
      log.warn(`${job.kind} #${job.id}, спроба ${job.attempts + 1}: ${message}`)
      await tx.query('rollback to savepoint job')
      // 2 с, 4 с, 8 с … до години
      await tx.query(`update outbox set attempts = attempts + 1, last_error = $2, run_at = now() + make_interval(secs => least(3600, power(2, attempts + 1))), failed_at = case when attempts + 1 >= $3 then now() end where id = $1`, [job.id, message.slice(0, 500), MAX_ATTEMPTS])
    }
    return true
  })
}

export async function cleanup(db: Db) {
  await db.pool.query('delete from sessions where expires_at < now()')
  await db.pool.query('delete from email_tokens where expires_at < now()')
  await db.pool.query(`delete from pending_registrations where created_at < now() - interval '2 days'`)
  await db.pool.query('delete from nearby where expires_at < now()')
  await db.pool.query('delete from gym_places where expires_at < now()')
  await db.pool.query('delete from rate_limits where resets_at < now()')
}
export async function measure(db: Db) {
  const { rows } = await db.pool.query<{ lag: number; failed: number }>(
    `select coalesce(extract(epoch from now() - min(run_at) filter (where failed_at is null and run_at <= now())), 0)::float8 as lag, count(*) filter (where failed_at is not null)::int as failed from outbox`)
  outboxLag.set(rows[0].lag)
  outboxFailed.set(rows[0].failed)
}
