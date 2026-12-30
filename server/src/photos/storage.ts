import { Injectable, Logger, ServiceUnavailableException } from '@nestjs/common'
import { AwsClient } from 'aws4fetch'
import { config } from '../common/config.js'

/** Фото в S3-сумісному сховищі: Cloudflare R2 у роботі, versitygw локально. Бакет приватний. */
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
