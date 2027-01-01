-- Профіль: аватарка й кілька слів про себе. Бачать друзі й ті, кому людина надіслала заявку. Файл лежить у сховищі, тут лише ключ.
alter table users add column bio text check (length(bio) between 1 and 160), add column avatar_key text unique;

-- Замінену чи прибрану аватарку, як і аватарку видаленого акаунта, зі сховища прибирає воркер
create function drop_avatar_file() returns trigger language plpgsql security definer set search_path = pg_catalog, public as $$
begin
  insert into outbox (kind, payload, dedupe_key) values ('photo.delete', jsonb_build_object('key', old.avatar_key), 'photo:' || old.avatar_key)
  on conflict (dedupe_key) do update set attempts = 0, failed_at = null, run_at = now();
  return null;
end $$;
revoke execute on function drop_avatar_file() from public;
create trigger drop_avatar after delete on users for each row when (old.avatar_key is not null) execute function drop_avatar_file();
create trigger replace_avatar after update of avatar_key on users for each row when (old.avatar_key is not null and old.avatar_key is distinct from new.avatar_key) execute function drop_avatar_file();
