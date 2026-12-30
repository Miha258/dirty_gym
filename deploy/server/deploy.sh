#!/usr/bin/env bash
# Розгортання на один сервер: deploy/server/deploy.sh deploy/production.env
# Образ збирається на сервері. Паролі бази створюються там один раз і далі не змінюються.
set -euo pipefail
[ -f "${1:-}" ] || { echo "Вкажи файл налаштувань, приклад: deploy/production.env.example" >&2; exit 1; }
env_file=$(cd "$(dirname "$1")" && pwd)/$(basename "$1")
cd "$(dirname "$0")/../.."
set -a; . "$env_file"; set +a
: "${SERVER:?}" "${SSH_KEY:?}" "${DOMAIN:?}" "${MAIL_FROM:?}" "${PHOTOS_S3_ENDPOINT:?}" "${PHOTOS_S3_BUCKET:?}" "${PHOTOS_S3_ACCESS_KEY:?}" "${PHOTOS_S3_SECRET_KEY:?}"
[ -z "${PHOTOS_URL:-}" ] || : "${PHOTOS_SIGNING_KEY:?Для PHOTOS_URL потрібен PHOTOS_SIGNING_KEY}"

tag=$(date -u +%Y%m%d-%H%M%S)
profiles=''
if [ -z "${SMTP_URL:-}" ]; then SMTP_URL=smtp://mail:1025; profiles=testmail; fi
remote() { ssh -i "$SSH_KEY" -o IdentitiesOnly=yes -o ConnectTimeout=15 "$SERVER" "$@"; }
# Значення йдуть через stdin, щоб не світитися в списку процесів
put() { remote "umask 077; cat > /opt/dirty-gym/$1.new && mv /opt/dirty-gym/$1.new /opt/dirty-gym/$1"; }
step() { printf '\n── %s\n' "$*"; }

step "Файли → $SERVER"
remote 'rm -rf /opt/dirty-gym/source && mkdir -p /opt/dirty-gym/source /opt/dirty-gym/backups'
COPYFILE_DISABLE=1 tar -cz --exclude node_modules --exclude dist --exclude .DS_Store --exclude '.env*' \
  Dockerfile .dockerignore package.json package-lock.json index.html vite.config.ts tsconfig.json public src \
  server/package.json server/package-lock.json server/tsconfig.json server/catalog.json server/src server/migrations | remote 'tar -xz -C /opt/dirty-gym/source'
COPYFILE_DISABLE=1 tar -cz -C deploy/server compose.yml caddy db-init | remote 'tar -xz -C /opt/dirty-gym'
printf '%s\n' "PUBLIC_URL=https://$DOMAIN" "MAIL_FROM=$MAIL_FROM" \
  "PHOTOS_S3_ENDPOINT=$PHOTOS_S3_ENDPOINT" "PHOTOS_S3_BUCKET=$PHOTOS_S3_BUCKET" "PHOTOS_S3_REGION=${PHOTOS_S3_REGION:-auto}" \
  "PHOTOS_S3_ACCESS_KEY=$PHOTOS_S3_ACCESS_KEY" "PHOTOS_S3_SECRET_KEY=$PHOTOS_S3_SECRET_KEY" \
  "PHOTOS_URL=${PHOTOS_URL:-}" "PHOTOS_SIGNING_KEY=${PHOTOS_SIGNING_KEY:-}" | put app.env
printf '%s\n' "SMTP_URL=$SMTP_URL" | put worker.env

remote bash -s -- "$tag" "$DOMAIN" "$profiles" <<'REMOTE'
set -euo pipefail
cd /opt/dirty-gym
step() { printf '\n── %s\n' "$*"; }
umask 077
if [ ! -s secrets.env ]; then
  # База вже є, а паролів немає: нові паролі до неї не підійдуть
  ! docker volume inspect dirty-gym_db >/dev/null 2>&1 || { echo "Є том бази, але немає /opt/dirty-gym/secrets.env" >&2; exit 1; }
  for n in OWNER API WORKER; do echo "${n}_PASSWORD=$(openssl rand -hex 24)"; done > secrets.env
fi

step "Збірка dirty-gym:$1"
docker build -q -t "dirty-gym:$1" source
[ ! -f .env ] || cp .env .env.previous
{ cat secrets.env; printf '%s\n' "TAG=$1" "DOMAIN=$2" "COMPOSE_PROFILES=$3"; } > .env

step База
docker compose up -d --wait db < /dev/null
step Міграції
docker compose run --rm -T migrate < /dev/null
step Додаток
if ! docker compose up -d --wait --remove-orphans < /dev/null; then
  docker compose ps -a; docker compose logs --tail 30 api worker caddy
  echo 'Не запустилося. Попередня версія: cp .env.previous .env && docker compose up -d' >&2; exit 1
fi
docker compose exec -T caddy caddy reload --config /etc/caddy/Caddyfile < /dev/null 2>/dev/null || true
docker compose ps --format 'table {{.Service}}\t{{.Status}}'
# Лишаємо три останні образи для відкату
docker images dirty-gym --format '{{.Tag}}' | sort -r | tail -n +4 | sed 's/^/dirty-gym:/' | xargs -r docker rmi >/dev/null
docker image prune -f >/dev/null
docker builder prune -f --keep-storage 3GB >/dev/null 2>&1 || true
REMOTE

step "Перевірка https://$DOMAIN"
for i in $(seq 1 30); do # перший сертифікат зазвичай приходить за кілька секунд
  health=$(curl -fsS -m 10 "https://$DOMAIN/api/health" 2>&1) && break
  [ "$i" -lt 30 ] || { echo "Не відповідає: $health" >&2; remote 'cd /opt/dirty-gym && docker compose logs --tail 30 caddy' >&2; exit 1; }
  sleep 3
done
echo "$health"
[ -z "$profiles" ] || printf 'Листи поки лишаються на сервері:\n  ssh -i %s -N -L 18026:127.0.0.1:8025 %s\n  і відкрий http://localhost:18026\n' "$SSH_KEY" "$SERVER"
