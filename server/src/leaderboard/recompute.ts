import type { Tx } from '../common/db.js'
import { TIME_ZONE } from './queue.js'

/** Межі, за якими підхід вважаємо помилкою вводу й не пускаємо в рейтинг */
const MAX_LOAD = 600
const MAX_REPS = 100

/** Повний перерахунок тижня користувача: повторне виконання задачі дає той самий результат. */
export async function recomputeWeek(tx: Tx, userId: string, week: string) {
  // Якщо згоду саме відкликають, чекаємо; якщо вже відкликано, рядка немає і писати нічого не можна
  const { rowCount } = await tx.query('select 1 from leaderboard_profiles where user_id = $1 for share', [userId])
  if (!rowCount) return
  await tx.query('delete from leaderboard_entries where user_id = $1 and week = $2', [userId, week])
  await tx.query(
    `with work as (
       select s.exercise_id, s.reps,
         case c.load_type when 'external' then s.weight when 'bodyweight' then s.bodyweight + s.weight else greatest(0, s.bodyweight - s.weight) end as load
       from sets s join catalog_exercises c on c.id = s.exercise_id
       where s.user_id = $1 and s.deleted_at is null and not s.is_warmup and s.reps between 1 and $4
         and s.created_at >= $2::date::timestamp at time zone $3 and s.created_at < ($2::date + 7)::timestamp at time zone $3
     ), bw as (
       select weight from body_weights where user_id = $1 and deleted_at is null and id <= ($2::date + 6)::text and weight between 20 and 400 order by id desc limit 1
     )
     insert into leaderboard_entries (week, exercise_id, user_id, e1rm, volume, weight_class)
     select $2::date, exercise_id, $1,
       max(case when reps = 1 then load when reps <= 15 then load * (1 + reps / 30.0) end),
       sum(load * reps),
       (select case when weight < 60 then '<60' when weight < 70 then '60-70' when weight < 80 then '70-80' when weight < 90 then '80-90' when weight < 100 then '90-100' else '100+' end from bw)
     from work where load > 0 and load <= $5 group by exercise_id`,
    [userId, week, TIME_ZONE, MAX_REPS, MAX_LOAD],
  )
}
