#!/bin/sh
# Виконується один раз, коли база створюється. Ролі без права змінювати схему.
set -e
psql -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB" -v api="$API_PASSWORD" -v worker="$WORKER_PASSWORD" <<'SQL'
create role gym_api login password :'api';
create role gym_worker login password :'worker';
SQL
