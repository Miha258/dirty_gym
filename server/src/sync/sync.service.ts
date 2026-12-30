import { Injectable } from '@nestjs/common'
import { Db, type Tx } from '../common/db.js'
import { bad } from '../common/validate.js'
import { LeaderboardQueue } from '../leaderboard/queue.js'
import { columns, MAX_ROWS, type TableName } from './tables.js'

/** Для клієнта курсор — непрозорий рядок. Усередині пара (version, id). */
const encode = (version: string, id: string) => `v1.${version}.${id}`
function decode(cursor: string | undefined): [string, string] {
  if (!cursor) return ['0', '']
  const m = /^v1\.(\d{1,18})\.(.{1,100})$/s.exec(cursor)
  return m ? [m[1], m[2]] : bad('Некоректний курсор')
}

@Injectable()
export class SyncService {
  constructor(private readonly db: Db, private readonly leaderboard: LeaderboardQueue) {}

  async push(userId: string, table: TableName, rows: Record<string, unknown>[]): Promise<{ accepted: number }> {
    if (!rows.length) return { accepted: 0 }
    return this.db.asUser(userId, async (tx) => {
      const version = await nextVersion(tx, userId)
      const cols = columns(table)
      const names = cols.map(([n]) => n)
      const { rows: accepted } = await tx.query<{ id: string }>(
        // Лише строго новіша зміна: повтор того самого запиту нічого не змінює, а за однакового часу
        // лишається та, що прийшла першою, і другий пристрій забере її через pull
        `insert into ${table} as t (user_id, version, ${names.join(', ')})
         select $1, $2, ${names.map((n) => `r.${n}`).join(', ')} from jsonb_to_recordset($3::jsonb) as r(${cols.map(([n, sql]) => `${n} ${sql}`).join(', ')})
         on conflict (user_id, id) do update set version = excluded.version, ${names.filter((n) => n !== 'id').map((n) => `${n} = excluded.${n}`).join(', ')}
         where excluded.updated_at > t.updated_at
         returning id`,
        [userId, version, JSON.stringify(rows)],
      )
      if (accepted.length) await this.leaderboard.onPush(tx, userId, table, accepted.map((r) => r.id))
      return { accepted: accepted.length }
    })
  }

  async pull(userId: string, table: TableName, since: string | undefined, limit: number) {
    const [version, id] = decode(since)
    const names = columns(table).map(([n]) => n)
    return this.db.asUser(userId, async (tx) => {
      const { rows } = await tx.query<Record<string, unknown> & { version: string; id: string }>(
        `select version, ${names.join(', ')} from ${table} where user_id = $1 and (version, id) > ($2::bigint, $3) order by version, id limit $4`,
        [userId, version, id, Math.min(Math.max(1, limit), MAX_ROWS)],
      )
      return { rows: rows.map(({ version: v, ...r }) => ({ ...r, cursor: encode(v, r.id) })) }
    })
  }
}

/** Блокує рядок лічильника до кінця транзакції: паралельні push одного користувача йдуть по черзі. */
async function nextVersion(tx: Tx, userId: string): Promise<string> {
  const { rows } = await tx.query<{ version: string }>(
    `insert into sync_counters as c (user_id, version) values ($1, 1) on conflict (user_id) do update set version = c.version + 1 returning version`, [userId])
  return rows[0].version
}
