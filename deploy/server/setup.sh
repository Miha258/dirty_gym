#!/usr/bin/env bash
# Готує чистий Ubuntu. Повторний запуск безпечний.
#   ssh -i <ключ> deploy@<сервер> sudo bash -s < deploy/server/setup.sh
set -euo pipefail
export DEBIAN_FRONTEND=noninteractive
user=${SUDO_USER:?Запускай через sudo від звичайного користувача}

if ! swapon --show | grep -q .; then
  fallocate -l 2G /swapfile && chmod 600 /swapfile && mkswap /swapfile >/dev/null && swapon /swapfile
  grep -q '^/swapfile ' /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab
fi
echo 'vm.swappiness=10' > /etc/sysctl.d/90-swap.conf && sysctl -q -p /etc/sysctl.d/90-swap.conf

apt-get update -q
apt-get install -yq docker.io docker-compose-v2 docker-buildx
systemctl enable --now docker
usermod -aG docker "$user"
install -d -o "$user" -g "$user" -m 750 /opt/dirty-gym
echo "Готово: $(docker --version), $(docker compose version), swap $(free -h | awk '/Swap/{print $2}')"
