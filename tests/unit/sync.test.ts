import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it } from 'vitest'
import { GymDB, type SyncTable } from '../../src/db/db.ts'
import { DifferentAccountError, syncOnce, type Remote, type RemoteRow } from '../../src/sync/engine.ts'
import type { Synced } from '../../src/domain/types.ts'

/** Сервер у пам'яті з тими самими правилами, що й справжній */
class FakeRemote implements Remote {
  data = new Map<string, RemoteRow>()
  clock = 0
  onUpsert?: () => Promise<void>
  async upsert(table: SyncTable, rows: Record<string, unknown>[]) {
    for (const r of rows as unknown as RemoteRow[]) {
      const k = `${table}/${r.id}`
      const old = this.data.get(k)
      if (old && Date.parse(r.updated_at) <= Date.parse(old.updated_at)) continue
      this.data.set(k, { ...r, updated_at: r.updated_at.replace('Z', '+00:00'), cursor: String((this.clock += 1)).padStart(9, '0') })
    }
    await this.onUpsert?.()
  }
  async pull(table: SyncTable, since: string | null, limit: number) {
    return [...this.data].filter(([k, r]) => k.startsWith(`${table}/`) && (!since || r.cursor > since)).map(([, r]) => r).sort((a, b) => a.cursor.localeCompare(b.cursor)).slice(0, limit)
  }
}
let n = 0
let a: GymDB, b: GymDB, remote: FakeRemote
const row = (id: string, weight: number, at: string, extra = {}) => ({ id, weight, updated_at: at, deleted_at: null, dirty: 1, ...extra }) as unknown as Synced
const weights = async (d: GymDB) => Object.fromEntries((await d.body_weights.toArray()).map((r) => [r.id, r.weight]))
const T = (m: number) => new Date(Date.parse('2026-12-29T09:00:00Z') + m * 60_000).toISOString()

beforeEach(() => {
  a = new GymDB(`a${++n}`); b = new GymDB(`b${n}`); remote = new FakeRemote()
})

describe('синхронізація', () => {
  it('переносить рядки між пристроями і знімає dirty', async () => {
    await a.rows('body_weights').put(row('2026-12-01', 80, T(1)))
    await syncOnce(a, remote, 'u'); await syncOnce(b, remote, 'u')
    expect(await weights(b)).toEqual({ '2026-12-01': 80 })
    expect(await a.body_weights.where('dirty').equals(1).count()).toBe(0)
  })
  it('перемагає новіша зміна, у якому б порядку не синхронізувались', async () => {
    await a.rows('body_weights').put(row('d', 81, T(5))); await b.rows('body_weights').put(row('d', 82, T(2)))
    await syncOnce(a, remote, 'u'); await syncOnce(b, remote, 'u'); await syncOnce(a, remote, 'u')
    expect([await weights(a), await weights(b)]).toEqual([{ d: 81 }, { d: 81 }])
  })
  it('однаковий час зміни: пристрої все одно сходяться', async () => {
    await a.rows('body_weights').put(row('d', 81, T(5))); await b.rows('body_weights').put(row('d', 82, T(5)))
    await syncOnce(a, remote, 'u'); await syncOnce(b, remote, 'u'); await syncOnce(a, remote, 'u')
    expect([await weights(a), await weights(b)]).toEqual([{ d: 81 }, { d: 81 }])
  })
  it('видалення поширюється', async () => {
    await a.rows('body_weights').put(row('d', 80, T(1)))
    await syncOnce(a, remote, 'u'); await syncOnce(b, remote, 'u')
    await a.rows('body_weights').put(row('d', 80, T(2), { deleted_at: T(2) }))
    await syncOnce(a, remote, 'u'); await syncOnce(b, remote, 'u')
    expect((await b.body_weights.get('d'))?.deleted_at).toBe(T(2))
  })
  it('зміна під час відправлення не губиться', async () => {
    await a.rows('body_weights').put(row('d', 80, T(1)))
    remote.onUpsert = async () => { remote.onUpsert = undefined; await a.rows('body_weights').put(row('d', 85, T(3))) }
    await syncOnce(a, remote, 'u')
    expect(await a.body_weights.get('d')).toMatchObject({ weight: 85, dirty: 1 })
    await syncOnce(a, remote, 'u'); await syncOnce(b, remote, 'u')
    expect(await weights(b)).toEqual({ d: 85 })
  })
  it('понад одну сторінку', async () => {
    await a.rows('body_weights').bulkPut(Array.from({ length: 1201 }, (_, i) => row(`r${i}`, i, T(1))))
    await syncOnce(a, remote, 'u'); await syncOnce(b, remote, 'u')
    expect(await b.body_weights.count()).toBe(1201)
  })
  it('інший акаунт не змішує дані', async () => {
    await a.rows('body_weights').put(row('d', 80, T(1)))
    await syncOnce(a, remote, 'u1')
    const before = remote.data.size
    await expect(syncOnce(a, remote, 'u2')).rejects.toBeInstanceOf(DifferentAccountError)
    expect(remote.data.size).toBe(before)
  })
})
