import type { Tx } from '../common/db.js'

export interface Jobs {
  'mail.verify': { pendingId: string }
  'mail.exists': { email: string }
  'mail.reset': { userId: string }
  /** Видаляє файл, якщо його не використовує жодна гантеля */
  'photo.delete': { key: string }
  'leaderboard.week': { userId: string; week: string }
}

/**
 * Задача фіксується в тій самій транзакції, що й дані: або є обидва, або жодного.
 * З dedupeKey повторна задача оновлює наявний рядок, а не ігнорується: блокування рядка не дає
 * воркеру забрати стару задачу раніше, ніж зафіксуються нові дані.
 */
export async function enqueue<K extends keyof Jobs>(tx: Pick<Tx, 'query'>, kind: K, payload: Jobs[K], dedupeKey: string | null = null, delaySeconds = 0) {
  await tx.query(
    `insert into outbox (kind, payload, dedupe_key, run_at) values ($1, $2, $3, now() + make_interval(secs => $4))
     on conflict (dedupe_key) do update set payload = excluded.payload, attempts = 0, failed_at = null, run_at = least(outbox.run_at, excluded.run_at)`,
    [kind, JSON.stringify(payload), dedupeKey, delaySeconds],
  )
}
