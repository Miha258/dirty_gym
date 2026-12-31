import { Body, ConflictException, Controller, Delete, ForbiddenException, Get, HttpCode, NotFoundException, Param, Post, Put, Req, Res, UseGuards } from '@nestjs/common'
import type { Request, Response } from 'express'
import { RateLimit, tooMany } from '../auth/rate-limit.js'
import { type AuthUser, CurrentUser, SessionGuard } from '../auth/session.js'
import { Db } from '../common/db.js'
import * as v from '../common/validate.js'
import { comment, jpeg, PhotoFiles, score, title } from '../photos/files.js'

/** До 40 МБ фото й 2 ГБ відео у сховищі на акаунт */
const MAX_POSTS = 100
const MAX_VIDEOS = 20
const videosFull = () => new ConflictException(`Можна мати до ${MAX_VIDEOS} відео. Видали якесь зі своїх.`)
const IN_RATING = 300
const NO_POST = 'Цього фото вже немає'

/** Коментарі до оцінок фото d, нові зверху; $1 — той, хто дивиться */
export const COMMENTS = `(select coalesce(jsonb_agg(jsonb_build_object('name', coalesce(cu.name, 'Без імені'), 'score', c.score, 'comment', c.comment, 'me', c.user_id = $1) order by c.updated_at desc, c.user_id), '[]')
  from dirt_scores c join users cu on cu.id = c.user_id where c.post_id = d.id and c.comment is not null)`

/** Фото для братви: бачать автор і прийняті друзі, оцінює кожен один раз, автор своє не оцінює */
@Controller('api/dirt')
@UseGuards(SessionGuard)
export class DirtController {
  constructor(private readonly db: Db, private readonly limits: RateLimit, private readonly files: PhotoFiles) {}

  @Get()
  async list(@CurrentUser() user: AuthUser) {
    const { rows } = await this.db.pool.query(
      `select d.id, d.name, coalesce(u.name, 'Без імені') as author, d.user_id = $1 as mine, d.created_at, d.author_score, d.author_comment, d.video_key is not null as video, ${COMMENTS} as comments,
         count(s.score)::int as votes, coalesce(avg(s.score), 0)::float8 as average, max(s.score) filter (where s.user_id = $1) as my_score
       from (select * from dirt_posts where user_id = $1 or user_id in (select bro_id from bros where user_id = $1 and status = 'accepted') order by created_at desc limit ${IN_RATING}) d
       join users u on u.id = d.user_id left join dirt_scores s on s.post_id = d.id
       group by d.id, d.name, d.user_id, d.created_at, d.author_score, d.author_comment, d.video_key, u.name`, [user.id])
    return { posts: rows }
  }

  /** Спершу файл, потім пост із його ключем. Непотрібний файл прибере воркер. */
  @Post('videos')
  @HttpCode(200)
  async video(@CurrentUser() user: AuthUser, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const wait = await this.limits.hit(`video:${user.id}`, 20, 3600)
    if (wait) tooMany(res, wait)
    if ((await this.db.pool.query('select 1 from dirt_posts where user_id = $1 and video_key is not null', [user.id])).rowCount! >= MAX_VIDEOS) throw videosFull()
    return { key: await this.files.uploadVideo(req) }
  }

  /** id створює додаток: повтор після обриву зв'язку не додасть фото вдруге */
  @Post()
  @HttpCode(200)
  async add(@CurrentUser() user: AuthUser, @Body() body: unknown, @Res({ passthrough: true }) res: Response) {
    const b = v.object(body)
    const id = v.isUuid(b.id) ? b.id : v.bad('Некоректне поле id')
    const [name, photo] = [title(b.name, 'Назва'), jpeg(b.photo)]
    // Необов'язкова, видна окремо й у середню не входить
    const own = b.author_score === undefined || b.author_score === null ? null : score(b.author_score)
    const note = comment(b.author_comment)
    if (note && own === null) v.bad('Коментар додається до оцінки')
    const wait = await this.limits.hit(`photo:${user.id}`, 60, 3600)
    if (wait) tooMany(res, wait)
    if ((await this.db.pool.query('select 1 from dirt_posts where id = $1 and user_id = $2', [id, user.id])).rowCount) return { id }
    const video = await this.files.videoKey(b.video)
    const key = await this.files.upload(photo)
    await this.db.tx(async (tx) => {
      // Блокування користувача робить межу точною для паралельних запитів
      await tx.query('select 1 from users where id = $1 for no key update', [user.id])
      if ((await tx.query<{ n: number }>('select count(*)::int as n from dirt_posts where user_id = $1', [user.id])).rows[0].n >= MAX_POSTS) throw new ConflictException(`Можна мати до ${MAX_POSTS} фото. Видали якесь зі своїх.`)
      if (video && (await tx.query('select 1 from dirt_posts where user_id = $1 and video_key is not null', [user.id])).rowCount! >= MAX_VIDEOS) throw videosFull()
      const { rowCount } = await tx.query('insert into dirt_posts (id, user_id, name, photo_key, author_score, author_comment, video_key) values ($1, $2, $3, $4, $5, $6, $7) on conflict do nothing', [id, user.id, name, key, own, note, video])
      if (!rowCount && !(await tx.query('select 1 from dirt_posts where id = $1 and user_id = $2', [id, user.id])).rowCount) throw new ConflictException('Таке фото вже є')
    })
    return { id }
  }

  @Get(':id/photo')
  async photo(@CurrentUser() user: AuthUser, @Param('id') id: string, @Res() res: Response) {
    await this.files.send(res, (await this.visible(user.id, id)).photo_key)
  }

  @Get(':id/video')
  async watch(@CurrentUser() user: AuthUser, @Param('id') id: string, @Req() req: Request, @Res() res: Response) {
    const { video_key } = await this.visible(user.id, id)
    if (!video_key) throw new NotFoundException('У цьому пості немає відео')
    await this.files.sendVideo(req, res, video_key)
  }

  /** Один голос на людину; повторний замінює попередній разом із коментарем */
  @Put(':id/score')
  @HttpCode(204)
  async rate(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() body: unknown) {
    const b = v.object(body)
    const [value, note] = [score(b.score), comment(b.comment)]
    if ((await this.visible(user.id, id)).mine) throw new ForbiddenException('Своє фото оцінюють інші')
    // select, а не values: фото могли щойно видалити
    const { rowCount } = await this.db.pool.query('insert into dirt_scores (post_id, user_id, score, comment) select id, $2, $3, $4 from dirt_posts where id = $1 on conflict (post_id, user_id) do update set score = excluded.score, comment = excluded.comment, updated_at = now()', [id, user.id, value, note])
    if (!rowCount) throw new NotFoundException(NO_POST)
  }

  @Delete(':id')
  @HttpCode(204)
  async remove(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    if (!(await this.visible(user.id, id)).mine) throw new ForbiddenException('Видалити може лише автор')
    await this.db.pool.query('delete from dirt_posts where id = $1 and user_id = $2', [id, user.id])
  }

  /** Чуже й неіснуюче фото виглядають однаково */
  private async visible(userId: string, id: string) {
    const { rows } = v.isUuid(id) ? await this.db.pool.query<{ photo_key: string; video_key: string | null; mine: boolean }>(
      `select photo_key, video_key, user_id = $2 as mine from dirt_posts where id = $1 and (user_id = $2 or user_id in (select bro_id from bros where user_id = $2 and status = 'accepted'))`, [id, userId]) : { rows: [] }
    if (!rows[0]) throw new NotFoundException(NO_POST)
    return rows[0]
  }
}
