import { request as http } from 'node:http'
import { request as https } from 'node:https'
import type { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { Injectable, Logger, ServiceUnavailableException } from '@nestjs/common'
import { AwsClient } from 'aws4fetch'
import { config } from '../common/config.js'

/** Фото й відео в S3-сумісному сховищі: Cloudflare R2 у роботі, versitygw локально. Бакет приватний. */
@Injectable()
export class PhotoStorage {
  private readonly log = new Logger('Photos')
  private readonly s3 = config.photosS3
  private readonly client = new AwsClient({ accessKeyId: this.s3.accessKey, secretAccessKey: this.s3.secretKey, service: 's3', region: this.s3.region, retries: 2 })

  async put(key: string, photo: Buffer) {
    await this.request('PUT', key, { body: new Uint8Array(photo), headers: { 'content-type': 'image/jpeg' } })
  }
  async get(key: string): Promise<Buffer | null> {
    const res = await this.request('GET', key)
    return res.status === 404 ? null : Buffer.from(await res.arrayBuffer())
  }
  /** Видалення відсутнього файлу теж успішне, тому повторювати безпечно */
  async delete(key: string) {
    await this.request('DELETE', key)
  }

  async exists(key: string): Promise<boolean> {
    return (await this.request('HEAD', key)).ok
  }
  /** Потоком, бо відео до 100 МБ не можна тримати в пам'яті. fetch не вміє потік із відомою довжиною, а R2 її вимагає. */
  async upload(key: string, body: Readable, size: number, type: string) {
    const url = new URL(`${this.s3.endpoint}/${this.s3.bucket}/${key}`)
    const { headers } = await this.client.sign(url, { method: 'PUT', headers: { 'content-type': type } })
    try {
      await new Promise<void>((ok, fail) => {
        const up = (url.protocol === 'https:' ? https : http)(url, { method: 'PUT', headers: { ...Object.fromEntries(headers), 'content-length': size } }, (res) => {
          let text = ''
          res.setEncoding('utf8').on('data', (c: string) => { text += c }).on('error', fail)
            .on('end', () => (res.statusCode === 200 ? ok() : fail(new Error(`${res.statusCode} ${/<Code>(\w+)<\/Code>/.exec(text)?.[1] ?? ''}`))))
        })
        up.setTimeout(60_000, () => up.destroy(new Error('сховище не відповідає')))
        pipeline(body, up).catch(fail)
      })
    } catch (e) {
      // Людина закрила вікно або зник зв'язок: це не збій сховища
      if (!body.readableAborted) this.log.error(`PUT відео не вдалося: ${e instanceof Error ? e.message : String(e)}`)
      throw new ServiceUnavailableException('Не вдалося зберегти відео. Спробуй ще раз.')
    }
  }
  /** Частина файлу за заголовком Range: без неї iPhone не програє відео */
  async open(key: string, range: string | undefined, closed: AbortSignal) {
    const slow = new AbortController()
    const timer = setTimeout(() => slow.abort(), 15_000)
    try {
      return await this.client.fetch(`${this.s3.endpoint}/${this.s3.bucket}/${key}`, { headers: range ? { range } : {}, signal: AbortSignal.any([closed, slow.signal]) })
    } catch (e) {
      if (!closed.aborted) this.log.error(`GET відео не вдалося: ${e instanceof Error ? e.message : String(e)}`)
      throw new ServiceUnavailableException('Сховище відео тимчасово недоступне')
    } finally {
      clearTimeout(timer)
    }
  }

  private async request(method: string, key: string, init: { body?: Uint8Array<ArrayBuffer>; headers?: Record<string, string> } = {}) {
    let reason: string
    try {
      const res = await this.client.fetch(`${this.s3.endpoint}/${this.s3.bucket}/${key}`, { method, ...init, signal: AbortSignal.timeout(10_000) })
      if (res.ok) return res
      const text = await res.text()
      // Відсутній бакет теж дає 404, але це помилка налаштувань, а не відсутнє фото
      if (res.status === 404 && method !== 'PUT' && !text.includes('NoSuchBucket')) return res
      reason = `${res.status} ${/<Code>(\w+)<\/Code>/.exec(text)?.[1] ?? ''}`
    } catch (e) {
      reason = e instanceof Error ? e.message : String(e)
    }
    this.log.error(`${method} не вдалося: ${reason}`)
    throw new ServiceUnavailableException('Сховище фото тимчасово недоступне')
  }
}
