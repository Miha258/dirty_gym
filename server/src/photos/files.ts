import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { Injectable, NotFoundException, PayloadTooLargeException, ServiceUnavailableException } from '@nestjs/common'
import type { Request, Response } from 'express'
import { config } from '../common/config.js'
import { Db } from '../common/db.js'
import * as v from '../common/validate.js'
import { enqueue } from '../outbox/enqueue.js'
import { photoLink } from './link.js'
import { PhotoStorage } from './storage.js'

const MAX_BYTES = 400_000
const MAX_VIDEO_BYTES = 100_000_000
const VIDEO_KEY = /^[0-9a-f-]{36}\.mp4$/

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
/** Порожній опис — це його відсутність */
export function bio(x: unknown): string | null {
  const s = x === null ? '' : typeof x === 'string' ? line(x) : v.bad('Некоректний опис')
  return s.length <= 160 ? s || null : v.bad('Опис: до 160 символів')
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
  /** Тіло запиту — сам файл MP4 або MOV. Ключ випадковий, тому вказати чуже відео у своєму пості не вийде. */
  async uploadVideo(req: Request): Promise<string> {
    const size = Number(req.headers['content-length'])
    if (!Number.isInteger(size) || size < 1000) v.bad('Очікується відео MP4 або MOV')
    if (size > MAX_VIDEO_BYTES) throw new PayloadTooLargeException('Відео завелике: можна до 100 МБ')
    let head: Buffer | null
    while (!(head = req.read(12) as Buffer | null)) { if (req.readableEnded || req.destroyed) v.bad('Очікується відео MP4 або MOV'); await once(req, 'readable') }
    if (head.toString('latin1', 4, 8) !== 'ftyp') v.bad('Очікується відео MP4 або MOV')
    req.unshift(head)
    const key = `${randomUUID()}.mp4`
    await enqueue(this.db.pool, 'photo.delete', { key }, `photo:${key}`, 3600)
    await this.photos.upload(key, req, size, 'video/mp4')
    return key
  }
  /** Відео, яке щойно завантажили. Прибирання забирає файл, якщо пост не створили за годину. */
  async videoKey(x: unknown): Promise<string | null> {
    if (x === undefined || x === null) return null
    if (typeof x !== 'string' || !VIDEO_KEY.test(x)) return v.bad('Некоректне відео')
    return (await this.photos.exists(x)) ? x : v.bad('Відео треба завантажити ще раз')
  }
  /** Відео завжди йде через API: Worker уміє лише фото, бо не підтримує перемотки */
  async sendVideo(req: Request, res: Response, key: string) {
    const closed = new AbortController()
    res.on('close', () => closed.abort())
    const range = /^bytes=(\d+-\d*|-\d+)$/.exec(req.headers.range ?? '')?.[0]
    const file = await this.photos.open(key, range, closed.signal)
    if (file.status === 404) throw new NotFoundException('Файл відео не знайдено')
    if (![200, 206, 416].includes(file.status)) throw new ServiceUnavailableException('Сховище відео тимчасово недоступне')
    res.status(file.status).set({ 'Accept-Ranges': 'bytes', 'Cache-Control': 'private, max-age=604800, immutable' })
    const part = file.headers.get('content-range')
    if (part) res.set('Content-Range', part)
    if (file.status === 416 || !file.body) return void res.end()
    // MOV з iPhone — той самий контейнер, але Chrome відкриває його лише як mp4
    res.set('Content-Type', 'video/mp4')
    const length = file.headers.get('content-length')
    if (length) res.set('Content-Length', length)
    // Обрив — звична річ: програвач сам закриває з'єднання, коли перемотують
    await pipeline(Readable.fromWeb(file.body as Parameters<typeof Readable.fromWeb>[0]), res).catch(() => {})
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
