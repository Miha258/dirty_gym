import { randomInt, randomUUID } from 'node:crypto'
import { Body, ConflictException, Controller, Delete, ForbiddenException, Get, HttpCode, NotFoundException, Param, Post, Put, Query, Res, UseGuards } from '@nestjs/common'
import type { Response } from 'express'
import { RateLimit, tooMany } from '../auth/rate-limit.js'
import { type AuthUser, CurrentUser, SessionGuard } from '../auth/session.js'
import { Db, type Tx } from '../common/db.js'
import { config } from '../common/config.js'
import * as v from '../common/validate.js'
import { enqueue } from '../outbox/enqueue.js'
import { photoLink } from '../photos/link.js'
import { PhotoStorage } from '../photos/storage.js'

const MAX_GROUPS = 10
const MAX_MEMBERS = 30
const MAX_IN_GROUP = 300
/** На акаунт у всіх групах разом: до 40 МБ у сховищі */
const MAX_PHOTOS = 100
const MAX_PHOTO_BYTES = 400_000
const NO_GROUP = 'Групу не знайдено'
const NO_DUMBBELL = 'Гантелю не знайдено'

/** Без 0/O та 1/I/L: код диктують уголос */
const ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ'
const newCode = () => Array.from({ length: 10 }, () => ALPHABET[randomInt(ALPHABET.length)]).join('')
const pgCode = (e: unknown) => (e as { code?: string }).code

const title = (x: unknown, what: string) => {
  const s = typeof x === 'string' ? x.trim().normalize('NFC') : ''
  return s.length >= 1 && s.length <= 60 ? s : v.bad(`${what}: від 1 до 60 символів`)
}
const score = (x: unknown): number => (Number.isInteger(x) && (x as number) >= 0 && (x as number) <= 10 ? (x as number) : v.bad('Оцінка: ціле число від 0 до 10'))
function jpeg(x: unknown): Buffer {
  const m = typeof x === 'string' ? /^data:image\/jpeg;base64,([A-Za-z0-9+/]+={0,2})$/.exec(x) : null
  const b = m ? Buffer.from(m[1], 'base64') : Buffer.alloc(0)
  if (b.length < 4 || b.readUIntBE(0, 3) !== 0xffd8ff) v.bad('Очікується фото JPEG')
  return b.length <= MAX_PHOTO_BYTES ? b : v.bad('Фото завелике')
}

@Controller('api/dumbbell-groups')
@UseGuards(SessionGuard)
export class DumbbellsController {
  constructor(private readonly db: Db, private readonly limits: RateLimit, private readonly photos: PhotoStorage) {}
  private readonly cdn = config.photosCdn

  @Get()
  async list(@CurrentUser() user: AuthUser) {
    const { rows } = await this.db.pool.query('select g.id, g.name from dumbbell_group_members m join dumbbell_groups g on g.id = m.group_id where m.user_id = $1 order by m.joined_at', [user.id])
    return { groups: rows }
  }

  @Post()
  async create(@CurrentUser() user: AuthUser, @Body() body: unknown, @Res({ passthrough: true }) res: Response) {
    const b = v.object(body)
    const [name, nickname] = [title(b.name, 'Назва групи'), v.nickname(b.nickname)]
    await this.limit(res, `group:${user.id}`, 20, 3600)
    return this.db.tx(async (tx) => {
      await this.lockUser(tx, user.id)
      const { rows } = await tx.query<{ id: string }>('insert into dumbbell_groups (name, code) values ($1, $2) returning id', [name, newCode()])
      await this.addMember(tx, rows[0].id, user.id, nickname)
      return { id: rows[0].id }
    })
  }

  @Post('join')
  @HttpCode(200)
  async join(@CurrentUser() user: AuthUser, @Body() body: unknown, @Res({ passthrough: true }) res: Response) {
    const b = v.object(body)
    const code = v.text(b.code, 'code', 40).toUpperCase().replace(/[\s-]/g, '')
    const nickname = v.nickname(b.nickname)
    await this.limit(res, `join:${user.id}`, 20, 900)
    return this.db.tx(async (tx) => {
      await this.lockUser(tx, user.id)
      const { rows } = await tx.query<{ id: string }>('select id from dumbbell_groups where code = $1 for update', [code])
      if (!rows[0]) throw new NotFoundException('Код не підходить. Попроси новий у групі.')
      const { id } = rows[0]
      if (await this.member(tx, id, user.id)) return { id }
      if ((await this.count(tx, 'dumbbell_group_members where group_id = $1', id)) >= MAX_MEMBERS) throw new ConflictException(`У групі вже ${MAX_MEMBERS} учасників`)
      await this.addMember(tx, id, user.id, nickname)
      return { id }
    })
  }

  @Get(':id')
  async group(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    const me = await this.requireMember(this.db.pool, id, user.id)
    const [group, members, dumbbells] = await Promise.all([
      this.db.pool.query('select id, name, code from dumbbell_groups where id = $1', [id]),
      this.db.pool.query('select user_id as id, nickname, user_id = $2 as me, row_number() over (order by joined_at, user_id) = 1 as admin from dumbbell_group_members where group_id = $1 order by joined_at, user_id', [id, user.id]),
      this.db.pool.query(
        `select d.id, d.name, m.nickname as author, d.user_id = $2 as mine, d.created_at,
           count(s.score)::int as votes, coalesce(avg(s.score), 0)::float8 as average, max(s.score) filter (where s.user_id = $2) as my_score
         from group_dumbbells d join dumbbell_group_members m using (group_id, user_id) left join group_dumbbell_scores s on s.dumbbell_id = d.id
         where d.group_id = $1 group by d.id, m.nickname`, [id, user.id]),
    ])
    if (!group.rows[0]) throw new NotFoundException(NO_GROUP)
    return { ...group.rows[0], admin: me.admin, members: members.rows, dumbbells: dumbbells.rows }
  }

  /** Підсумки всіх учасників за 7 або 30 днів. null у тренуваннях: людина ними не ділиться */
  @Get(':id/dashboard')
  async dashboard(@CurrentUser() user: AuthUser, @Param('id') id: string, @Query('days') daysParam: unknown) {
    const days = daysParam === undefined || daysParam === '7' ? 7 : daysParam === '30' ? 30 : v.bad('days: 7 або 30')
    await this.requireMember(this.db.pool, id, user.id)
    const { rows } = await this.db.pool.query(
      `select m.user_id as id, m.nickname, m.user_id = $2 as me, m.share_training as shares,
         case when m.share_training then coalesce(t.workouts, 0) end as workouts,
         case when m.share_training then round(coalesce(t.tonnage, 0))::float8 end as tonnage,
         p.photos, p.average
       from dumbbell_group_members m
       left join dumbbell_group_training($1, $3) t on t.user_id = m.user_id
       cross join lateral (
         select count(distinct d.id)::int as photos, avg(s.score)::float8 as average
         from group_dumbbells d left join group_dumbbell_scores s on s.dumbbell_id = d.id
         where d.group_id = m.group_id and d.user_id = m.user_id and d.created_at > now() - make_interval(days => $3)
       ) p
       where m.group_id = $1 order by m.joined_at, m.user_id`, [id, user.id, days])
    return { days, members: rows }
  }

  /** Згода показувати групі підсумки своїх тренувань; діє лише в цій групі */
  @Put(':id/sharing')
  @HttpCode(204)
  async share(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() body: unknown) {
    const { training } = v.object(body)
    if (typeof training !== 'boolean') v.bad('training: true або false')
    await this.requireMember(this.db.pool, id, user.id)
    await this.db.pool.query('update dumbbell_group_members set share_training = $3 where group_id = $1 and user_id = $2', [id, user.id, training])
  }

  /** Старе запрошення перестає діяти */
  @Post(':id/code')
  @HttpCode(200)
  async rotate(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    await this.requireAdmin(this.db.pool, id, user.id)
    const code = newCode()
    await this.db.pool.query('update dumbbell_groups set code = $2 where id = $1', [id, code])
    return { code }
  }

  /** me — вийти самому. Вилучити іншого може адмін; код змінюється, щоб вилучений не повернувся. */
  @Delete(':id/members/:userId')
  @HttpCode(204)
  async removeMember(@CurrentUser() user: AuthUser, @Param('id') id: string, @Param('userId') target: string) {
    if (target === 'me' || target === user.id) {
      await this.requireMember(this.db.pool, id, user.id)
      await this.db.pool.query('delete from dumbbell_group_members where group_id = $1 and user_id = $2', [id, user.id])
      return
    }
    if (!v.isUuid(target)) throw new NotFoundException('Учасника не знайдено')
    await this.db.tx(async (tx) => {
      await this.lockGroup(tx, id)
      await this.requireAdmin(tx, id, user.id)
      await tx.query('update dumbbell_groups set code = $2 where id = $1', [id, newCode()])
      await tx.query('delete from dumbbell_group_members where group_id = $1 and user_id = $2', [id, target])
    })
  }

  /** id створює додаток: повтор після обриву зв'язку не додасть гантелю вдруге */
  @Post(':id/dumbbells')
  @HttpCode(200)
  async add(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() body: unknown, @Res({ passthrough: true }) res: Response) {
    const b = v.object(body)
    const dumbbellId = v.isUuid(b.id) ? b.id : v.bad('Некоректне поле id')
    const [name, photo, value] = [title(b.name, 'Назва гантелі'), jpeg(b.photo), score(b.score)]
    await this.requireMember(this.db.pool, id, user.id)
    await this.limit(res, `photo:${user.id}`, 60, 3600)
    // Повтор після обриву зв'язку не завантажує файл ще раз
    if ((await this.db.pool.query('select 1 from group_dumbbells where id = $1 and user_id = $2 and group_id = $3', [dumbbellId, user.id, id])).rowCount) return { id: dumbbellId }
    const key = `${randomUUID()}.jpg`
    // Спершу задача на прибирання: якщо запис нижче не вдасться або сервер впаде, файл не лишиться назавжди
    await enqueue(this.db.pool, 'photo.delete', { key }, `photo:${key}`, 3600)
    await this.photos.put(key, photo)
    await this.db.tx(async (tx) => {
      await this.lockUser(tx, user.id)
      await this.lockGroup(tx, id)
      await this.requireMember(tx, id, user.id)
      const { rows } = await tx.query('select user_id = $2 and group_id = $3 as same from group_dumbbells where id = $1', [dumbbellId, user.id, id])
      if (rows[0]?.same) return
      if (rows[0]) throw new ConflictException('Така гантеля вже є')
      if ((await this.count(tx, 'group_dumbbells where user_id = $1', user.id)) >= MAX_PHOTOS) throw new ConflictException(`Можна мати до ${MAX_PHOTOS} фото в групах. Видали якесь зі своїх.`)
      if ((await this.count(tx, 'group_dumbbells where group_id = $1', id)) >= MAX_IN_GROUP) throw new ConflictException(`У групі вже ${MAX_IN_GROUP} гантелей`)
      await tx.query('insert into group_dumbbells (id, group_id, user_id, name, photo_key) values ($1, $2, $3, $4, $5)', [dumbbellId, id, user.id, name, key])
      await tx.query('insert into group_dumbbell_scores (dumbbell_id, group_id, user_id, score) values ($1, $2, $3, $4)', [dumbbellId, id, user.id, value])
    })
    return { id: dumbbellId }
  }

  @Get(':id/dumbbells/:dumbbellId/photo')
  async photo(@CurrentUser() user: AuthUser, @Param('id') id: string, @Param('dumbbellId') dumbbellId: string, @Res() res: Response) {
    await this.requireMember(this.db.pool, id, user.id)
    const { rows } = v.isUuid(dumbbellId) ? await this.db.pool.query<{ photo_key: string }>('select photo_key from group_dumbbells where id = $1 and group_id = $2', [dumbbellId, id]) : { rows: [] }
    if (!rows[0]) throw new NotFoundException(NO_DUMBBELL)
    const key = rows[0].photo_key
    // Посилання діє щонайменше годину, тому саме перенаправлення можна пам'ятати 10 хвилин
    if (this.cdn) return void res.set('Cache-Control', 'private, max-age=600').redirect(302, photoLink(this.cdn.url.href, this.cdn.secret, key))
    const photo = await this.photos.get(key)
    if (!photo) throw new NotFoundException('Файл фото не знайдено')
    // Фото ніколи не змінюється, а private не дає зберегти його спільним проксі
    res.set({ 'Content-Type': 'image/jpeg', 'Cache-Control': 'private, max-age=604800, immutable' }).end(photo)
  }

  /** Один голос на людину; повторний замінює попередній */
  @Put(':id/dumbbells/:dumbbellId/score')
  @HttpCode(204)
  async rate(@CurrentUser() user: AuthUser, @Param('id') id: string, @Param('dumbbellId') dumbbellId: string, @Body() body: unknown) {
    const value = score(v.object(body).score)
    await this.requireMember(this.db.pool, id, user.id)
    if (!v.isUuid(dumbbellId)) throw new NotFoundException(NO_DUMBBELL)
    try {
      await this.db.pool.query('insert into group_dumbbell_scores (dumbbell_id, group_id, user_id, score) values ($1, $2, $3, $4) on conflict (dumbbell_id, user_id) do update set score = excluded.score', [dumbbellId, id, user.id, value])
    } catch (e) {
      // Гантелю щойно видалили, або вона з іншої групи
      if (pgCode(e) === '23503') throw new NotFoundException(NO_DUMBBELL)
      throw e
    }
  }

  /** Своє фото видаляє автор, будь-яке — адмін */
  @Delete(':id/dumbbells/:dumbbellId')
  @HttpCode(204)
  async remove(@CurrentUser() user: AuthUser, @Param('id') id: string, @Param('dumbbellId') dumbbellId: string) {
    const me = await this.requireMember(this.db.pool, id, user.id)
    if (!v.isUuid(dumbbellId)) throw new NotFoundException(NO_DUMBBELL)
    const { rows } = await this.db.pool.query<{ user_id: string }>('select user_id from group_dumbbells where id = $1 and group_id = $2', [dumbbellId, id])
    if (!rows[0]) throw new NotFoundException(NO_DUMBBELL)
    if (!me.admin && rows[0].user_id !== user.id) throw new ForbiddenException('Видалити може автор або адмін групи')
    await this.db.pool.query('delete from group_dumbbells where id = $1', [dumbbellId])
  }

  private async limit(res: Response, key: string, max: number, seconds: number) {
    const wait = await this.limits.hit(key, max, seconds)
    if (wait) tooMany(res, wait)
  }
  private async member(q: Pick<Tx, 'query'>, id: string, userId: string): Promise<{ admin: boolean } | undefined> {
    if (!v.isUuid(id)) return undefined
    return (await q.query<{ admin: boolean }>(
      `select not exists (select 1 from dumbbell_group_members o where o.group_id = m.group_id and (o.joined_at, o.user_id) < (m.joined_at, m.user_id)) as admin
       from dumbbell_group_members m where m.group_id = $1 and m.user_id = $2`, [id, userId])).rows[0]
  }
  /** Чужа група й неіснуюча виглядають однаково */
  private async requireMember(q: Pick<Tx, 'query'>, id: string, userId: string) {
    const m = await this.member(q, id, userId)
    if (!m) throw new NotFoundException(NO_GROUP)
    return m
  }
  private async requireAdmin(q: Pick<Tx, 'query'>, id: string, userId: string) {
    if (!(await this.requireMember(q, id, userId)).admin) throw new ForbiddenException('Це може лише адмін групи')
  }
  private async count(tx: Tx, from: string, id: string) {
    return (await tx.query<{ n: number }>(`select count(*)::int as n from ${from}`, [id])).rows[0].n
  }
  // Блокування роблять перевірку меж точною для паралельних запитів. Порядок завжди: користувач, потім група.
  private async lockUser(tx: Tx, userId: string) {
    await tx.query('select 1 from users where id = $1 for no key update', [userId])
  }
  private async lockGroup(tx: Tx, id: string) {
    if (v.isUuid(id)) await tx.query('select 1 from dumbbell_groups where id = $1 for update', [id])
  }
  private async addMember(tx: Tx, id: string, userId: string, nickname: string) {
    if ((await this.count(tx, 'dumbbell_group_members where user_id = $1', userId)) >= MAX_GROUPS) throw new ConflictException(`Можна бути щонайбільше в ${MAX_GROUPS} групах`)
    try {
      await tx.query('insert into dumbbell_group_members (group_id, user_id, nickname) values ($1, $2, $3)', [id, userId, nickname])
    } catch (e) {
      if (pgCode(e) === '23505') throw new ConflictException('Цей псевдонім у групі вже зайнято')
      throw e
    }
  }
}
