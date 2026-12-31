-- Де саме людина тренується: лише за її згодою, лише для братви й лише поки вона в залі. Unlogged: координати не потрапляють у журнал і копії бази.
create unlogged table gym_places (
  user_id uuid primary key references users on delete cascade,
  lat double precision not null,
  lon double precision not null,
  expires_at timestamptz not null
);
grant select, insert, update, delete on gym_places to gym_api;
grant select, delete on gym_places to gym_worker;
