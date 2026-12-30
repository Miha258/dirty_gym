/**
 * Навантаження на локальний стек: npm run load
 * Відкрита подача: запит стартує за розкладом, затримка рахується від запланованого часу.
 * Рівні: пік звичайного дня (42), січневий (84) і запас (420).
 */
import { randomUUID } from 'node:crypto'
import { API, owner, sleep } from '../integration/helpers.ts'

const USERS = Number(process.env.USERS ?? 2000)
const SETS = Number(process.env.SETS ?? 500)
const RATES = (process.env.RATES ?? '42,84,420').split(',').map(Number)
const SECONDS = Number(process.env.SECONDS ?? 10)
const TARGET = { push: [200, 500], pull: [150, Infinity], full: [Infinity, Infinity], board: [100, Infinity] } as Record<string, number[]>
const DOMAIN = '@load.example.com'
const clean = () => owner.query('delete from users where email like $1', [`%${DOMAIN}`])
if (!API) throw new Error('Задай API_TEST_URL')

await clean()
console.log(`Готую ${USERS} акаунтів по ${SETS} підходів…`)
const { rows: users } = await owner.query<{ id: string }>(`insert into users (email, password_hash) select 'u' || i || $2, 'x' from generate_series(1, $1) i returning id`, [USERS, DOMAIN])
const ids = users.map((u) => u.id)
try {
  await owner.query(`insert into sessions (user_id, token_hash, expires_at) select id, sha256(convert_to('load-' || id, 'UTF8')), now() + interval '1 hour' from unnest($1::uuid[]) id`, [ids])
  await owner.query(
    `insert into sets (user_id, id, workout_id, workout_exercise_id, exercise_id, position, weight, reps, is_warmup, created_at, updated_at, version)
     select u, gen_random_uuid()::text, 'w' || s / 20, 'e' || s / 4, 'bench-press', s % 4, 60 + s % 40, 8, false, now() - make_interval(hours => s * 4), now() - make_interval(hours => s * 4), s
     from unnest($1::uuid[]) u, generate_series(1, $2) s`, [ids, SETS])
  await owner.query('insert into sync_counters (user_id, version) select u, $2 from unnest($1::uuid[]) u', [ids, SETS])
  await owner.query(`insert into leaderboard_profiles (user_id, nickname) select u, 'load' || row_number() over () from unnest($1::uuid[]) u`, [ids])
  await owner.query(
    `insert into leaderboard_entries (week, exercise_id, user_id, e1rm, volume, weight_class)
     select date_trunc('week', now() at time zone 'Europe/Kyiv')::date, 'bench-press', u, 60 + random() * 90, random() * 9000, '80–90' from unnest($1::uuid[]) u`, [ids])
  await owner.query('analyze')
  await owner.query('checkpoint') // інакше перший рівень міряв би скидання засіяних даних на диск

  const pick = () => ids[Math.floor(Math.random() * ids.length)]
  const cursors = new Map<string, string>()
  const call = async (id: string, path: string, body?: unknown) => {
    const res = await fetch(API + path, { method: body ? 'POST' : 'GET', headers: { cookie: `sid=load-${id}`, ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined })
    const text = await res.text()
    if (!res.ok) throw new Error(`${res.status} ${text.slice(0, 100)}`)
    return text
  }
  const actions: Record<string, () => Promise<unknown>> = {
    push: () => {
      const now = new Date().toISOString()
      return call(pick(), '/api/sync/push', { table: 'sets', rows: Array.from({ length: 1 + Math.floor(Math.random() * 4) }, (_, i) => ({ id: randomUUID(), workout_id: 'w', workout_exercise_id: 'e', exercise_id: 'bench-press', position: i, weight: 80, reps: 8, is_warmup: false, bodyweight: null, created_at: now, updated_at: now, deleted_at: null })) })
    },
    // Звичайне відкриття додатка: з останнього місця
    pull: async () => {
      const id = pick()
      const since = cursors.get(id) ?? sampleCursor
      const rows = (JSON.parse(await call(id, `/api/sync/pull?table=sets&limit=500&since=${encodeURIComponent(since)}`)) as { rows: { cursor: string }[] }).rows
      if (rows.length) cursors.set(id, rows.at(-1)!.cursor)
    },
    // Новий пристрій: уся історія
    full: () => call(pick(), '/api/sync/pull?table=sets&limit=500'),
    board: () => call(pick(), '/api/leaderboards/bench-press'),
  }
  // У всіх засіяних акаунтів однакові версії, тому курсор кінця спільний
  const first = JSON.parse(await call(ids[0], `/api/sync/pull?table=sets&limit=500`)) as { rows: { cursor: string }[] }
  const sampleCursor = first.rows.at(-1)!.cursor
  const choose = () => { const r = Math.random(); return r < 0.3 ? 'push' : r < 0.93 ? 'pull' : r < 0.95 ? 'full' : 'board' }
  for (let i = 0; i < 100; i++) await actions[choose()]()

  let failed = false
  for (const rate of RATES) {
    const times: Record<string, number[]> = { push: [], pull: [], full: [], board: [] }
    const errors: string[] = []
    const running: Promise<unknown>[] = []
    const start = performance.now()
    for (let i = 0; i < rate * SECONDS; i++) {
      const due = start + (i * 1000) / rate
      if (due > performance.now()) await sleep(due - performance.now())
      const kind = choose()
      running.push(actions[kind]().then(() => times[kind].push(performance.now() - due), (e: Error) => errors.push(e.message)))
    }
    await Promise.all(running)
    const real = (rate * SECONDS * 1000) / (performance.now() - start)
    const { rows: [q] } = await owner.query<{ lag: number }>('select coalesce(extract(epoch from now() - min(run_at) filter (where run_at <= now())), 0)::int as lag from outbox where failed_at is null')
    console.log(`\n${rate} RPS (фактично ${real.toFixed(0)}), помилок ${errors.length}${errors[0] ? `: ${errors[0]}` : ''}, черга воркера ${q.lag} с`)
    for (const [kind, t] of Object.entries(times)) {
      t.sort((a, b) => a - b)
      const p = (x: number) => t[Math.min(t.length - 1, Math.floor(t.length * x))] ?? 0
      const ok = p(0.95) <= TARGET[kind][0] && p(0.99) <= TARGET[kind][1]
      if (!ok || errors.length) failed = true
      console.log(`  ${kind.padEnd(5)} n=${String(t.length).padEnd(5)} p50 ${p(0.5).toFixed(0)} мс, p95 ${p(0.95).toFixed(0)} мс, p99 ${p(0.99).toFixed(0)} мс ${ok ? '✓' : '✗ понад ціль'}`)
    }
  }
  if (failed) process.exitCode = 1
} finally {
  await clean()
  await owner.query(`delete from outbox where kind = 'leaderboard.week' and not exists (select 1 from users where id::text = payload->>'userId')`)
  await owner.end()
}
