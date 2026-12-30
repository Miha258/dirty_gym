import { Controller, Get } from '@nestjs/common'
import { Db } from './db.js'

@Controller('api/health')
export class HealthController {
  constructor(private readonly db: Db) {}
  /** Для зовнішнього моніторингу: 503, якщо база недоступна */
  @Get()
  async health() {
    await this.db.pool.query('select 1')
    return { status: 'ok' }
  }
  /** Для Kubernetes: без бази, інакше її перемикання прибрало б із балансувальника всі поди разом із PWA */
  @Get('live')
  live() {
    return { status: 'ok' }
  }
}
