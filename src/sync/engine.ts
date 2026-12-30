import { SYNC_TABLES, type GymDB, type SyncTable } from '../db/db.ts'
import type { Synced } from '../domain/types.ts'

export type RemoteRow = Record<string, unknown> & { id: string; updated_at: string; deleted_at: string | null; cursor: string }

export interface Remote {
  upsert(table: SyncTable, rows: Record<string, unknown>[]): Promise<void>
  /** Рядки після курсора since за порядком сервера. Курсор непрозорий: його лише зберігаємо й повертаємо */
  pull(table: SyncTable, since: string | null, limit: number): Promise<RemoteRow[]>
}

const PAGE = 500
const TIMES = ['updated_at', 'deleted_at', 'started_at', 'finished_at', 'created_at'] as const

/** Час порівнюємо як рядки, тому формат має бути спільним. */
function toLocal(row: RemoteRow): Synced {
  const { cursor: _, ...rest } = row
  for (const k of TIMES) if (typeof rest[k] === 'string') (rest as Record<string, unknown>)[k] = new Date(rest[k] as string).toISOString()
  return { ...rest, dirty: 0 } as unknown as Synced
}

export async function push(db: GymDB, remote: Remote) {
  for (const table of SYNC_TABLES) {
    const t = db.rows(table)
    const rows = await t.where('dirty').equals(1).toArray()
    for (let i = 0; i < rows.length; i += PAGE) {
      const batch = rows.slice(i, i + PAGE)
      await remote.upsert(table, batch.map(({ dirty: _, ...r }) => r))
      await db.transaction('rw', t, async () => {
        for (const sent of batch) {
          // Рядок могли змінити, поки запит був у дорозі
          const cur = await t.get(sent.id)
          if (cur?.updated_at === sent.updated_at) await t.update(sent.id, { dirty: 0 })
        }
      })
    }
  }
}

export async function pull(db: GymDB, remote: Remote) {
  for (const table of SYNC_TABLES) {
    const key = `cursor:${table}`
    let since = (await db.meta.get(key))?.value ?? null
    for (;;) {
      const rows = await remote.pull(table, since, PAGE)
      if (!rows.length) break
      const last = rows.at(-1)!.cursor
      await db.transaction('rw', db.rows(table), db.meta, async () => {
        for (const raw of rows) {
          const row = toLocal(raw)
          const cur = await db.rows(table).get(row.id)
          // За однакового часу правий сервер: інакше два пристрої назавжди лишилися б із різними даними
          if (!cur || row.updated_at > cur.updated_at || (row.updated_at === cur.updated_at && !cur.dirty)) await db.rows(table).put(row)
        }
        await db.meta.put({ key, value: last })
      })
      if (rows.length < PAGE) break
      since = last
    }
  }
}

export class DifferentAccountError extends Error {
  constructor() {
    super('На цьому пристрої дані іншого акаунта')
  }
}

export async function syncOnce(db: GymDB, remote: Remote, userId: string) {
  const owner = (await db.meta.get('owner'))?.value
  if (owner && owner !== userId) throw new DifferentAccountError()
  if (!owner) await db.meta.put({ key: 'owner', value: userId })
  await push(db, remote)
  await pull(db, remote)
}
