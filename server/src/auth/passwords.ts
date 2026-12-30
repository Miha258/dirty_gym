import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto'
import { ServiceUnavailableException } from '@nestjs/common'

/** Рекомендація OWASP. Один хеш займає 128 МБ, тому одночасно рахуємо не більше двох на под. */
const N = 2 ** 17
const R = 8
const P = 1
const PARALLEL = 2
const QUEUE = 20

let running = 0
const waiting: (() => void)[] = []
async function slot<T>(fn: () => Promise<T>): Promise<T> {
  if (running >= PARALLEL) {
    if (waiting.length >= QUEUE) throw new ServiceUnavailableException('Забагато запитів, спробуй за хвилину')
    await new Promise<void>((r) => waiting.push(r)) // місце передає той, хто завершився
  } else running++
  try {
    return await fn()
  } finally {
    const next = waiting.shift()
    if (next) next()
    else running--
  }
}
const derive = (password: string, salt: Buffer, n: number, r: number, p: number) =>
  slot(() => new Promise<Buffer>((ok, fail) => scrypt(password.normalize('NFKC'), salt, 32, { N: n, r, p, maxmem: 256 * n * r }, (e, key) => (e ? fail(e) : ok(key)))))

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16)
  const key = await derive(password, salt, N, R, P)
  return `scrypt$${N}$${R}$${P}$${salt.toString('base64')}$${key.toString('base64')}`
}

/** Коли акаунта немає, рахуємо такий самий хеш: за часом відповіді не вгадати, чи email зареєстровано. */
const DUMMY = `scrypt$${N}$${R}$${P}$${Buffer.alloc(16).toString('base64')}$${Buffer.alloc(32).toString('base64')}`
export async function verifyPassword(password: string, stored: string | undefined): Promise<boolean> {
  const [, n, r, p, salt, key] = (stored ?? DUMMY).split('$')
  const actual = await derive(password, Buffer.from(salt, 'base64'), Number(n), Number(r), Number(p))
  return timingSafeEqual(actual, Buffer.from(key, 'base64')) && stored !== undefined
}
