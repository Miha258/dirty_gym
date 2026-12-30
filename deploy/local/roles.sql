-- Ролі без права змінювати схему; у кластері їх створює CloudNativePG (managed.roles)
create role gym_api login password 'local-api';
create role gym_worker login password 'local-worker';
