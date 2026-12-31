import { randomUUID } from 'node:crypto'
import { Injectable, NotFoundException } from '@nestjs/common'
import type { Response } from 'express'
import { config } from '../common/config.js'
import { Db } from '../common/db.js'
import * as v from '../common/validate.js'
import { enqueue } from '../outbox/enqueue.js'
import { photoLink } from './link.js'
import { PhotoStorage } from './storage.js'

const MAX_BYTES = 400_000

/** Один рядок без керівних символів: нульовий байт PostgreSQL не приймає */
const line = (s: string) => s.replace(/[\p{Cc}\s]+/gu, ' ').trim().normalize('NFC')
export const title = (x: unknown, what: string) => {
  const s = typeof x === 'string' ? line(x) : ''
  return s.length >= 1 && s.length <= 60 ? s : v.bad(`${what}: від 1 до 60 символів`)
}
export const score = (x: unknown): number => (Number.isInteger(x) && (x as number) >= 0 && (x as number) <= 10 ? (x as number) : v.bad('Оцінка: ціле число від 0 до 10'))
/** Порожній коментар — це його відсутність */
export function comment(x: unknown): string | null {
  if (x === undefined || x === null) return null
  const s = typeof x === 'string' ? line(x) : v.bad('Некоректний коментар')
  return s.length <= 200 ? s || null : v.bad('Коментар: до 200 символів')
}
export function jpeg(x: unknown): Buffer {
  const m = typeof x === 'string' ? /^data:image\/jpeg;base64,([A-Za-z0-9+/]+={0,2})$/.exec(x) : null
  const b = m ? Buffer.from(m[1], 'base64') : Buffer.alloc(0)
  if (b.length < 4 || b.readUIntBE(0, 3) !== 0xffd8ff) v.bad('Очікується фото JPEG')
  return b.length <= MAX_BYTES ? b : v.bad('Фото завелике')
}

@Injectable()
export class PhotoFiles {
  constructor(private readonly db: Db, private readonly photos: PhotoStorage) {}
  private readonly cdn = config.photosCdn

  /** Повертає ключ, який треба записати в рядок не пізніше ніж за годину */
  async upload(photo: Buffer): Promise<string> {
    const key = `${randomUUID()}.jpg`
    // Спершу задача на прибирання: якщо запис рядка не вдасться або сервер впаде, файл не лишиться назавжди
    await enqueue(this.db.pool, 'photo.delete', { key }, `photo:${key}`, 3600)
    await this.photos.put(key, photo)
    return key
  }
  /** Доступ до фото перевіряє той, хто викликає */
  async send(res: Response, key: string) {
    // Посилання діє щонайменше годину, тому саме перенаправлення можна пам'ятати 10 хвилин
    if (this.cdn) return void res.set('Cache-Control', 'private, max-age=600').redirect(302, photoLink(this.cdn.url.href, this.cdn.secret, key))
    const photo = await this.photos.get(key)
    if (!photo) throw new NotFoundException('Файл фото не знайдено')
    // Фото ніколи не змінюється, а private не дає зберегти його спільним проксі
    res.set({ 'Content-Type': 'image/jpeg', 'Cache-Control': 'private, max-age=604800, immutable' }).end(photo)
  }
}
