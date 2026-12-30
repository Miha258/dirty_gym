import pg from 'pg'
import { hashToken, newToken } from './auth/session.js'
import { config } from './common/config.js'

/** Для адміністратора, поки листів немає: node dist/reset-link.js user@example.com друкує посилання для нового пароля. */
const email = (process.argv[2] ?? '').trim().toLowerCase()
const client = new pg.Client({ connectionString: config.databaseUrl })
await client.connect()
try {
  const token = newToken()
  const { rowCount } = await client.query(`insert into email_tokens (token_hash, user_id, expires_at) select $1, id, now() + interval '1 hour' from users where email = $2`, [hashToken(token), email])
  if (rowCount) console.log(`Діє годину, одноразове:\n${new URL(`/api/auth/password/reset?token=${token}`, config.publicUrl).href}`)
  else {
    console.error(`Немає акаунта «${email}»`)
    process.exitCode = 1
  }
} finally {
  await client.end()
}
