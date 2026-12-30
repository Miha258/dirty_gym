-- Дашборд групи. Тренування видно іншим лише за згодою учасника.
alter table dumbbell_group_members add column share_training boolean not null default false;
grant update (share_training) on dumbbell_group_members to gym_api;

-- RLS не дає API читати чужі підходи. Функція віддає лише підсумки й лише тих, хто погодився.
-- Межі навантаження й повторень ті самі, що в рейтингу: помилка вводу не псує таблицю.
create function dumbbell_group_training(p_group uuid, p_days integer)
returns table (user_id uuid, workouts integer, tonnage double precision)
language sql stable security definer set search_path = pg_catalog, public as $$
  select w.user_id, count(distinct w.workout_id)::int, coalesce(sum(w.load * w.reps) filter (where w.load between 0 and 600 and w.reps between 1 and 100), 0)
  from (
    select s.user_id, s.workout_id, s.reps,
      case coalesce(e.load_type, c.load_type, 'external') when 'external' then s.weight when 'bodyweight' then s.bodyweight + s.weight else greatest(0, s.bodyweight - s.weight) end as load
    from dumbbell_group_members m
    join sets s on s.user_id = m.user_id
    left join exercises e on e.user_id = s.user_id and e.id = s.exercise_id
    left join catalog_exercises c on c.id = s.exercise_id
    where m.group_id = p_group and m.share_training and s.deleted_at is null and not s.is_warmup
      and s.created_at > now() - make_interval(days => p_days) and s.created_at < now() + interval '1 day'
  ) w group by w.user_id
$$;
revoke execute on function dumbbell_group_training(uuid, integer) from public;
grant execute on function dumbbell_group_training(uuid, integer) to gym_api;
