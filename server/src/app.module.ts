import { Module } from '@nestjs/common'
import { AccountController } from './account/account.controller.js'
import { AuthController } from './auth/auth.controller.js'
import { AuthService } from './auth/auth.service.js'
import { AuthIpLimit, RateLimit } from './auth/rate-limit.js'
import { SessionGuard, Sessions } from './auth/session.js'
import { BrosController } from './bros/bros.controller.js'
import { DirtController } from './bros/dirt.controller.js'
import { PushController } from './push/push.controller.js'
import { GoogleController } from './auth/google.controller.js'
import { DbModule } from './common/db.js'
import { HealthController } from './common/health.controller.js'
import { LeaderboardController } from './leaderboard/leaderboard.controller.js'
import { LeaderboardQueue } from './leaderboard/queue.js'
import { PlanController } from './plan/plan.controller.js'
import { PhotoFiles } from './photos/files.js'
import { PhotoStorage } from './photos/storage.js'
import { SyncController } from './sync/sync.controller.js'
import { SyncService } from './sync/sync.service.js'

@Module({ controllers: [AuthController, GoogleController], providers: [AuthService, RateLimit, AuthIpLimit, Sessions, SessionGuard], exports: [AuthService, RateLimit, Sessions, SessionGuard] })
class AuthModule {}
@Module({ imports: [AuthModule], controllers: [LeaderboardController], providers: [LeaderboardQueue], exports: [LeaderboardQueue] })
class LeaderboardModule {}
@Module({ imports: [AuthModule, LeaderboardModule], controllers: [SyncController], providers: [SyncService] })
class SyncModule {}
@Module({ imports: [AuthModule], controllers: [AccountController] })
class AccountModule {}
@Module({ providers: [PhotoStorage, PhotoFiles], exports: [PhotoFiles] })
class PhotosModule {}
@Module({ imports: [AuthModule, PhotosModule], controllers: [BrosController, DirtController, PushController, PlanController] })
class BrosModule {}

@Module({ imports: [DbModule, AuthModule, SyncModule, LeaderboardModule, AccountModule, BrosModule], controllers: [HealthController] })
export class AppModule {}
