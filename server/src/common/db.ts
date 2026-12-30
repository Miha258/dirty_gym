import { Global, Injectable, Module, type OnApplicationShutdown } from '@nestjs/common'
import pg from 'pg'
import { config } from './config.js'

export type Tx = pg.PoolClient

/** Після цих помилок з'єднання викидаємо: сервер зупиняється, перемкнувся або став реплікою. */
const DEAD = /^(08|57P0|25006)/
export function isDbUnavailable(e: unknown): boolean {
  if (!(e instanceof Error)) return false
  const code = String((e as { code?: unknown }).code ?? '')
  return DEAD.test(code) || /^(ECONN|ENOTFOUND|EAI_AGAIN|ETIMEDOUT|EPIPE|EHOSTUNREACH)/.test(code) || /timeout|Connection terminated|connection error/i.test(e.message)
}

@Injectable()
export class Db implements OnApplicationShutdown {
  readonly pool = new pg.Pool({
    connectionString: config.databaseUrl,
    max: config.dbPool,
    connectionTimeoutMillis: 3000,
    // Без цих меж запит до вузла, що зник, висів би до TCP-таймауту
    statement_timeout: 8000,
    query_timeout: 10_000,
    idle_in_transaction_session_timeout: 30_000,
    keepAlive: true,
    maxLifetimeSeconds: 600,
  })

  constructor() {
    this.pool.on('error', () => { /* розірване вільне з'єднання пул замінить сам */ })
  }

  async tx<T>(fn: (tx: Tx) => Promise<T>): Promise<T> {
    const client = await this.pool.connect()
    let broken = false
    try {
      await client.query('begin')
      const result = await fn(client)
      await client.query('commit')
      return result
    } catch (e) {
      broken = isDbUnavailable(e)
      if (!broken) await client.query('rollback').catch(() => { broken = true })
      throw e
    } finally {
      client.release(broken)
    }
  }

  /** Транзакція від імені користувача: Row-Level Security пропускає лише його рядки. */
  asUser<T>(userId: string, fn: (tx: Tx) => Promise<T>): Promise<T> {
    return this.tx(async (tx) => {
      await tx.query(`select set_config('app.user_id', $1, true)`, [userId])
      return fn(tx)
    })
  }

  async onApplicationShutdown() {
    await this.pool.end()
  }
}

@Global()
@Module({ providers: [Db], exports: [Db] })
export class DbModule {}
