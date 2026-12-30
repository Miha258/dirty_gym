import { createHmac } from 'node:crypto'

const HOUR = 3600
/**
 * Тимчасове посилання на фото в CDN; підпис перевіряє deploy/photos-worker/worker.ts.
 * Строк (1–2 години) округлено до години: протягом години посилання те саме, тож браузер бере фото з кешу.
 */
export function photoLink(base: string, secret: string, key: string, now = Date.now()): string {
  const exp = (Math.floor(now / 1000 / HOUR) + 2) * HOUR
  return new URL(`/${key}?exp=${exp}&sig=${createHmac('sha256', secret).update(`${key}:${exp}`).digest('base64url')}`, base).href
}
