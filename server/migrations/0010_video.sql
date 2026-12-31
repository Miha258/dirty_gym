-- Відео до поста: у photo_key тоді лежить кадр-обкладинка, тому стрічка й рейтинг не змінюються
alter table dirt_posts add column video_key text unique;
grant select (video_key) on dirt_posts to gym_worker;

create or replace function drop_photo_file() returns trigger language plpgsql security definer set search_path = pg_catalog, public as $$
begin
  insert into outbox (kind, payload, dedupe_key) select 'photo.delete', jsonb_build_object('key', key), 'photo:' || key from unnest(array[old.photo_key, old.video_key]) key where key is not null
  on conflict (dedupe_key) do update set attempts = 0, failed_at = null, run_at = now();
  return null;
end $$;
