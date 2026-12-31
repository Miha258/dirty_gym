-- Вхід через Google: пароля може не бути.
alter table users
  alter column password_hash drop not null,
  -- true, лише коли адресу підтвердив лист або Google: від цього залежить, чи можна приєднати Google до наявного акаунта
  add column email_verified boolean not null default false,
  add column google_sub text unique,
  add column name text check (char_length(name) between 2 and 30),
  -- Перші 12 знаків UUID v4 повністю випадкові
  add column invite_code text not null unique default substr(replace(gen_random_uuid()::text, '-', ''), 1, 12);

-- Один рядок на пару, хто б кого не додавав.
create table friendships (
  low uuid not null references users on delete cascade,
  high uuid not null references users on delete cascade,
  requested_by uuid not null,
  status text not null check (status in ('pending', 'accepted', 'declined')),
  updated_at timestamptz not null default now(),
  primary key (low, high),
  check (low < high),
  check (requested_by in (low, high))
);
create index on friendships (high);
create view bros as
  select low as user_id, high as bro_id, requested_by, status, updated_at from friendships
  union all select high, low, requested_by, status, updated_at from friendships;

-- Прив'язка до сесії: після виходу сповіщення на цей пристрій більше не йдуть.
create table push_subscriptions (
  endpoint text primary key,
  user_id uuid not null references users on delete cascade,
  session_id uuid not null references sessions on delete cascade,
  p256dh text not null,
  auth text not null,
  created_at timestamptz not null default now()
);
create index on push_subscriptions (user_id);
create index on push_subscriptions (session_id);

create table gym_presence (
  user_id uuid primary key references users on delete cascade,
  since timestamptz not null,
  until timestamptz not null,
  notified_at timestamptz not null
);

-- Координати живуть, поки людина тримає екран «Братва поруч» відкритим. Без WAL: у копії бази вони не потрапляють як історія.
create unlogged table nearby (
  user_id uuid primary key references users on delete cascade,
  lat double precision not null,
  lon double precision not null,
  expires_at timestamptz not null
);

create table month_posts (
  user_id uuid not null references users on delete cascade,
  month date not null,
  weight_from double precision,
  weight_to double precision,
  workouts integer not null,
  lifts jsonb not null,
  created_at timestamptz not null default now(),
  primary key (user_id, month)
);

grant select, insert, update, delete on friendships, push_subscriptions, gym_presence, nearby, month_posts to gym_api;
grant select on bros to gym_api;
grant select, delete on push_subscriptions, nearby to gym_worker;

-- RLS не дає API читати чужі підходи. Функції віддають лише підсумки й лише собі або прийнятим друзям.
create function bro_sets(p_viewer uuid, p_days integer)
returns table (user_id uuid, workout_id text, exercise text, reps integer, load double precision, external boolean, at timestamptz)
language sql stable security definer set search_path = pg_catalog, public as $$
  select * from (
    select s.user_id, s.workout_id, coalesce(e.name, c.name, 'Вправа'), s.reps,
      case coalesce(e.load_type, c.load_type, 'external') when 'external' then s.weight when 'bodyweight' then s.bodyweight + s.weight else greatest(0, s.bodyweight - s.weight) end as load,
      coalesce(e.load_type, c.load_type, 'external') = 'external',
      s.created_at
    from (select p_viewer as id union select b.bro_id from bros b where b.user_id = p_viewer and b.status = 'accepted') p
    join sets s on s.user_id = p.id
    left join exercises e on e.user_id = s.user_id and e.id = s.exercise_id
    left join catalog_exercises c on c.id = s.exercise_id
    where s.deleted_at is null and not s.is_warmup and s.reps between 1 and 100
      and s.created_at > now() - make_interval(days => p_days) and s.created_at < now() + interval '1 day'
  ) w
$$;
revoke execute on function bro_sets(uuid, integer) from public;
grant execute on function bro_sets(uuid, integer) to gym_api;
