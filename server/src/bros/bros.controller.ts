import { Body, ConflictException, Controller, Delete, Get, HttpCode, NotFoundException, Param, Post, Put, Query, Res, UseGuards } from '@nestjs/common'
import type { Response } from 'express'
import { RateLimit, tooMany } from '../auth/rate-limit.js'
import { type AuthUser, CurrentUser, SessionGuard } from '../auth/session.js'
import { Db, type Tx } from '../common/db.js'
import * as v from '../common/validate.js'
import { COMMENTS } from './dirt.controller.js'
import { bio, jpeg, PhotoFiles } from '../photos/files.js'
import { notify } from '../push/send.js'

const MAX_BROS = 200
const GYM_HOURS = 4
/** Коротші тренування — це проби й випадкові дотики, про них братві не дзвонимо */
const MIN_MINUTES = 5
const duration = (m: number) => [m >= 60 && `${Math.floor(m / 60)} год`, m % 60 > 0 && `${m % 60} хв`].filter(Boolean).join(' ')
/** GPS у приміщенні помиляється на десятки метрів, а зал буває великий */
const NEARBY_METERS = 300
/** Додаток оновлює позицію кожні 5 секунд; хто закрив екран, зникає майже одразу */
const NEARBY_SECONDS = 30
const FEED_PAGE = 20
/** Відкритий додаток питає стан кожні 15 секунд; два пропущені запити ще не офлайн */
const ONLINE_SECONDS = 40
const SEEN = `u.last_seen_at as seen_at, coalesce(u.last_seen_at > now() - interval '${ONLINE_SECONDS} seconds', false) as online`
const NO_BRO = 'Цієї людини немає у твоїй братві'
const NAME = `coalesce(u.name, 'Без імені')`
/** Початок ключа: нова аватарка має нову адресу, тому браузер може пам'ятати її довго */
const AVATAR = 'left(u.avatar_key, 8) as avatar'
/** Профіль бачать друзі й ті, кому людина сама надіслала заявку; $1 — той, хто дивиться, b — рядок bros */
const OPEN = `(b.status = 'accepted' or b.status = 'pending' and b.requested_by = b.bro_id)`
/** Дані про тренування читає функція, що сама перевіряє дружбу; межа навантаження як у рейтингу */
const SETS = `select *, case when reps = 1 then load when reps <= 15 then load * (1 + reps / 30.0) end as e1rm from bro_sets($1, $2) where load between 0 and 600`

@Controller('api/bros')
@UseGuards(SessionGuard)
export class BrosController {
  constructor(private readonly db: Db, private readonly limits: RateLimit, private readonly files: PhotoFiles) {}

  /** Усе для екрана «Братва», кнопки «Я в залі» й вікна із заявкою. Додаток питає це кожні 15 секунд. */
  @Get()
  async state(@CurrentUser() user: AuthUser, @Query('here') here: unknown) {
    // here=1 — додаток зараз на екрані. Запит у фоні, наприклад після сповіщення, заходом не рахуємо.
    if (here === '1') await this.db.pool.query(`update users set last_seen_at = now() where id = $1 and (last_seen_at is null or last_seen_at < now() - interval '10 seconds')`, [user.id])
    const [me, bros] = await Promise.all([
      this.db.pool.query(`select u.id, u.name, u.bio, ${AVATAR}, u.invite_code as code, p.since as gym_since, (select max(created_at) from month_posts where user_id = u.id) as posted_at from users u left join gym_presence p on p.user_id = u.id and p.until > now() where u.id = $1`, [user.id]),
      this.db.pool.query<{ status: string; mine: boolean }>(
        `select u.id, ${NAME} as name, case when ${OPEN} then left(u.avatar_key, 8) end as avatar, case when ${OPEN} then u.bio end as bio, b.status, b.requested_by = $1 as mine, case when b.status = 'accepted' then p.since end as gym_since,
           case when b.status = 'accepted' then u.last_seen_at end as seen_at, b.status = 'accepted' and coalesce(u.last_seen_at > now() - interval '${ONLINE_SECONDS} seconds', false) as online,
           case when b.status = 'accepted' and p.user_id is not null and g.user_id is not null then json_build_object('lat', g.lat, 'lon', g.lon) end as place
         from bros b join users u on u.id = b.bro_id left join gym_presence p on p.user_id = u.id and p.until > now()
           left join gym_places g on g.user_id = u.id and g.expires_at > now()
         where b.user_id = $1 and (b.status <> 'declined' or b.requested_by = $1) order by p.since is null, u.last_seen_at > now() - interval '${ONLINE_SECONDS} seconds' is not true, lower(u.name), u.id`, [user.id]),
    ])
    const pick = (f: (b: { status: string; mine: boolean }) => boolean) => bros.rows.filter(f).map(({ status: _s, mine: _m, ...b }) => b)
    // Відхилену заявку відправник бачить як «чекає»: про відмову не повідомляємо
    return { me: me.rows[0], bros: pick((b) => b.status === 'accepted'), incoming: pick((b) => b.status === 'pending' && !b.mine), outgoing: pick((b) => b.status !== 'accepted' && b.mine) }
  }

  @Put('me')
  @HttpCode(204)
  async profile(@CurrentUser() user: AuthUser, @Body() body: unknown, @Res({ passthrough: true }) res: Response) {
    const b = v.object(body)
    // Чого в запиті немає, те не змінюється; null прибирає
    const [name, about, photo] = [v.personName(b.name), b.bio === undefined ? undefined : bio(b.bio), b.avatar === undefined || b.avatar === null ? b.avatar : jpeg(b.avatar)]
    if (photo) await this.limit(res, `avatar:${user.id}`, 30, 3600)
    const key = photo ? await this.files.upload(photo) : null
    await this.db.pool.query('update users set name = $2, bio = case when $3 then $4 else bio end, avatar_key = case when $5 then $6 else avatar_key end where id = $1', [user.id, name, about !== undefined, about ?? null, photo !== undefined, key])
  }

  /** Чужа й відсутня аватарка виглядають однаково */
  @Get('people/:id/avatar')
  async avatar(@CurrentUser() user: AuthUser, @Param('id') id: string, @Res() res: Response) {
    const { rows } = v.isUuid(id) ? await this.db.pool.query<{ avatar_key: string }>(
      `select avatar_key from users where id = $2 and avatar_key is not null and ($1 = $2 or exists (select 1 from bros b where b.user_id = $1 and b.bro_id = $2 and ${OPEN}))`, [user.id, id]) : { rows: [] }
    if (!rows[0]) throw new NotFoundException('Фото немає')
    await this.files.send(res, rows[0].avatar_key)
  }

  // ── Заявки ──────────────────────────────────────────────────────────────

  @Get('invite/:code')
  async invite(@CurrentUser() user: AuthUser, @Param('code') code: string, @Res({ passthrough: true }) res: Response) {
    await this.limit(res, `invite:${user.id}`, 60, 3600)
    const u = await this.byCode(code)
    return { id: u.id, name: u.name, me: u.id === user.id }
  }

  /** Додати можна за посиланням людини або коли обидва відкрили «Братва поруч» */
  @Post('requests')
  @HttpCode(200)
  async request(@CurrentUser() user: AuthUser, @Body() body: unknown, @Res({ passthrough: true }) res: Response) {
    const b = v.object(body)
    await this.limit(res, `bro:${user.id}`, 60, 3600)
    const target = b.code !== undefined ? (await this.byCode(v.text(b.code, 'code', 40))).id : await this.nearbyPerson(user.id, b.nearby)
    if (target === user.id) throw new ConflictException('Це твоє посилання. Надішли його комусь іншому.')
    const status = await this.db.tx(async (tx) => {
      const old = await this.lockPair(tx, user.id, target)
      if (old?.status === 'accepted') return 'accepted'
      if (old?.status === 'pending' && old.requested_by !== user.id) { await this.accept(tx, user.id, target); return 'accepted' }
      // Після відмови тиждень не турбуємо людину знову
      if (old && old.requested_by === user.id && (old.status === 'pending' || old.recent)) return 'pending'
      await this.checkRoom(tx, user.id)
      await tx.query(
        `insert into friendships (low, high, requested_by, status) values (least($1::uuid, $2::uuid), greatest($1::uuid, $2::uuid), $1, 'pending')
         on conflict (low, high) do update set requested_by = excluded.requested_by, status = 'pending', updated_at = now()`, [user.id, target])
      const name = await this.name(tx, user.id)
      await notify(tx, [target], { kind: 'request', title: `${name} хоче в братву`, body: 'Прийняти чи відхилити?', url: '/app/bros', tag: `request:${user.id}`, from: user.id }, 3 * 86_400)
      return 'pending'
    })
    return { status }
  }

  @Post('requests/:id/:answer')
  @HttpCode(204)
  async answer(@CurrentUser() user: AuthUser, @Param('id') id: string, @Param('answer') answer: string) {
    if (!v.isUuid(id) || (answer !== 'accept' && answer !== 'decline')) throw new NotFoundException('Заявки вже немає')
    await this.db.tx(async (tx) => {
      const old = await this.lockPair(tx, user.id, id)
      if (answer === 'accept' && old?.status === 'accepted') return
      if (old?.status !== 'pending' || old.requested_by === user.id) throw new NotFoundException('Заявки вже немає')
      if (answer === 'accept') return this.accept(tx, user.id, id)
      await tx.query(`update friendships set status = 'declined', updated_at = now() where low = least($1::uuid, $2::uuid) and high = greatest($1::uuid, $2::uuid)`, [user.id, id])
    })
  }

  /** Прибрати друга або скасувати свою заявку. Відмову не чіпаємо, інакше заявку можна було б надсилати без кінця */
  @Delete(':id')
  @HttpCode(204)
  async remove(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    if (!v.isUuid(id)) throw new NotFoundException(NO_BRO)
    await this.db.pool.query(`delete from friendships where low = least($1::uuid, $2::uuid) and high = greatest($1::uuid, $2::uuid) and (status = 'accepted' or (status = 'pending' and requested_by = $1))`, [user.id, id])
  }

  // ── Зал і «поруч» ───────────────────────────────────────────────────────

  @Put('gym')
  @HttpCode(204)
  async gym(@CurrentUser() user: AuthUser, @Body() body: unknown) {
    const { here, minutes } = v.object(body)
    if (typeof here !== 'boolean') v.bad('here: true або false')
    if (!here) {
      const spent = minutes === undefined ? 0 : Math.round(v.number(minutes, 'minutes', 0, 100_000))
      return this.db.tx(async (tx) => {
        await tx.query('delete from gym_places where user_id = $1', [user.id])
        // Лише хто справді був у залі: повторний запит нікого не потривожить
        const left = (await tx.query('update gym_presence set until = now() where user_id = $1 and until > now()', [user.id])).rowCount
        if (!left || spent < MIN_MINUTES || spent > 24 * 60) return
        const { rows: bros } = await tx.query<{ bro_id: string }>(`select bro_id from bros where user_id = $1 and status = 'accepted'`, [user.id])
        await notify(tx, bros.map((b) => b.bro_id), { kind: 'gym', title: `${await this.name(tx, user.id)}: тренування завершено`, body: `${duration(spent)} у залі`, url: '/app/bros', tag: `gym:${user.id}`, from: user.id }, 3600)
      })
    }
    await this.db.tx(async (tx) => {
      // Блокування користувача: два швидкі дотики не мають надіслати два сповіщення
      await tx.query('select 1 from users where id = $1 for no key update', [user.id])
      const quiet = (await tx.query(`select 1 from gym_presence where user_id = $1 and notified_at > now() - interval '1 hour'`, [user.id])).rowCount
      await tx.query(
        `insert into gym_presence as p (user_id, since, until, notified_at) values ($1, now(), now() + make_interval(hours => $2), now())
         on conflict (user_id) do update set
           since = case when p.until > now() then p.since else now() end, until = excluded.until,
           notified_at = case when p.notified_at < now() - interval '1 hour' then now() else p.notified_at end`, [user.id, GYM_HOURS])
      // Не частіше разу на годину: випадкові дотики не мають засипати друзів
      if (quiet) return
      const { rows: bros } = await tx.query<{ bro_id: string }>(`select bro_id from bros where user_id = $1 and status = 'accepted'`, [user.id])
      const name = await this.name(tx, user.id)
      await notify(tx, bros.map((b) => b.bro_id), { kind: 'gym', title: `${name} у залі`, body: 'Тренування почалося. Підтягуйся!', url: `/app/bros?person=${user.id}`, tag: `gym:${user.id}`, from: user.id }, 3600)
    })
  }

  /** Точка на карті для братви. Живе не довше за позначку «в залі»; хто не в залі, того місця не зберігаємо. */
  @Put('gym/place')
  @HttpCode(204)
  async place(@CurrentUser() user: AuthUser, @Body() body: unknown) {
    const b = v.object(body)
    // Чотири знаки після коми ≈ 10 м: щоб знайти зал, досить
    const [lat, lon] = [v.number(b.lat, 'lat', -90, 90), v.number(b.lon, 'lon', -180, 180)].map((x) => Math.round(x * 1e4) / 1e4)
    await this.db.pool.query(
      `insert into gym_places (user_id, lat, lon, expires_at) select user_id, $2, $3, until from gym_presence where user_id = $1 and until > now()
       on conflict (user_id) do update set lat = excluded.lat, lon = excluded.lon, expires_at = excluded.expires_at`, [user.id, lat, lon])
  }

  @Delete('gym/place')
  @HttpCode(204)
  async hidePlace(@CurrentUser() user: AuthUser) {
    await this.db.pool.query('delete from gym_places where user_id = $1', [user.id])
  }

  /** Бачать одне одного лише ті, хто зараз тримає цей екран відкритим. Відстань і координати не віддаємо. */
  @Post('nearby')
  @HttpCode(200)
  async nearby(@CurrentUser() user: AuthUser, @Body() body: unknown, @Res({ passthrough: true }) res: Response) {
    const b = v.object(body)
    const [lat, lon] = [v.number(b.lat, 'lat', -90, 90), v.number(b.lon, 'lon', -180, 180)]
    await this.limit(res, `nearby:${user.id}`, 200, 900)
    await this.db.pool.query(
      `insert into nearby (user_id, lat, lon, expires_at) values ($1, $2, $3, now() + make_interval(secs => $4))
       on conflict (user_id) do update set lat = excluded.lat, lon = excluded.lon, expires_at = excluded.expires_at`, [user.id, lat, lon, NEARBY_SECONDS])
    return { people: await this.around(user.id) }
  }
  @Delete('nearby/me')
  @HttpCode(204)
  async hide(@CurrentUser() user: AuthUser) {
    await this.db.pool.query('delete from nearby where user_id = $1', [user.id])
  }

  // ── Дашборд ─────────────────────────────────────────────────────────────

  @Get('dashboard')
  async dashboard(@CurrentUser() user: AuthUser, @Query('days') daysParam: unknown) {
    const days = daysParam === undefined || daysParam === '7' ? 7 : daysParam === '30' ? 30 : v.bad('days: 7 або 30')
    const { rows } = await this.db.pool.query(
      `select u.id, ${NAME} as name, u.id = $1 as me, coalesce(t.workouts, 0) as workouts, round(coalesce(t.tonnage, 0))::float8 as tonnage
       from (select $1::uuid as id union select bro_id from bros where user_id = $1 and status = 'accepted') p join users u using (id)
       left join (select user_id, count(distinct workout_id)::int as workouts, sum(load * reps) filter (where external) as tonnage from (${SETS}) s group by user_id) t on t.user_id = u.id
       order by lower(u.name), u.id`, [user.id, days])
    return { days, people: rows }
  }

  /**
   * Прев'ю друга (або себе): 30 днів, найкращі силові за 90 днів, останній прогрес за місяць.
   * Силові й тоннаж лише з вагою снаряда: з підтягувань можна було б вирахувати вагу тіла.
   */
  @Get('people/:id')
  async person(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    if (!v.isUuid(id) || (id !== user.id && !(await this.isBro(user.id, id)))) throw new NotFoundException(NO_BRO)
    const [who, month, lifts, post] = await Promise.all([
      this.db.pool.query(`select u.id, ${NAME} as name, u.bio, ${AVATAR}, ${SEEN}, p.since as gym_since from users u left join gym_presence p on p.user_id = u.id and p.until > now() where u.id = $1`, [id]),
      this.db.pool.query(`select count(distinct workout_id)::int as workouts, round(coalesce(sum(load * reps) filter (where external), 0))::float8 as tonnage, max(at) as last_at from (${SETS}) s where user_id = $3`, [user.id, 30, id]),
      this.db.pool.query(`select exercise as name, round(max(e1rm)::numeric, 1)::float8 as e1rm from (${SETS}) s where user_id = $3 and external and e1rm > 0 group by exercise order by max(e1rm) desc limit 6`, [user.id, 90, id]),
      this.db.pool.query('select month::text, weight_from, weight_to, workouts, tonnage, sets, lifts, created_at from month_posts where user_id = $1 order by month desc limit 1', [id]),
    ])
    return { ...who.rows[0], me: id === user.id, month: month.rows[0], lifts: lifts.rows, post: post.rows[0] ?? null }
  }

  /**
   * Стрічка «Грязнульки»: фото-пости й підсумки місяця, якими людина поділилась сама. Тренувань тут немає.
   * before — позначка останньої отриманої події; photos=1 надсилає додаток, який уміє показувати фото.
   */
  @Get('feed')
  async feed(@CurrentUser() user: AuthUser, @Query('before') before: unknown, @Query('photos') photos: unknown) {
    const cursor = before === undefined ? null : typeof before === 'string' ? /^(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z)\|([\w:-]{1,200})$/.exec(before) : v.bad('before')
    if (before !== undefined && (!cursor || Number.isNaN(Date.parse(cursor[1])))) v.bad('before')
    const { rows } = await this.db.pool.query<{ key: string; at: Date }>(
      `with people as (
         select $1::uuid as user_id union select bro_id from bros where user_id = $1 and status = 'accepted'
       ), page as (
         select * from (
           select 'photo' as kind, 'p:' || d.id as key, d.user_id, date_trunc('milliseconds', d.created_at) as at, d.id as post, null::date as month from people join dirt_posts d using (user_id) where $5
           union all
           select 'month', 'm:' || m.user_id || ':' || m.month, m.user_id, date_trunc('milliseconds', m.created_at), null, m.month from people join month_posts m using (user_id)
         ) e where $2::timestamptz is null or (e.at, e.key) < ($2, $3::text) order by e.at desc, e.key desc limit $4
       )
       select f.kind, f.key, f.at, u.id as user_id, ${NAME} as name, ${AVATAR}, u.id = $1 as me, case f.kind
         when 'photo' then (select jsonb_build_object('id', d.id, 'name', d.name, 'author_score', d.author_score, 'author_comment', d.author_comment, 'video', d.video_key is not null, 'comments', ${COMMENTS}, 'votes', count(s.score), 'average', coalesce(avg(s.score), 0)::float8, 'my_score', max(s.score) filter (where s.user_id = $1)) from dirt_posts d left join dirt_scores s on s.post_id = d.id where d.id = f.post group by d.id)
         else (select jsonb_build_object('month', m.month, 'weight_from', m.weight_from, 'weight_to', m.weight_to, 'workouts', m.workouts, 'tonnage', m.tonnage, 'sets', m.sets, 'lifts', m.lifts) from month_posts m where m.user_id = f.user_id and m.month = f.month)
       end as data
       from page f join users u on u.id = f.user_id order by f.at desc, f.key desc`,
      [user.id, cursor?.[1] ?? null, cursor?.[2] ?? null, FEED_PAGE, photos === '1'])
    const last = rows.at(-1)
    return { items: rows, next: rows.length === FEED_PAGE && last ? `${last.at.toISOString()}|${last.key}` : null }
  }

  // ── Прогрес за місяць ───────────────────────────────────────────────────

  /** Числа рахує додаток, людина сама обирає, які показати; null = не показувати. Один допис на місяць, повторний замінює. До третього числа підсумок іде за минулий місяць. */
  @Put('month')
  @HttpCode(204)
  async post(@CurrentUser() user: AuthUser, @Body() body: unknown) {
    const b = v.object(body)
    const kg = (x: unknown, name: string) => (x === null ? null : v.number(x, name, 20, 400))
    const [from, to] = [kg(b.weight_from, 'weight_from'), kg(b.weight_to, 'weight_to')]
    if ((from === null) !== (to === null)) v.bad('Потрібні обидві ваги або жодної')
    const optional = (x: unknown, name: string, max: number) => (x === null || x === undefined ? null : v.number(x, name, 0, max))
    const [workouts, tonnage, sets] = [optional(b.workouts, 'workouts', 200), optional(b.tonnage, 'tonnage', 10_000_000), optional(b.sets, 'sets', 10_000)]
    if (!Array.isArray(b.lifts) || b.lifts.length > 6 || (!b.lifts.length && from === null && !workouts && !tonnage && !sets)) v.bad('Некоректне поле lifts')
    const lifts = (b.lifts as unknown[]).map((x) => { const l = v.object(x); return { name: v.text(l.name, 'name', 80), from: v.number(l.from, 'from', 0, 1000), to: v.number(l.to, 'to', 0, 1000), weight: optional(l.weight, 'weight', 1000), reps: optional(l.reps, 'reps', 1000) } })
    await this.db.tx(async (tx) => {
      const { rows } = await tx.query<{ fresh: boolean }>(
        `insert into month_posts (user_id, month, weight_from, weight_to, workouts, lifts, tonnage, sets) values ($1, date_trunc('month', now() at time zone 'Europe/Kyiv' - interval '3 days')::date, $2, $3, $4, $5, $6, $7)
         on conflict (user_id, month) do update set weight_from = excluded.weight_from, weight_to = excluded.weight_to, workouts = excluded.workouts, lifts = excluded.lifts, tonnage = excluded.tonnage, sets = excluded.sets, created_at = now()
         returning xmax = 0 as fresh`, [user.id, from, to, workouts && Math.round(workouts), JSON.stringify(lifts), tonnage, sets && Math.round(sets)])
      if (!rows[0].fresh) return
      const { rows: bros } = await tx.query<{ bro_id: string }>(`select bro_id from bros where user_id = $1 and status = 'accepted'`, [user.id])
      await notify(tx, bros.map((x) => x.bro_id), { kind: 'month', title: `${await this.name(tx, user.id)}: прогрес за місяць`, body: 'Глянь, що змінилося', url: `/app/feed?person=${user.id}`, tag: `month:${user.id}`, from: user.id }, 86_400)
    })
  }
  @Delete('month/latest')
  @HttpCode(204)
  async unpost(@CurrentUser() user: AuthUser) {
    await this.db.pool.query('delete from month_posts where user_id = $1 and month = (select max(month) from month_posts where user_id = $1)', [user.id])
  }

  // ── Спільне ─────────────────────────────────────────────────────────────

  private async limit(res: Response, key: string, max: number, seconds: number) {
    const wait = await this.limits.hit(key, max, seconds)
    if (wait) tooMany(res, wait)
  }
  private async byCode(code: string) {
    const { rows } = await this.db.pool.query<{ id: string; name: string }>(`select u.id, ${NAME} as name from users u where u.invite_code = $1`, [code.trim().toLowerCase()])
    if (!rows[0]) throw new NotFoundException('Посилання не діє. Попроси нове.')
    return rows[0]
  }
  private async around(userId: string) {
    const { rows } = await this.db.pool.query<{ id: string }>(
      `select u.id, ${NAME} as name, case when b.status = 'accepted' then 'accepted' when b.requested_by = $1 then 'sent' when b.status = 'pending' then 'incoming' else 'none' end as status
       from nearby me join nearby n on n.user_id <> me.user_id and n.expires_at > now() and abs(n.lat - me.lat) < 0.01
       join users u on u.id = n.user_id left join bros b on b.user_id = $1 and b.bro_id = n.user_id
       where me.user_id = $1 and me.expires_at > now()
         and 2 * 6371000 * asin(least(1, sqrt(power(sin(radians(n.lat - me.lat) / 2), 2) + cos(radians(me.lat)) * cos(radians(n.lat)) * power(sin(radians(n.lon - me.lon) / 2), 2)))) <= $2
       order by lower(u.name), u.id limit 50`, [userId, NEARBY_METERS])
    return rows
  }
  private async nearbyPerson(userId: string, id: unknown): Promise<string> {
    if (!v.isUuid(id) || !(await this.around(userId)).some((p) => p.id === id)) throw new NotFoundException('Людини вже немає поруч')
    return id
  }
  private async isBro(userId: string, id: string) {
    return (await this.db.pool.query(`select 1 from bros where user_id = $1 and bro_id = $2 and status = 'accepted'`, [userId, id])).rowCount === 1
  }
  private async name(tx: Tx, userId: string) {
    return (await tx.query<{ name: string }>(`select ${NAME} as name from users u where u.id = $1`, [userId])).rows[0].name
  }
  /** Два одночасні запити однієї пари йдуть по черзі, навіть коли рядка ще немає */
  private async lockPair(tx: Tx, a: string, b: string) {
    await tx.query('select pg_advisory_xact_lock(hashtextextended(least($1::uuid, $2::uuid)::text || greatest($1::uuid, $2::uuid)::text, 5))', [a, b])
    return (await tx.query<{ status: 'pending' | 'accepted' | 'declined'; requested_by: string; recent: boolean }>(
      `select status, requested_by, updated_at > now() - interval '7 days' as recent from friendships where low = least($1::uuid, $2::uuid) and high = greatest($1::uuid, $2::uuid)`, [a, b])).rows[0]
  }
  private async checkRoom(tx: Tx, userId: string) {
    const { rows } = await tx.query<{ n: number }>(`select count(*)::int as n from bros where user_id = $1 and (status = 'accepted' or requested_by = $1)`, [userId])
    if (rows[0].n >= MAX_BROS) throw new ConflictException(`У братві може бути до ${MAX_BROS} людей`)
  }
  private async accept(tx: Tx, userId: string, id: string) {
    await this.checkRoom(tx, userId)
    await tx.query(`update friendships set status = 'accepted', updated_at = now() where low = least($1::uuid, $2::uuid) and high = greatest($1::uuid, $2::uuid)`, [userId, id])
    await notify(tx, [id], { kind: 'accepted', title: `${await this.name(tx, userId)} тепер у твоїй братві`, body: 'Дивіться прогрес одне одного в дашборді', url: `/app/bros?person=${userId}`, tag: `accepted:${userId}`, from: userId }, 86_400)
  }
}
