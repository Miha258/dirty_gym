import { readdirSync, readFileSync } from 'node:fs'
import pg from 'pg'
import { config } from './common/config.js'

/** Виконується під роллю-власником окремо від API: самі API й воркер не можуть змінювати схему. */
const client = new pg.Client({ connectionString: config.databaseUrl })
await client.connect()
try {
  await client.query('select pg_advisory_lock(727274)')
  await client.query('create table if not exists schema_migrations (name text primary key, applied_at timestamptz not null default now())')
  const done = new Set((await client.query<{ name: string }>('select name from schema_migrations')).rows.map((r) => r.name))
  const dir = new URL('../migrations/', import.meta.url)
  for (const name of readdirSync(dir).filter((f) => f.endsWith('.sql')).sort()) {
    if (done.has(name)) continue
    await client.query('begin')
    try {
      await client.query(readFileSync(new URL(name, dir), 'utf8'))
      await client.query('insert into schema_migrations (name) values ($1)', [name])
      await client.query('commit')
    } catch (e) {
      await client.query('rollback')
      throw e
    }
    console.log(`Застосовано ${name}`)
  }
  await client.query(
    `insert into catalog_exercises (id, name, load_type) select id, name, load_type from jsonb_to_recordset($1::jsonb) as r(id text, name text, load_type text)
     on conflict (id) do update set name = excluded.name, load_type = excluded.load_type`,
    [readFileSync(new URL('../catalog.json', import.meta.url), 'utf8')],
  )
  console.log('Схема актуальна')
} finally {
  await client.end()
}
