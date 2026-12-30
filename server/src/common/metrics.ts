import http from 'node:http'
import type { NextFunction, Request, Response } from 'express'
import { collectDefaultMetrics, Gauge, Histogram, register } from 'prom-client'
import { config } from './config.js'

collectDefaultMetrics()
const duration = new Histogram({ name: 'http_request_duration_seconds', help: 'Тривалість запитів API', labelNames: ['method', 'route', 'status'], buckets: [0.01, 0.025, 0.05, 0.1, 0.15, 0.2, 0.35, 0.5, 1, 2.5, 5] })
export const outboxLag = new Gauge({ name: 'outbox_lag_seconds', help: 'Вік найстаршої задачі, готової до виконання' })
export const outboxFailed = new Gauge({ name: 'outbox_failed_jobs', help: 'Задачі, що вичерпали спроби' })

export function httpMetrics(req: Request, res: Response, next: NextFunction) {
  const stop = duration.startTimer({ method: req.method })
  // route.path — шаблон, а не сам URL, тому кількість міток обмежена
  res.on('finish', () => stop({ route: (req.route as { path?: string } | undefined)?.path ?? 'other', status: res.statusCode }))
  next()
}

/** Окремий порт: назовні його не публікує ні Ingress, ні Compose. */
export function serveMetrics(alive: () => boolean = () => true) {
  return http.createServer(async (req, res) => {
    if (req.url === '/live') return void res.writeHead(alive() ? 200 : 503).end()
    if (req.url !== '/metrics') return void res.writeHead(404).end()
    res.setHeader('content-type', register.contentType)
    res.end(await register.metrics())
  }).listen(config.metricsPort)
}
