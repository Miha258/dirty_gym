import { generateRequestDetails } from 'web-push'
import { config } from '../common/config.js'
import type { Tx } from '../common/db.js'
import type { Jobs, PushMessage } from '../outbox/enqueue.js'

/** Ставить сповіщення в чергу для всіх пристроїв цих людей. */
export async function notify(tx: Pick<Tx, 'query'>, userIds: string[], message: PushMessage, ttlSeconds: number) {
  if (!config.vapidPublicKey || !userIds.length) return
  await tx.query(
    `insert into outbox (kind, payload) select 'push.send', jsonb_build_object('endpoint', endpoint, 'message', $2::jsonb, 'expires', $3::bigint) from push_subscriptions where user_id = any($1)`,
    [userIds, JSON.stringify(message), Date.now() + ttlSeconds * 1000])
}

/** Виконує воркер. «Він у залі» годинної давності вже нікому не потрібне, тому є строк. */
export async function sendPush(tx: Tx, { endpoint, message, expires }: Jobs['push.send']) {
  const ttl = Math.floor((expires - Date.now()) / 1000)
  if (ttl <= 0) return
  const { rows } = await tx.query<{ p256dh: string; auth: string }>('select p256dh, auth from push_subscriptions where endpoint = $1', [endpoint])
  if (!rows[0]) return
  const req = generateRequestDetails({ endpoint, keys: rows[0] }, JSON.stringify(message), {
    TTL: ttl, urgency: 'high', contentEncoding: 'aes128gcm',
    vapidDetails: { subject: config.publicUrl.origin.replace(/^http:/, 'https:'), publicKey: config.vapidPublicKey, privateKey: config.vapidPrivateKey },
  })
  const r = await fetch(endpoint, { method: 'POST', headers: req.headers as Record<string, string>, body: new Uint8Array(req.body), signal: AbortSignal.timeout(8000), redirect: 'error' })
  // Дозвіл відкликано або додаток видалено
  if (r.status === 404 || r.status === 410) return void (await tx.query('delete from push_subscriptions where endpoint = $1', [endpoint]))
  if (!r.ok) throw new Error(`Push ${new URL(endpoint).host}: ${r.status} ${(await r.text()).slice(0, 200)}`)
}
