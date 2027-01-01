-- План тренувань за днями тижня: з нього календар і нагадування. Час місцевий, тому пояс зберігаємо окремо.
create table training_plans (
  user_id uuid primary key references users on delete cascade,
  tz text not null,
  -- За скільки хвилин до тренування нагадати
  lead smallint not null check (lead in (0, 30, 60, 120))
);
create table training_days (
  user_id uuid not null references training_plans on delete cascade,
  day smallint not null check (day between 1 and 7),
  at time not null,
  title text check (length(title) between 1 and 60),
  next_at timestamptz not null,
  primary key (user_id, day)
);
create index on training_days (next_at);

/* Наступне нагадування після p_after. Рахуємо від місцевої дати, тому переведення годинника часу не зсуває. */
create function next_training_reminder(p_day smallint, p_at time, p_tz text, p_lead smallint, p_after timestamptz) returns timestamptz
language sql stable set search_path = pg_catalog, public as $$
  select min(t) from (
    select ((p_after at time zone p_tz)::date + n + p_at) at time zone p_tz - make_interval(mins => p_lead) as t
    from generate_series(0, 9) n where extract(isodow from (p_after at time zone p_tz)::date + n) = p_day
  ) x where t > p_after
$$;

/* Бере нагадування, яким час, і одразу призначає наступні. Запізнілі понад пів години пропускаємо (воркер не працював),
   як і тих, хто сьогодні вже тренувався. */
create function take_training_reminders(p_now timestamptz default now()) returns table (id uuid, title text, at time, lead smallint)
language plpgsql security definer set search_path = pg_catalog, public as $$
begin
  return query
    with due as (
      select d.user_id, d.day, d.title, d.at, d.next_at, p.tz, p.lead from training_days d join training_plans p using (user_id) where d.next_at <= p_now for update of d skip locked
    ), moved as (
      update training_days t set next_at = next_training_reminder(t.day, t.at, due.tz, due.lead, p_now) from due where t.user_id = due.user_id and t.day = due.day
    )
    select due.user_id, due.title, due.at, due.lead from due
    where due.next_at > p_now - interval '30 minutes' and not exists (
      select 1 from workouts w where w.user_id = due.user_id and w.deleted_at is null and (w.started_at at time zone due.tz)::date = (p_now at time zone due.tz)::date);
end $$;
revoke execute on function take_training_reminders(timestamptz) from public;
grant execute on function take_training_reminders(timestamptz) to gym_worker;
grant select, insert, update, delete on training_plans, training_days to gym_api;
