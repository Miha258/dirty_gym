-- Коментар до власної оцінки: необов'язковий, видний з ім'ям усім, хто бачить фото
alter table dirt_scores add column comment text check (length(comment) between 1 and 200), add column updated_at timestamptz not null default now();
alter table dirt_posts add column author_comment text check (length(author_comment) between 1 and 200), add check (author_comment is null or author_score is not null);
