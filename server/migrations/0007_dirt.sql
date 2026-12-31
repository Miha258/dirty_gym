-- «Грязнульки»: фото, які бачить і оцінює братва. Файл лежить у сховищі, тут лише ключ.
create table dirt_posts (
  id uuid primary key,
  user_id uuid not null references users on delete cascade,
  name text not null,
  photo_key text not null unique,
  created_at timestamptz not null default now()
);
create index on dirt_posts (user_id, created_at desc);
create table dirt_scores (
  post_id uuid not null references dirt_posts on delete cascade,
  user_id uuid not null references users on delete cascade,
  score smallint not null check (score between 0 and 10),
  primary key (post_id, user_id)
);
create index on dirt_scores (user_id);
create trigger drop_photo after delete on dirt_posts for each row execute function drop_dumbbell_photo();

grant select, insert, delete on dirt_posts to gym_api;
grant select, insert, update on dirt_scores to gym_api;
grant select (photo_key) on dirt_posts to gym_worker;

-- Тренувань у стрічці більше немає, їх видно лише в історії власника. Функцію bro_feed ще викликає попередня
-- версія API під час оновлення, тому прибрати її можна в наступній міграції.
