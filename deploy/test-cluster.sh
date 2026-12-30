#!/usr/bin/env bash
# Кластер із трьох вузлів на цьому комп'ютері: ті самі маніфести й налаштування k3s, що й у Hetzner.
# deploy/test-cluster.sh up | down. Потрібні Docker (від 7 ГБ пам'яті, 7 ГБ на диску), k3d і kubectl.
set -euo pipefail
cd "$(dirname "$0")/.."
export KUBECONFIG=$PWD/deploy/local.kubeconfig
K3D=${K3D:-k3d}
NAME=gym-test

down() { docker rm -fv $NAME-lb $NAME-s3 $NAME-mail >/dev/null 2>&1 || true; "$K3D" cluster delete $NAME; rm -f "$KUBECONFIG" deploy/local.env; }
case ${1:-} in
  down) down; exit ;;
  up) ;;
  *) echo "up або down" >&2; exit 1 ;;
esac

"$K3D" cluster create $NAME --servers 3 --image rancher/k3s:v1.37.4-k3s1 --no-lb --wait --timeout 300s \
  --kubeconfig-update-default=false --kubeconfig-switch-context=false \
  --volume "$PWD/infra/k3s-common.yaml:/etc/rancher/k3s/config.yaml.d/common.yaml@server:*" \
  --volume "$PWD/deploy/k8s/local/containerd.toml:/var/lib/rancher/k3s/agent/etc/containerd/config-v3.toml.d/small.toml@server:*"
"$K3D" kubeconfig get $NAME > "$KUBECONFIG"
chmod 600 "$KUBECONFIG"
"$K3D" image import gym-tracker:local -c $NAME

# HAProxy замість балансувальника Hetzner: той самий PROXY protocol і ті самі порти вузлів
subnet=$(docker network inspect k3d-$NAME -f '{{(index .IPAM.Config 0).Subnet}}')
mkdir -p test-results
{
  printf 'defaults\n  mode tcp\n  timeout connect 2s\n  timeout client 60s\n  timeout server 60s\n'
  for p in 80:30080 443:30443; do
    printf 'listen p%s\n  bind :%s\n  balance leastconn\n  default-server inter 3s fall 2 rise 2 check send-proxy on-marked-down shutdown-sessions\n' "${p%:*}" "${p%:*}"
    for n in 0 1 2; do printf '  server n%s k3d-%s-server-%s:%s\n' $n $NAME $n "${p#*:}"; done
  done
  # Керування кластером теж через нього, інакше тест не міг би вимкнути вузол 0
  printf 'listen k8s\n  bind :6443\n  default-server inter 2s fall 2 rise 2 check on-marked-down shutdown-sessions\n  server n0 k3d-%s-server-0:6443\n  server n1 k3d-%s-server-1:6443\n  server n2 k3d-%s-server-2:6443\n' $NAME $NAME $NAME
} > test-results/haproxy.cfg
docker run -d --name $NAME-lb --network k3d-$NAME -p 127.0.0.1:18080:80 -p 127.0.0.1:18443:443 -p 127.0.0.1:16443:6443 \
  -v "$PWD/test-results/haproxy.cfg:/usr/local/etc/haproxy/haproxy.cfg:ro" haproxy:3.2-alpine >/dev/null
kubectl config set-cluster k3d-$NAME --server=https://127.0.0.1:16443 >/dev/null
until kubectl get nodes >/dev/null 2>&1; do sleep 1; done
# Зовнішні послуги: поза вузлами, бо в роботі вони теж не зникають разом із вузлом
docker run -d --name $NAME-s3 --network k3d-$NAME -e ROOT_ACCESS_KEY=local-key -e ROOT_SECRET_KEY=local-secret \
  --entrypoint sh versity/versitygw:v1.12.0 -c 'mkdir -p /data/gym /data/photos && exec versitygw --port :9000 posix /data' >/dev/null
docker run -d --name $NAME-mail --network k3d-$NAME -p 127.0.0.1:18025:8025 axllent/mailpit:v1.27 >/dev/null
ip() { docker inspect "$1" -f "{{(index .NetworkSettings.Networks \"k3d-$NAME\").IPAddress}}"; }
cat > deploy/local.env <<ENV
KUBECONFIG=$KUBECONFIG
OVERLAY=local
IMAGE=gym-tracker:local
DOMAIN=gym.localhost
MAIL_FROM='Dirty Gym <noreply@gym.localhost>'
SMTP_URL=smtp://$(ip $NAME-mail):1025
S3_ENDPOINT=http://$(ip $NAME-s3):9000
S3_BUCKET=gym
S3_ACCESS_KEY=local-key
S3_SECRET_KEY=local-secret
PHOTOS_S3_ENDPOINT=http://$(ip $NAME-s3):9000
PHOTOS_S3_BUCKET=photos
PHOTOS_S3_REGION=us-east-1
PHOTOS_S3_ACCESS_KEY=local-key
PHOTOS_S3_SECRET_KEY=local-secret
LB_CIDR=$subnet
ENV
deploy/deploy.sh deploy/local.env
