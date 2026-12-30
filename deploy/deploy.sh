#!/usr/bin/env bash
# Розгортання в кластер: deploy/deploy.sh deploy/production.env [--restore]
# Повторний запуск безпечний: наявні паролі бази не змінюються.
set -euo pipefail
[ -f "${1:-}" ] || { echo "Вкажи файл налаштувань, приклад: deploy/production.env.example" >&2; exit 1; }
env_file=$(cd "$(dirname "$1")" && pwd)/$(basename "$1")
cd "$(dirname "$0")/.."
unset KUBECONFIG
set -a; . "$env_file"; set +a
restore=${2:-}

# Поточний кластер kubectl навмисно не використовується: там може бути інший проєкт.
: "${KUBECONFIG:?Вкажи KUBECONFIG у файлі налаштувань}" "${IMAGE:?}" "${DOMAIN:?}" "${MAIL_FROM:?}" "${SMTP_URL:?}" "${S3_ENDPOINT:?}" "${S3_BUCKET:?}" "${S3_ACCESS_KEY:?}" "${S3_SECRET_KEY:?}" \
  "${PHOTOS_S3_ENDPOINT:?}" "${PHOTOS_S3_BUCKET:?}" "${PHOTOS_S3_ACCESS_KEY:?}" "${PHOTOS_S3_SECRET_KEY:?}"
[ -z "${PHOTOS_URL:-}" ] || : "${PHOTOS_SIGNING_KEY:?Для PHOTOS_URL потрібен PHOTOS_SIGNING_KEY}"
[ -s "$KUBECONFIG" ] || { echo "Немає файла $KUBECONFIG" >&2; exit 1; }
export OVERLAY=${OVERLAY:-production} LB_CIDR=${LB_CIDR:-10.0.0.0/16} DB_SERVER_NAME=${DB_SERVER_NAME:-gym-db}
[ "$OVERLAY" = local ] || : "${ACME_EMAIL:?}"
if [ "$restore" = --restore ]; then
  : "${RESTORE_FROM:?Вкажи RESTORE_FROM, тобто назву архіву в сховищі}"
  [ "$RESTORE_FROM" != "$DB_SERVER_NAME" ] || { echo "DB_SERVER_NAME має відрізнятися від RESTORE_FROM, інакше новий архів змішається зі старим" >&2; exit 1; }
fi

k() { kubectl "$@"; }
step() { printf '\n── %s\n' "$*"; }
render() { k kustomize "deploy/k8s/$1" | perl -pe 's/__([A-Z][A-Z0-9_]*?)__/defined $ENV{$1} ? $ENV{$1} : die "Не задано $1\n"/ge'; }
apply() { local y; y=$(render "$1"); k apply --server-side --force-conflicts -f - <<<"$y"; }
random() { openssl rand -hex 24; }
# Значення йдуть через stdin, щоб не світитися в списку процесів
secret() { # назва, тип, далі КЛЮЧ=значення
  local name=$1 type=$2 kv; shift 2
  { printf 'apiVersion: v1\nkind: Secret\nmetadata: { name: %s, namespace: gym }\ntype: %s\ndata:\n' "$name" "$type"
    for kv in "$@"; do printf '  %s: %s\n' "${kv%%=*}" "$(printf %s "${kv#*=}" | base64 | tr -d '\n')"; done
  } | k apply --server-side --force-conflicts -f -
}

step "Кластер: $(k config view --minify -o 'jsonpath={.clusters[0].cluster.server}')"
k get nodes

step Оператори
apply operators/cert-manager | grep -c applied
k -n cert-manager rollout status deploy/cert-manager-webhook --timeout=300s
for i in $(seq 1 24); do # webhook ще кілька секунд після старту отримує свій сертифікат
  out=$(apply operators/postgres 2>&1) && break
  [ "$i" -lt 24 ] || { echo "$out" >&2; exit 1; }
  sleep 5
done
for d in cnpg-controller-manager barman-cloud; do k -n cnpg-system rollout status "deploy/$d" --timeout=300s; done

step 'Traefik і DNS'
apply system
# Єдина копія DNS на втраченому вузлі зупинила б і базу, і API
k -n kube-system scale deploy/coredns --replicas=2

step Секрети
k get namespace gym >/dev/null 2>&1 || k create namespace gym
for role in api worker; do
  k -n gym get secret "gym-db-$role" >/dev/null 2>&1 || secret "gym-db-$role" kubernetes.io/basic-auth "username=gym_$role" "password=$(random)"
done
secret gym-smtp Opaque "url=$SMTP_URL"
secret gym-s3 Opaque "ACCESS_KEY_ID=$S3_ACCESS_KEY" "ACCESS_SECRET_KEY=$S3_SECRET_KEY"
secret gym-photos Opaque "PHOTOS_S3_ENDPOINT=$PHOTOS_S3_ENDPOINT" "PHOTOS_S3_BUCKET=$PHOTOS_S3_BUCKET" "PHOTOS_S3_REGION=${PHOTOS_S3_REGION:-auto}" \
  "PHOTOS_S3_ACCESS_KEY=$PHOTOS_S3_ACCESS_KEY" "PHOTOS_S3_SECRET_KEY=$PHOTOS_S3_SECRET_KEY" "PHOTOS_URL=${PHOTOS_URL:-}" "PHOTOS_SIGNING_KEY=${PHOTOS_SIGNING_KEY:-}"
if [ -n "${REGISTRY_USER:-}" ]; then
  auth=$(printf %s "$REGISTRY_USER:${REGISTRY_TOKEN:?}" | base64 | tr -d '\n')
  secret registry kubernetes.io/dockerconfigjson ".dockerconfigjson={\"auths\":{\"${IMAGE%%/*}\":{\"auth\":\"$auth\"}}}"
  k -n gym patch serviceaccount default -p '{"imagePullSecrets":[{"name":"registry"}]}'
fi

step 'База'
new_db=1
if k -n gym get cluster gym-db >/dev/null 2>&1; then
  [ "$restore" != --restore ] || { echo "База gym-db уже існує. Відновлення створює нову, тож спершу з'ясуй, що робити з наявною." >&2; exit 1; }
  new_db=0
  # Спосіб створення наявної бази не змінюється
  bootstrap=$(k -n gym get cluster gym-db -o 'jsonpath={.spec.bootstrap.recovery.source}')
  if [ -n "$bootstrap" ]; then : "${RESTORE_FROM:?База відновлена з копії, лиши RESTORE_FROM у налаштуваннях}"; restore=--restore; fi
fi
if [ "$restore" = --restore ]; then apply "$OVERLAY/restore"; else apply "$OVERLAY/db"; fi
k -n gym wait cluster/gym-db --for=condition=Ready --timeout=1800s
if [ "$restore" = --restore ] && [ "$new_db" = 1 ]; then
  # Інакше новий архів лишався б без базової копії до наступної ночі
  k create -f - <<<'{"apiVersion":"postgresql.cnpg.io/v1","kind":"Backup","metadata":{"generateName":"after-restore-","namespace":"gym"},"spec":{"cluster":{"name":"gym-db"},"method":"plugin","pluginConfiguration":{"name":"barman-cloud.cloudnative-pg.io"}}}'
fi

step Міграції
k -n gym delete job migrate --ignore-not-found --wait
apply migrate
for i in $(seq 1 150); do
  state=$(k -n gym get job migrate -o 'jsonpath={.status.conditions[?(@.status=="True")].type}')
  case $state in *Complete*) break ;; *Failed*) k -n gym logs job/migrate --tail=50; exit 1 ;; esac
  [ "$i" -lt 150 ] || { k -n gym describe job migrate; exit 1; }
  sleep 2
done
k -n gym logs job/migrate --tail=5

step Додаток
apply "$OVERLAY/extra"
apply app
# У нової бази новий сертифікат: поди, що працювали зі старою, мають його перечитати
[ "$new_db" = 0 ] || k -n gym rollout restart deploy/api deploy/worker
k -n gym rollout status deploy/api --timeout=300s
k -n gym rollout status deploy/worker --timeout=300s
# Проби подів навмисно не залежать від бази, тому зв'язок із нею перевіряємо окремо
for i in $(seq 1 10); do
  health=$(k -n gym exec deploy/api -- node -e 'fetch("http://localhost:3100/api/health").then(async r=>{console.log(r.status,await r.text());process.exit(r.ok?0:1)})' 2>&1) && break
  [ "$i" -lt 10 ] || { echo "API не працює з базою: $health" >&2; k -n gym logs deploy/api --tail=5 >&2; exit 1; }
  sleep 3
done
step "Готово: https://$DOMAIN"
