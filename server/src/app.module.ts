import { Module } from '@nestjs/common'
import { AccountController } from './account/account.controller.js'
import { AuthController } from './auth/auth.controller.js'
import { AuthService } from './auth/auth.service.js'
import { AuthIpLimit, RateLimit } from './auth/rate-limit.js'
import { SessionGuard, Sessions } from './auth/session.js'
import { DbModule } from './common/db.js'
import { DumbbellsController } from './dumbbells/dumbbells.controller.js'
import { HealthController } from './common/health.controller.js'
import { LeaderboardController } from './leaderboard/leaderboard.controller.js'
import { LeaderboardQueue } from './leaderboard/queue.js'
import { PhotoStorage } from './photos/storage.js'
import { SyncController } from './sync/sync.controller.js'
import { SyncService } from './sync/sync.service.js'

@Module({ controllers: [AuthController], providers: [AuthService, RateLimit, AuthIpLimit, Sessions, SessionGuard], exports: [AuthService, RateLimit, Sessions, SessionGuard] })
class AuthModule {}
@Module({ imports: [AuthModule], controllers: [LeaderboardController], providers: [LeaderboardQueue], exports: [LeaderboardQueue] })
class LeaderboardModule {}
@Module({ imports: [AuthModule, LeaderboardModule], controllers: [SyncController], providers: [SyncService] })
class SyncModule {}
@Module({ imports: [AuthModule], controllers: [AccountController] })
class AccountModule {}
@Module({ imports: [AuthModule], controllers: [DumbbellsController], providers: [PhotoStorage] })
class DumbbellsModule {}

@Module({ imports: [DbModule, AuthModule, SyncModule, LeaderboardModule, AccountModule, DumbbellsModule], controllers: [HealthController] })
export class AppModule {}
