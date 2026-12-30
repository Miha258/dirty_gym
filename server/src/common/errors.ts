import { type ArgumentsHost, Catch, type ExceptionFilter, HttpException, Logger } from '@nestjs/common'
import type { Response } from 'express'
import { isDbUnavailable } from './db.js'

/** Відповідь завжди { error }, без внутрішніх подробиць. */
@Catch()
export class ErrorFilter implements ExceptionFilter {
  private readonly log = new Logger('Http')
  catch(e: unknown, host: ArgumentsHost) {
    const res = host.switchToHttp().getResponse<Response>()
    if (res.headersSent) return
    if (e instanceof HttpException) {
      const body = e.getResponse()
      return void res.status(e.getStatus()).json({ error: typeof body === 'string' ? body : ((body as { message?: string }).message ?? e.message) })
    }
    // Помилки розбору тіла запиту від express: завеликий або зіпсований JSON
    const status = (e as { status?: unknown })?.status
    if (typeof status === 'number' && status >= 400 && status < 500) return void res.status(status).json({ error: 'Некоректний запит' })
    if (isDbUnavailable(e)) {
      this.log.warn(`База недоступна: ${(e as Error).message}`)
      return void res.status(503).set('Retry-After', '10').json({ error: 'Сервер тимчасово недоступний' })
    }
    this.log.error(e instanceof Error ? e.stack : String(e))
    res.status(500).json({ error: 'Внутрішня помилка сервера' })
  }
}
