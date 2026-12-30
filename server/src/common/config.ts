function required(name: string): string {
  const v = process.env[name]
  if (!v) throw new Error(`Не задано змінну середовища ${name}`)
  return v
}
const int = (name: string, fallback: number) => {
  const v = Number(process.env[name] ?? fallback)
  if (!Number.isInteger(v) || v < 0) throw new Error(`${name} має бути цілим числом`)
  return v
}

/** Читається ліниво: воркеру й міграціям не потрібні всі змінні API. */
export const config = {
  get databaseUrl() { return required('DATABASE_URL') },
  /** Публічна адреса, з неї будуються посилання в листах і перевіряється Origin */
  get publicUrl() { return new URL(required('PUBLIC_URL')) },
  get port() { return int('PORT', 3100) },
  get metricsPort() { return int('METRICS_PORT', 9464) },
  get dbPool() { return int('DB_POOL', 10) },
  /** Скільки проксі перед сервером дописують X-Forwarded-For. 0 = жодного, заголовку не віримо */
  get trustProxyHops() { return int('TRUST_PROXY_HOPS', 0) },
  get webRoot() { return process.env.WEB_ROOT ?? '' },
  /** Порожньо = листи пишуться в лог. Лише для розробки. */
  get smtpUrl() { return process.env.SMTP_URL ?? '' },
  /** MAIL=off: реєстрація без підтвердження, жодних листів */
  get mailEnabled() { return process.env.MAIL !== 'off' },
  get mailFrom() { return process.env.MAIL_FROM ?? 'Dirty Gym <noreply@localhost>' },
  /** Сховище фото груп, S3-сумісне */
  get photosS3() {
    return {
      endpoint: required('PHOTOS_S3_ENDPOINT').replace(/\/+$/, ''), bucket: required('PHOTOS_S3_BUCKET'), region: process.env.PHOTOS_S3_REGION || 'auto',
      accessKey: required('PHOTOS_S3_ACCESS_KEY'), secretKey: required('PHOTOS_S3_SECRET_KEY'),
    }
  },
  /** CDN перед сховищем. null = фото віддає сам API */
  get photosCdn() { return process.env.PHOTOS_URL ? { url: new URL(process.env.PHOTOS_URL), secret: required('PHOTOS_SIGNING_KEY') } : null },
  get secureCookies() { return this.publicUrl.protocol === 'https:' },
}
