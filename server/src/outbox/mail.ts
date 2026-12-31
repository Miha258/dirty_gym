import { Logger } from '@nestjs/common'
import { createTransport } from 'nodemailer'
import { hashToken, newToken } from '../auth/session.js'
import { config } from '../common/config.js'
import type { Tx } from '../common/db.js'

const log = new Logger('Mail')
const transport = config.smtpUrl ? createTransport(config.smtpUrl, { connectionTimeout: 10_000, greetingTimeout: 10_000, socketTimeout: 15_000 } as object) : null
if (!transport && config.mailEnabled && process.env.NODE_ENV === 'production') throw new Error('Не задано SMTP_URL')

async function send(to: string, subject: string, text: string) {
  if (!transport) return void log.log(`Лист до ${to}: ${subject}\n${text}`)
  await transport.sendMail({ from: config.mailFrom, to, subject, text })
}
const link = (path: string, token: string) => new URL(`${path}?token=${token}`, config.publicUrl).href

/** Токен створюємо в момент надсилання: в черзі та в базі відкритого токена немає, лише його хеш. */
export async function sendVerify(tx: Tx, pendingId: string) {
  const { rows } = await tx.query<{ email: string }>('select email from pending_registrations where id = $1', [pendingId])
  if (!rows[0]) return
  const token = newToken()
  await tx.query(`insert into email_tokens (token_hash, pending_id, expires_at) values ($1, $2, now() + interval '24 hours')`, [hashToken(token), pendingId])
  await send(rows[0].email, 'Підтвердь email', `Вітаю!\n\nЩоб завершити реєстрацію в Dirty Gym, відкрий посилання й натисни кнопку:\n${link('/api/auth/verify', token)}\n\nПосилання діє добу. Якщо це не ти, просто не відкривай його.`)
}
export async function sendReset(tx: Tx, userId: string) {
  const { rows } = await tx.query<{ email: string }>('select email from users where id = $1', [userId])
  if (!rows[0]) return
  const token = newToken()
  await tx.query(`insert into email_tokens (token_hash, user_id, expires_at) values ($1, $2, now() + interval '1 hour')`, [hashToken(token), userId])
  await send(rows[0].email, 'Новий пароль', `Щоб задати новий пароль до Dirty Gym, відкрий посилання:\n${link('/api/auth/password/reset', token)}\n\nПосилання діє годину. Якщо запит не від тебе, нічого не роби: пароль не зміниться.`)
}
export const sendExists = (email: string) =>
  send(email, 'У тебе вже є акаунт', `Хтось, можливо ти, намагався зареєструватися з цією адресою, але акаунт уже існує.\n\nУвійди з наявним паролем або натисни «Забув пароль» у додатку: ${config.publicUrl.origin}/app`)
