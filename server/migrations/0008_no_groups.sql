-- Груп більше немає: фото бачить і оцінює братва. Файли фото з груп прибирає воркер.
insert into outbox (kind, payload, dedupe_key) select 'photo.delete', jsonb_build_object('key', photo_key), 'photo:' || photo_key from group_dumbbells
on conflict (dedupe_key) do update set attempts = 0, failed_at = null, run_at = now();
drop table group_dumbbell_scores, group_dumbbells;
drop function dumbbell_group_training(uuid, integer);
drop table dumbbell_group_members, dumbbell_groups;
drop function drop_empty_dumbbell_group();
alter function drop_dumbbell_photo() rename to drop_photo_file;

-- Оцінка автора: необов'язкова, видна окремо, у середню не входить
alter table dirt_posts add column author_score smallint check (author_score between 0 and 10);
