import { Body, Controller, Get, HttpCode, Post, Query, UseGuards } from '@nestjs/common'
import { type AuthUser, CurrentUser, SessionGuard } from '../auth/session.js'
import * as v from '../common/validate.js'
import { SyncService } from './sync.service.js'
import { cleanRows, MAX_ROWS, tableName } from './tables.js'

@Controller('api/sync')
@UseGuards(SessionGuard)
export class SyncController {
  constructor(private readonly sync: SyncService) {}

  @Post('push')
  @HttpCode(200)
  push(@CurrentUser() user: AuthUser, @Body() body: unknown) {
    const b = v.object(body)
    const table = tableName(b.table)
    return this.sync.push(user.id, table, cleanRows(table, b.rows))
  }

  @Get('pull')
  pull(@CurrentUser() user: AuthUser, @Query('table') table: unknown, @Query('since') since: unknown, @Query('limit') limit: unknown) {
    return this.sync.pull(user.id, tableName(table), typeof since === 'string' ? since : undefined, Number(limit) || MAX_ROWS)
  }
}
