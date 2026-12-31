-- Стрічка «Грязь»: завершені тренування братви й дописи за місяць.
create index on workouts (user_id, finished_at desc) where finished_at is not null and deleted_at is null;
create index on sets (user_id, workout_id) where deleted_at is null and not is_warmup;
create index on sets (user_id, exercise_id) where deleted_at is null and not is_warmup;

/*
 * Повертає лише події самого користувача та прийнятих друзів за 60 днів, від нових до старих.
 * Вагу тіла не видно: тоннаж і рекорди рахуємо лише з вагою снаряда, для решти вправ віддаємо додаткову вагу.
 */
create function bro_feed(p_viewer uuid, p_at timestamptz, p_key text, p_limit integer)
returns table (kind text, key text, user_id uuid, at timestamptz, data jsonb)
language sql stable security definer set search_path = pg_catalog, public as $$
  with people as (
    select p_viewer as id union select b.bro_id from bros b where b.user_id = p_viewer and b.status = 'accepted'
  ), page as (
    select * from (
      select 'workout' as kind, 'w:' || w.user_id || ':' || w.id as key, w.user_id, date_trunc('milliseconds', w.finished_at) as at, w.id as workout_id, null::date as month
      from people p join workouts w on w.user_id = p.id
      where w.deleted_at is null and w.finished_at > now() - interval '60 days' and w.finished_at < now() + interval '10 minutes'
        and exists (select 1 from sets s where s.user_id = w.user_id and s.workout_id = w.id and s.deleted_at is null and not s.is_warmup)
      union all
      select 'month', 'm:' || m.user_id || ':' || m.month, m.user_id, date_trunc('milliseconds', m.created_at), null, m.month
      from people p join month_posts m on m.user_id = p.id where m.created_at > now() - interval '60 days'
    ) e
    where p_at is null or (e.at, e.key) < (p_at, p_key)
    order by e.at desc, e.key desc limit p_limit
  )
  select g.kind, g.key, g.user_id, g.at, case g.kind
    when 'month' then (select jsonb_build_object('month', m.month, 'weight_from', m.weight_from, 'weight_to', m.weight_to, 'workouts', m.workouts, 'lifts', m.lifts) from month_posts m where m.user_id = g.user_id and m.month = g.month)
    else (
      select jsonb_build_object('name', w.name, 'minutes', greatest(0, round(extract(epoch from w.finished_at - w.started_at) / 60)), 'sets', x.sets, 'tonnage', x.tonnage, 'exercises', x.exercises)
      from workouts w cross join lateral (
        select sum(t.sets)::int as sets, round(coalesce(sum(t.tonnage), 0)) as tonnage,
          jsonb_agg(jsonb_build_object('name', t.name, 'load_type', t.load_type, 'sets', t.sets, 'weight', t.weight, 'reps', t.reps,
            'record', case when t.load_type = 'external' and t.e1rm > old.e1rm + 0.05 then jsonb_build_object('from', round(old.e1rm::numeric, 1), 'to', round(t.e1rm::numeric, 1)) end) order by t.first_at, t.name) as exercises
        from (
          select s.exercise_id, coalesce(e.name, c.name, 'Вправа') as name, k.load_type, count(*)::int as sets, min(s.created_at) as first_at,
            (array_agg(s.weight order by case when k.load_type = 'assisted' then -s.weight else s.weight end desc, s.reps desc))[1] as weight, (array_agg(s.reps order by case when k.load_type = 'assisted' then -s.weight else s.weight end desc, s.reps desc))[1] as reps,
            max(s.weight * case when s.reps = 1 then 1 when s.reps <= 15 then 1 + s.reps / 30.0 end) as e1rm,
            sum(s.weight * s.reps) filter (where k.load_type = 'external') as tonnage
          from sets s
          left join exercises e on e.user_id = s.user_id and e.id = s.exercise_id
          left join catalog_exercises c on c.id = s.exercise_id
          cross join lateral (select coalesce(e.load_type, c.load_type, 'external') as load_type) k
          where s.user_id = w.user_id and s.workout_id = w.id and s.deleted_at is null and not s.is_warmup and s.reps between 1 and 100 and s.weight between 0 and 600
          group by s.exercise_id, 2, 3
        ) t
        -- Перше тренування з вправою — точка відліку, а не рекорд
        left join lateral (
          select max(s.weight * case when s.reps = 1 then 1 else 1 + s.reps / 30.0 end) as e1rm from sets s
          where s.user_id = w.user_id and s.exercise_id = t.exercise_id and s.deleted_at is null and not s.is_warmup and s.reps between 1 and 15 and s.weight between 0 and 600 and s.created_at < w.started_at
        ) old on true
      ) x where w.user_id = g.user_id and w.id = g.workout_id
    ) end
  from page g order by g.at desc, g.key desc
$$;
revoke execute on function bro_feed(uuid, timestamptz, text, integer) from public;
grant execute on function bro_feed(uuid, timestamptz, text, integer) to gym_api;

-- Кому вже нагадали поділитися місяцем
create table month_reminders (
  user_id uuid primary key references users on delete cascade,
  month date not null
);

/*
 * Кому нагадати зараз: останній вечір місяця з 19:00 або, якщо воркер тоді не працював, перше число вдень (Київ).
 * Лише тим, хто тренувався цього місяця, має братву й не ділився за останній тиждень. Повторний виклик їх уже не поверне.
 */
create function take_month_reminders(p_now timestamptz default now()) returns setof uuid
language plpgsql security definer set search_path = pg_catalog, public as $$
declare
  kyiv timestamp := p_now at time zone 'Europe/Kyiv';
  m date := date_trunc('month', kyiv - interval '3 days');
  h integer := extract(hour from kyiv);
begin
  if not ((extract(day from kyiv + interval '1 day') = 1 and h between 19 and 21) or (extract(day from kyiv) = 1 and h between 10 and 21)) then return; end if;
  return query
    insert into month_reminders as r (user_id, month)
    select u.id, m from users u
    where exists (select 1 from push_subscriptions p where p.user_id = u.id)
      and exists (select 1 from bros b where b.user_id = u.id and b.status = 'accepted')
      and exists (select 1 from workouts w where w.user_id = u.id and w.deleted_at is null and w.finished_at >= m::timestamp at time zone 'Europe/Kyiv' and w.finished_at < (m + interval '1 month') at time zone 'Europe/Kyiv')
      and not exists (select 1 from month_posts x where x.user_id = u.id and x.created_at > p_now - interval '7 days')
    on conflict (user_id) do update set month = excluded.month where r.month < excluded.month
    returning r.user_id;
end $$;
revoke execute on function take_month_reminders(timestamptz) from public;
grant execute on function take_month_reminders(timestamptz) to gym_worker;
grant insert on outbox to gym_worker;
