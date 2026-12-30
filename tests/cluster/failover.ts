/**
 * Відмови в тестовому кластері (спершу deploy/test-cluster.sh up):
 *   node tests/cluster/failover.ts api | db-pod | node | other-node
 * Пише підходи через балансувальник, ламає щось посередині й перевіряє:
 * яка найдовша пауза між підтвердженими записами (RTO) і чи всі підтверджені записи на місці (RPO 0).
 */
import { execFileSync } from 'node:child_process'
import { createHash, randomBytes, randomUUID } from 'node:crypto'
import https from 'node:https'

const root = new URL('../../', import.meta.url).pathname
const env = { ...process.env, KUBECONFIG: `${root}deploy/local.kubeconfig` }
const run = (cmd: string, ...args: string[]) => execFileSync(cmd, args, { env, encoding: 'utf8', timeout: 60_000 }).trim()
const kubectl = (...args: string[]) => run('kubectl', ...args)
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
const LIMIT = { api: 10, 'db-pod': 60, node: 60, 'other-node': 30 } as const
const mode = process.argv[2] as keyof typeof LIMIT
if (!(mode in LIMIT)) throw new Error('Режим: api, db-pod, node або other-node')

function request(method: string, path: string, cookie = '', body?: unknown): Promise<string> {
  return new Promise((resolve, reject) => {
    // Нове з'єднання щоразу, як у телефона після паузи; сертифікат у тесті самопідписаний
    const req = https.request({ host: '127.0.0.1', port: 18443, servername: 'gym.localhost', rejectUnauthorized: false, agent: false, method, path, timeout: 5000, headers: { host: 'gym.localhost', cookie, ...(body ? { 'content-type': 'application/json' } : {}) } }, (res) => {
      let text = ''
      res.on('data', (d) => (text += d)).on('end', () => (res.statusCode === 200 ? resolve(text) : reject(new Error(`${res.statusCode}`)))).on('error', reject)
    })
    req.on('timeout', () => req.destroy(new Error('timeout'))).on('error', reject)
    req.end(body ? JSON.stringify(body) : undefined)
  })
}
const primary = () => kubectl('-n', 'gym', 'get', 'cluster', 'gym-db', '-o', 'jsonpath={.status.currentPrimary}')
const sql = (q: string) => kubectl('-n', 'gym', 'exec', primary(), '-c', 'postgres', '--', 'psql', '-qAt', 'gym', '-c', q)

const token = randomBytes(24).toString('hex')
const hash = createHash('sha256').update(token).digest('hex')
const user = sql(`with u as (insert into users (email, password_hash) values ('failover-${randomUUID()}@example.com', 'x') returning id) insert into sessions (user_id, token_hash, expires_at) select id, '\\x${hash}', now() + interval '1 day' from u returning user_id`).split('\n')[0]
const cookie = `__Host-sid=${token}`

const acked: { id: string; at: number }[] = []
const errors = new Map<string, number>()
let pages = 0, pagesFailed = 0, stop = false
const inflight = new Set<Promise<unknown>>()
const track = (p: Promise<unknown>) => { inflight.add(p); void p.finally(() => inflight.delete(p)) }
const pump = (async () => {
  for (let i = 0; !stop; i++) {
    const id = randomUUID(), now = new Date().toISOString()
    track(request('POST', '/api/sync/push', cookie, { table: 'sets', rows: [{ id, workout_id: 'w', workout_exercise_id: 'e', exercise_id: 'bench-press', position: i, weight: 80, reps: 8, is_warmup: false, bodyweight: null, created_at: now, updated_at: now, deleted_at: null }] })
      .then(() => acked.push({ id, at: Date.now() }), (e: Error) => errors.set(e.message, (errors.get(e.message) ?? 0) + 1)))
    if (i % 5 === 0) track(request('GET', '/').then(() => pages++, () => pagesFailed++))
    await sleep(100)
  }
})()

await sleep(4000)
if (!acked.length) throw new Error(`Жодного запису ще до відмови: ${JSON.stringify([...errors])}`)
const before = primary()
const primaryNode = kubectl('-n', 'gym', 'get', 'pod', before, '-o', 'jsonpath={.spec.nodeName}')
const nodes = kubectl('get', 'nodes', '-o', 'jsonpath={.items[*].metadata.name}').split(' ')
const node = mode === 'other-node' ? nodes.find((n) => n !== primaryNode)! : primaryNode
const failedAt = Date.now()
if (mode === 'api') {
  const pod = kubectl('-n', 'gym', 'get', 'pods', '-l', 'app=api', '-o', 'jsonpath={.items[0].metadata.name}')
  console.log(`${new Date().toISOString()} вбиваю під ${pod}`)
  kubectl('-n', 'gym', 'delete', 'pod', pod, '--grace-period=0', '--force')
} else if (mode === 'db-pod') {
  console.log(`${new Date().toISOString()} вбиваю під ${before}`)
  kubectl('-n', 'gym', 'delete', 'pod', before, '--grace-period=0', '--force')
} else {
  console.log(`${new Date().toISOString()} вимикаю вузол ${node}, primary ${before} на ${primaryNode}`)
  run('docker', 'kill', node)
}
// Кінець: 10 секунд поспіль без пауз після відмови
const steady = () => { const recent = acked.filter((a) => a.at > Date.now() - 10_000 && a.at > failedAt); return recent.length > 85 }
while (!steady() && Date.now() - failedAt < 180_000) await sleep(500)
const recovered = steady()
stop = true
await pump
await Promise.all(inflight)

acked.sort((a, b) => a.at - b.at)
let gap = 0, gapEnd = 0
for (let i = 1; i < acked.length; i++) if (acked[i].at - acked[i - 1].at > gap) { gap = acked[i].at - acked[i - 1].at; gapEnd = acked[i].at }
console.log(`Записів підтверджено: ${acked.length}; найдовша пауза ${(gap / 1000).toFixed(1)} с (ціль ${LIMIT[mode]} с), відновлення через ${((gapEnd - failedAt) / 1000).toFixed(1)} с після відмови`)
console.log(`Помилки записів: ${[...errors].map(([k, n]) => `${k} × ${n}`).join(', ') || 'немає'}; сторінка додатка: ${pages} успішно, ${pagesFailed} ні`)
if (!recovered) console.log('✗ Запис не відновився за 180 с')

// Прямо з нової primary: так видно втрати, навіть якщо API не відновилось
const stored = new Set(sql(`select id from sets where user_id = '${user}'`).split('\n'))
const lost = acked.filter((a) => !stored.has(a.id)).length
console.log(`Втрачено підтверджених записів: ${lost}`)
if (mode.endsWith('node')) run('docker', 'start', node)
const now = primary()
console.log(`primary: ${before} → ${now}`)
if (recovered) sql(`delete from users where id = '${user}'`)
const ready = () => {
  try { return kubectl('-n', 'gym', 'get', 'cluster', 'gym-db', '-o', 'jsonpath={.status.readyInstances}/{.status.phase}') } catch { return 'API кластера ще повертається' }
}
while (!ready().startsWith('3/Cluster in healthy') && Date.now() - failedAt < 240_000) await sleep(2000)
console.log(`Стан бази через ${((Date.now() - failedAt) / 1000).toFixed(0)} с: ${ready()}`)
if (!recovered || lost || gap > LIMIT[mode] * 1000) process.exitCode = 1
