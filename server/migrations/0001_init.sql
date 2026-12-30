-- Ролі gym_api та gym_worker створює інфраструктура (deploy/), паролів у міграціях немає.
do $$ begin
  if (select count(*) from pg_roles where rolname in ('gym_api', 'gym_worker')) <> 2 then
    raise exception 'Спершу створи ролі gym_api і gym_worker';
  end if;
end $$;

revoke create on schema public from public;
grant usage on schema public to gym_api, gym_worker;
-- CloudNativePG забирає в public право підключатися
do $$ begin execute format('grant connect on database %I to gym_api, gym_worker', current_database()); end $$;

-- ── Акаунти ──────────────────────────────────────────────────────────────
create table users (
  id uuid primary key default gen_random_uuid(),
  email text not null unique check (email = lower(email)),
  password_hash text not null,
  created_at timestamptz not null default now()
);

create table sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users on delete cascade,
  token_hash bytea not null unique,
  user_agent text not null default '',
  created_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  expires_at timestamptz not null
);
create index on sessions (user_id);
create index on sessions (expires_at);

-- Користувач з'являється лише після підтвердження email. Пароль прив'язано до конкретної заявки,
-- тому чужа заявка на той самий email не підміняє пароль у твоєму листі.
create table pending_registrations (
  id uuid primary key default gen_random_uuid(),
  email text not null,
  password_hash text not null,
  created_at timestamptz not null default now()
);
create index on pending_registrations (email);

create table email_tokens (
  token_hash bytea primary key,
  pending_id uuid references pending_registrations on delete cascade,
  user_id uuid references users on delete cascade,
  expires_at timestamptz not null,
  check (num_nonnulls(pending_id, user_id) = 1)
);
create index on email_tokens (pending_id);
create index on email_tokens (user_id);

-- Без WAL: лічильники не варті синхронної реплікації, після перемикання бази просто починаються з нуля.
create unlogged table rate_limits (
  key text primary key,
  count integer not null,
  resets_at timestamptz not null
);

grant select, insert, update, delete on users, sessions, pending_registrations, email_tokens, rate_limits to gym_api;
grant select on users, pending_registrations to gym_worker;
grant insert on email_tokens to gym_worker;
grant select, delete on sessions, pending_registrations, email_tokens, rate_limits to gym_worker;

-- ── Дані щоденника ───────────────────────────────────────────────────────
-- Лічильник версій на користувача. push блокує цей рядок до кінця транзакції, тому версії
-- фіксуються строго за зростанням і pull не може перестрибнути паралельний запис.
create table sync_counters (
  user_id uuid primary key references users on delete cascade,
  version bigint not null
);

create table exercises (
  user_id uuid not null references users on delete cascade,
  id text not null,
  name text not null,
  muscle text not null,
  load_type text not null check (load_type in ('external', 'bodyweight', 'assisted')),
  step double precision not null,
  updated_at timestamptz not null,
  deleted_at timestamptz,
  version bigint not null,
  primary key (user_id, id)
);
create table exercise_settings (
  user_id uuid not null references users on delete cascade,
  id text not null,
  target_sets integer not null,
  rep_min integer not null,
  rep_max integer not null,
  step double precision not null,
  note text not null,
  updated_at timestamptz not null,
  deleted_at timestamptz,
  version bigint not null,
  primary key (user_id, id)
);
create table templates (
  user_id uuid not null references users on delete cascade,
  id text not null,
  name text not null,
  exercise_ids jsonb not null,
  updated_at timestamptz not null,
  deleted_at timestamptz,
  version bigint not null,
  primary key (user_id, id)
);
create table workouts (
  user_id uuid not null references users on delete cascade,
  id text not null,
  name text not null,
  started_at timestamptz not null,
  finished_at timestamptz,
  updated_at timestamptz not null,
  deleted_at timestamptz,
  version bigint not null,
  primary key (user_id, id)
);
create table workout_exercises (
  user_id uuid not null references users on delete cascade,
  id text not null,
  workout_id text not null,
  exercise_id text not null,
  position integer not null,
  updated_at timestamptz not null,
  deleted_at timestamptz,
  version bigint not null,
  primary key (user_id, id)
);
create table sets (
  user_id uuid not null references users on delete cascade,
  id text not null,
  workout_id text not null,
  workout_exercise_id text not null,
  exercise_id text not null,
  position integer not null,
  weight double precision not null,
  reps integer not null,
  is_warmup boolean not null,
  bodyweight double precision,
  created_at timestamptz not null,
  updated_at timestamptz not null,
  deleted_at timestamptz,
  version bigint not null,
  primary key (user_id, id)
);
create table body_weights (
  user_id uuid not null references users on delete cascade,
  id text not null,
  weight double precision not null,
  updated_at timestamptz not null,
  deleted_at timestamptz,
  version bigint not null,
  primary key (user_id, id)
);
create table measurements (
  user_id uuid not null references users on delete cascade,
  id text not null,
  chest double precision,
  waist double precision,
  hips double precision,
  biceps double precision,
  thigh double precision,
  calf double precision,
  updated_at timestamptz not null,
  deleted_at timestamptz,
  version bigint not null,
  primary key (user_id, id)
);

-- Друга лінія захисту: навіть запит без фільтра бачить лише рядки користувача з app.user_id.
do $$
declare t text;
begin
  foreach t in array array['sync_counters', 'exercises', 'exercise_settings', 'templates', 'workouts', 'workout_exercises', 'sets', 'body_weights', 'measurements'] loop
    execute format('alter table %I enable row level security', t);
    execute format('create policy own_rows on %I for all to gym_api using (user_id = nullif(current_setting(''app.user_id'', true), '''')::uuid) with check (user_id = nullif(current_setting(''app.user_id'', true), '''')::uuid)', t);
    execute format('grant select, insert, update on %I to gym_api', t);
    if t <> 'sync_counters' then
      execute format('create index on %I (user_id, version, id)', t);
    end if;
  end loop;
end $$;

-- Воркер лише читає те, з чого рахується рейтинг.
create policy worker_read on sets for select to gym_worker using (true);
create policy worker_read on body_weights for select to gym_worker using (true);
grant select on sets, body_weights to gym_worker;

-- ── Рейтинги ─────────────────────────────────────────────────────────────
create table catalog_exercises (
  id text primary key,
  name text not null,
  load_type text not null
);

-- Рядок існує лише поки діє згода.
create table leaderboard_profiles (
  user_id uuid primary key references users on delete cascade,
  nickname text not null,
  consented_at timestamptz not null default now()
);
create unique index on leaderboard_profiles (lower(nickname));

create table leaderboard_entries (
  week date not null,
  exercise_id text not null references catalog_exercises,
  user_id uuid not null references leaderboard_profiles on delete cascade,
  e1rm double precision,
  volume double precision not null,
  weight_class text,
  primary key (week, exercise_id, user_id)
);
create index on leaderboard_entries (week, exercise_id, e1rm desc);
create index on leaderboard_entries (week, exercise_id, volume desc);
create index on leaderboard_entries (user_id);

grant select on catalog_exercises to gym_api, gym_worker;
grant select, insert, update, delete on leaderboard_profiles to gym_api;
grant select, update on leaderboard_profiles to gym_worker; -- update потрібен для FOR SHARE
grant select on leaderboard_entries to gym_api;
grant select, insert, delete on leaderboard_entries to gym_worker;

-- ── Outbox ───────────────────────────────────────────────────────────────
create table outbox (
  id bigint generated always as identity primary key,
  kind text not null,
  payload jsonb not null,
  dedupe_key text unique,
  attempts integer not null default 0,
  run_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  failed_at timestamptz,
  last_error text
);
create index on outbox (run_at, id) where failed_at is null;
grant select, insert, update on outbox to gym_api;
grant select, update, delete on outbox to gym_worker;
