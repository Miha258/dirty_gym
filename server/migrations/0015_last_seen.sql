-- Коли людина востаннє тримала додаток на екрані. Бачать лише друзі.
alter table users add column last_seen_at timestamptz;
