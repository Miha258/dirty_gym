#!/usr/bin/env bash
# Знищує базу тестового кластера разом із дисками й відновлює її з копії в S3.
# Спершу deploy/test-cluster.sh up. З робочим кластером не працює навмисно.
set -euo pipefail
cd "$(dirname "$0")/../.."
export KUBECONFIG=$PWD/deploy/local.kubeconfig
from=$(kubectl -n gym get cluster gym-db -o 'jsonpath={.spec.plugins[0].parameters.serverName}')
sql() { kubectl -n gym exec "$(kubectl -n gym get cluster gym-db -o 'jsonpath={.status.currentPrimary}')" -c postgres -- psql -qAt gym -c "$1"; }

backup=$(kubectl create -o name -f - <<<'{"apiVersion":"postgresql.cnpg.io/v1","kind":"Backup","metadata":{"generateName":"test-","namespace":"gym"},"spec":{"cluster":{"name":"gym-db"},"method":"plugin","pluginConfiguration":{"name":"barman-cloud.cloudnative-pg.io"}}}')
kubectl -n gym wait "$backup" --for=jsonpath='{.status.phase}'=completed --timeout=180s
# Запис уже після копії: відновитися він може лише з журналу змін
marker="restore-$(date +%s)@example.com"
sql "insert into users (email, password_hash) values ('$marker', 'x')"
wal=$(sql "select pg_walfile_name(pg_switch_wal())")
until [ "$(sql "select last_archived_wal >= '$wal' from pg_stat_archiver")" = t ]; do sleep 1; done
echo "Копія: $from, журнал до $wal"

start=$(date +%s)
kubectl -n gym delete cluster gym-db --wait
# Аварія не чекає м'якої зупинки
kubectl -n gym delete pod -l cnpg.io/cluster=gym-db --grace-period=0 --force --ignore-not-found 2>/dev/null
kubectl -n gym wait pvc -l cnpg.io/cluster=gym-db --for=delete --timeout=120s
env=$(mktemp)
grep -vE '^(RESTORE_FROM|DB_SERVER_NAME)=' deploy/local.env > "$env"
printf 'RESTORE_FROM=%s\nDB_SERVER_NAME=gym-db-%s\n' "$from" "$start" >> "$env"
mv "$env" deploy/local.env
deploy/deploy.sh deploy/local.env --restore
[ "$(sql "select count(*) from users where email = '$marker'")" = 1 ] || { echo "✗ Запис після копії не відновився" >&2; exit 1; }
sql "delete from users where email = '$marker'"
echo "✓ Відновлено за $(($(date +%s) - start)) с, запис після копії на місці"
