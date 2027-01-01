import 'reflect-metadata'
import { ConsoleLogger, Logger } from '@nestjs/common'
import { setTimeout as sleep } from 'node:timers/promises'
import { remindMonth } from './bros/remind.js'
import { remindTraining } from './plan/remind.js'
import { Db } from './common/db.js'
import { serveMetrics } from './common/metrics.js'
import { cleanup, measure, runOne } from './outbox/runner.js'

Logger.overrideLogger(new ConsoleLogger({ json: process.env.NODE_ENV === 'production' }))
const log = new Logger('Worker')
const db = new Db()
const stop = new AbortController()
for (const s of ['SIGTERM', 'SIGINT'] as const) process.once(s, () => stop.abort())

let beat = Date.now()
// Цикл завис понад дві хвилини → Kubernetes перезапустить под
const metrics = serveMetrics(() => Date.now() - beat < 120_000)
let nextCleanup = 0
let nextMeasure = 0
let nextRemind = 0
log.log('Воркер запущено')
while (!stop.signal.aborted) {
  beat = Date.now()
  let busy = false
  try {
    busy = await runOne(db)
    if (Date.now() > nextMeasure) { await measure(db); nextMeasure = Date.now() + 10_000 }
    if (Date.now() > nextRemind) { nextRemind = Date.now() + 60_000; await remindMonth(db); await remindTraining(db) }
    if (Date.now() > nextCleanup) { await cleanup(db); nextCleanup = Date.now() + 3_600_000 }
  } catch (e) {
    // База перемикається або недоступна: чекаємо й пробуємо знову
    log.warn(e instanceof Error ? e.message : String(e))
    busy = false
  }
  if (!busy) await sleep(1000, undefined, { signal: stop.signal }).catch(() => {})
}
metrics.close()
await db.onApplicationShutdown()
log.log('Воркер зупинено')
