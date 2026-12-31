import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import express, { type NextFunction, type Request, type Response } from 'express'
import { config } from './config.js'

/** Заголовки безпеки для всіх відповідей. Сторінки з листів замінюють CSP своєю, ще суворішою. */
export function securityHeaders(indexHtml: string) {
  const inline = [...indexHtml.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => `'sha256-${createHash('sha256').update(m[1]).digest('base64')}'`)
  const csp = ["default-src 'self'", ["script-src 'self'", ...inline].join(' '), "style-src 'self' 'unsafe-inline'", ["img-src 'self' data: blob: https://tile.openstreetmap.org", ...(config.photosCdn ? [config.photosCdn.url.origin] : [])].join(' '), "media-src 'self' blob:", "object-src 'none'", "base-uri 'none'", "form-action 'self'", "frame-ancestors 'none'"].join('; ')
  return (_req: Request, res: Response, next: NextFunction) => {
    res.set({ 'Content-Security-Policy': csp, 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'same-origin', 'Permissions-Policy': 'microphone=(self), camera=(), geolocation=(self)', 'Cross-Origin-Opener-Policy': 'same-origin' })
    if (config.secureCookies) res.set('Strict-Transport-Security', 'max-age=31536000')
    next()
  }
}

/** Друга лінія проти CSRF поруч із SameSite=Strict: браузер завжди додає Origin до запитів, що змінюють дані. */
export function sameOrigin(req: Request, res: Response, next: NextFunction) {
  const origin = req.headers.origin
  if (req.method !== 'GET' && req.method !== 'HEAD' && origin && origin !== config.publicUrl.origin) return void res.status(403).json({ error: 'Чужий сайт' })
  next()
}

export function readIndex(): string {
  const file = join(config.webRoot, 'index.html')
  return config.webRoot && existsSync(file) ? readFileSync(file, 'utf8') : ''
}
/** PWA з того самого домену, що й API. Невідомі шляхи віддають index.html: маршрути розбирає клієнт. */
export function web(indexHtml: string) {
  const files = express.static(config.webRoot, {
    index: false,
    // Лише файли з хешем в імені можна кешувати назавжди; sw.js і manifest мають оновлюватися
    setHeaders: (res, path) => void res.setHeader('Cache-Control', /[\\/]assets[\\/]/.test(path) ? 'public, max-age=31536000, immutable' : 'no-cache'),
  })
  return (req: Request, res: Response, next: NextFunction) => {
    if (req.path.startsWith('/api/') || (req.method !== 'GET' && req.method !== 'HEAD')) return next()
    files(req, res, () => {
      if (/\.\w+$/.test(req.path)) return void res.status(404).end()
      res.set('Cache-Control', 'no-cache').type('html').send(indexHtml)
    })
  }
}
