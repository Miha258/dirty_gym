-- Спільний рейтинг гантелей у закритих групах.
create table dumbbell_groups (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  code text not null unique,
  created_at timestamptz not null default now()
);

-- Адмін — учасник, який вступив найраніше. Тому права самі переходять далі, коли він виходить чи видаляє акаунт.
create table dumbbell_group_members (
  group_id uuid not null references dumbbell_groups on delete cascade,
  user_id uuid not null references users on delete cascade,
  nickname text not null,
  joined_at timestamptz not null default clock_timestamp(),
  primary key (group_id, user_id)
);
create unique index on dumbbell_group_members (group_id, lower(nickname));
create index on dumbbell_group_members (user_id);

-- Фото й оцінки належать учаснику: разом із ним вони й зникають.
create table group_dumbbells (
  id uuid primary key,
  group_id uuid not null,
  user_id uuid not null,
  name text not null,
  photo bytea not null,
  created_at timestamptz not null default now(),
  unique (id, group_id),
  foreign key (group_id, user_id) references dumbbell_group_members on delete cascade
);
alter table group_dumbbells alter column photo set storage external; -- JPEG уже стиснутий
create index on group_dumbbells (group_id, user_id);
create index on group_dumbbells (user_id);

create table group_dumbbell_scores (
  dumbbell_id uuid not null,
  group_id uuid not null,
  user_id uuid not null,
  score smallint not null check (score between 0 and 10),
  primary key (dumbbell_id, user_id),
  foreign key (dumbbell_id, group_id) references group_dumbbells (id, group_id) on delete cascade,
  foreign key (group_id, user_id) references dumbbell_group_members on delete cascade
);
create index on group_dumbbell_scores (group_id, user_id);

-- Порожня група нікому не потрібна. Блокування рядка: двоє останніх можуть виходити одночасно.
create function drop_empty_dumbbell_group() returns trigger language plpgsql security definer set search_path = pg_catalog, public as $$
begin
  perform 1 from dumbbell_groups where id = old.group_id for update;
  delete from dumbbell_groups g where g.id = old.group_id and not exists (select 1 from dumbbell_group_members m where m.group_id = g.id);
  return null;
end $$;
revoke execute on function drop_empty_dumbbell_group() from public;
create trigger drop_empty after delete on dumbbell_group_members for each row execute function drop_empty_dumbbell_group();

grant select, insert, update on dumbbell_groups to gym_api;
grant select, insert, delete on dumbbell_group_members, group_dumbbells to gym_api;
grant select, insert, update on group_dumbbell_scores to gym_api;
