-- Фото переїжджають із бази в S3-сумісне сховище, у рядку лишається ключ файлу.
-- Якщо в таблиці є фото без ключа, міграція зупиниться на not null і нічого не видалить.
alter table group_dumbbells add column if not exists photo_key text;
alter table group_dumbbells alter column photo_key set not null, add unique (photo_key), drop column photo;
grant select (photo_key) on group_dumbbells to gym_worker;

-- Рядки зникають і каскадом (вихід із групи, видалення акаунта), тому файл прибирає тригер через чергу.
create function drop_dumbbell_photo() returns trigger language plpgsql security definer set search_path = pg_catalog, public as $$
begin
  insert into outbox (kind, payload, dedupe_key) values ('photo.delete', jsonb_build_object('key', old.photo_key), 'photo:' || old.photo_key)
  on conflict (dedupe_key) do update set attempts = 0, failed_at = null, run_at = now();
  return null;
end $$;
revoke execute on function drop_dumbbell_photo() from public;
create trigger drop_photo after delete on group_dumbbells for each row execute function drop_dumbbell_photo();
