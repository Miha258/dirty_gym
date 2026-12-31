import 'reflect-metadata'
import { ConsoleLogger } from '@nestjs/common'
import { NestFactory } from '@nestjs/core'
import type { NestExpressApplication } from '@nestjs/platform-express'
import { AppModule } from './app.module.js'
import { config } from './common/config.js'
import { ErrorFilter } from './common/errors.js'
import { httpMetrics, serveMetrics } from './common/metrics.js'
import { readIndex, sameOrigin, securityHeaders, web } from './common/web.js'

const app = await NestFactory.create<NestExpressApplication>(AppModule, { bodyParser: false, logger: new ConsoleLogger({ json: process.env.NODE_ENV === 'production' }) })
app.set('trust proxy', config.trustProxyHops)
app.disable('x-powered-by')
const index = readIndex()
app.use(httpMetrics, securityHeaders(index), sameOrigin)
if (index) app.use(web(index))
app.useBodyParser('json', { limit: '1mb' })
app.useBodyParser('urlencoded', { limit: '10kb', extended: false })
app.useGlobalFilters(new ErrorFilter())
app.enableShutdownHooks()
serveMetrics().unref()
// Відео до 100 МБ через повільний мобільний інтернет не вкладається у звичні п'ять хвилин
app.getHttpServer().requestTimeout = 20 * 60_000
await app.listen(config.port)
