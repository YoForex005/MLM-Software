#!/usr/bin/env bash
set -euo pipefail

# ==============================================================================
# Vantora Asset Management — Bare-Metal Linux Dependency Bootstrap (ZERO Docker)
# Supports: Ubuntu 24.04 LTS / Debian 12 (bookworm)
# Installs: Node.js 24 LTS, pnpm 10, PostgreSQL 16, Redis (>= 8.2), Caddy 2,
#           age, rclone, ufw; configures vm.overcommit_memory=1, vantora user,
#           /etc/vantora (0750), and /var/lib/vantora/uploads.
# ==============================================================================

if [[ "${EUID}" -ne 0 ]]; then
  echo "[install] ERROR: Run this script as root (sudo)." >&2
  exit 1
fi

export DEBIAN_FRONTEND=noninteractive
OS_ID="$(. /etc/os-release && echo "${ID}")"
OS_CODENAME="$(. /etc/os-release && echo "${VERSION_CODENAME}")"

echo "[install] Detected OS: ${OS_ID} (${OS_CODENAME})"
apt-get update
apt-get install -y --no-install-recommends \
  ca-certificates \
  curl \
  gnupg \
  lsb-release \
  apt-transport-https \
  git \
  jq \
  ufw \
  age \
  rclone

# 1. Node.js 24 LTS + pnpm 10
echo "[install] Installing Node.js 24 LTS..."
mkdir -p /etc/apt/keyrings
curl -fsSL https://deb.nodesource.com/gpgkey/nodesource-repo.gpg.key \
  | gpg --dearmor --yes -o /etc/apt/keyrings/nodesource.gpg
echo "deb [signed-by=/etc/apt/keyrings/nodesource.gpg] https://deb.nodesource.com/node_24.x nodistro main" \
  > /etc/apt/sources.list.d/nodesource.list

# 2. PostgreSQL 16 (official PGDG repo for 16.x security patches)
echo "[install] Configuring PostgreSQL 16 PGDG repository..."
curl -fsSL https://www.postgresql.org/media/keys/ACCC4CF8.asc \
  | gpg --dearmor --yes -o /etc/apt/keyrings/postgresql.gpg
echo "deb [signed-by=/etc/apt/keyrings/postgresql.gpg] https://apt.postgresql.org/pub/repos/apt ${OS_CODENAME}-pgdg main" \
  > /etc/apt/sources.list.d/pgdg.list

# 3. Redis >= 8.2 (official Redis repo to patch CVE-2025-49844 RediShell)
echo "[install] Configuring official Redis repository..."
curl -fsSL https://packages.redis.io/gpg \
  | gpg --dearmor --yes -o /etc/apt/keyrings/redis-archive-keyring.gpg
chmod 0644 /etc/apt/keyrings/redis-archive-keyring.gpg
echo "deb [signed-by=/etc/apt/keyrings/redis-archive-keyring.gpg] https://packages.redis.io/deb ${OS_CODENAME} main" \
  > /etc/apt/sources.list.d/redis.list

# 4. Caddy 2 (official Cloudsmith repo)
echo "[install] Configuring Caddy 2 repository..."
curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' \
  | gpg --dearmor --yes -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' \
  > /etc/apt/sources.list.d/caddy-stable.list

apt-get update
apt-get install -y --no-install-recommends \
  nodejs \
  postgresql-16 \
  postgresql-client-16 \
  postgresql-contrib-16 \
  redis \
  caddy

echo "[install] Enabling pnpm 10 via corepack..."
corepack enable
corepack prepare pnpm@10.34.10 --activate

# Disable stock single-instance redis-server; Vantora runs isolated queue (6379) & cache (6380)
if systemctl list-unit-files | grep -q '^redis-server\.service'; then
  systemctl disable --now redis-server.service || true
fi

# 5. Kernel tuning for Redis AOF / BGSAVE forks
echo "[install] Applying sysctl vm.overcommit_memory=1..."
cat > /etc/sysctl.d/99-vantora.conf <<'EOF'
# Required for Redis background save / AOF rewrite forks without OOM abort
vm.overcommit_memory = 1
EOF
sysctl --system >/dev/null

# 6. Dedicated unprivileged system user & secure directories
if ! id -u vantora >/dev/null 2>&1; then
  echo "[install] Creating system user 'vantora'..."
  useradd --system --home-dir /opt/vantora --shell /usr/sbin/nologin --user-group vantora
fi

install -d -o vantora -g vantora -m 0755 /opt/vantora
install -d -o root -g vantora -m 0750 /etc/vantora
install -d -o vantora -g vantora -m 0750 /var/lib/vantora
install -d -o vantora -g vantora -m 0750 /var/lib/vantora/uploads
install -d -o vantora -g vantora -m 0750 /var/lib/vantora/uploads/slips
install -d -o vantora -g vantora -m 0750 /var/lib/vantora/uploads/popups
install -d -o vantora -g vantora -m 0750 /var/lib/vantora/uploads/kyc
install -d -o redis -g redis -m 0750 /etc/redis
install -d -o redis -g redis -m 0750 /var/lib/redis-vantora-queue
install -d -o redis -g redis -m 0750 /var/lib/redis-vantora-cache
install -d -o caddy -g caddy -m 0750 /var/log/caddy

# Ensure PostgreSQL listens strictly on loopback
PG_CONF="/etc/postgresql/16/main/postgresql.conf"
if [[ -f "${PG_CONF}" ]]; then
  if grep -qE "^#?listen_addresses" "${PG_CONF}"; then
    sed -i -E "s/^#?listen_addresses\s*=.*/listen_addresses = '127.0.0.1'/" "${PG_CONF}"
  else
    echo "listen_addresses = '127.0.0.1'" >> "${PG_CONF}"
  fi
  systemctl enable --now postgresql.service
fi

# Install systemd units if running from checked-out repository
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SYSTEMD_SRC="${SCRIPT_DIR}/../systemd"
if [[ -d "${SYSTEMD_SRC}" ]]; then
  echo "[install] Installing Vantora systemd unit files..."
  install -m 0644 "${SYSTEMD_SRC}/vantora-api.service" /etc/systemd/system/vantora-api.service
  install -m 0644 "${SYSTEMD_SRC}/vantora-worker.service" /etc/systemd/system/vantora-worker.service
  install -m 0644 "${SYSTEMD_SRC}/vantora-web.service" /etc/systemd/system/vantora-web.service
  systemctl daemon-reload
fi

echo "[install] Installed versions:"
echo "  node:   $(node -v)"
echo "  pnpm:   $(pnpm -v)"
echo "  psql:   $(psql --version)"
echo "  redis:  $(redis-server --version)"
echo "  caddy:  $(caddy version)"
echo "  age:    $(age --version)"
echo "  rclone: $(rclone version | head -n1)"
echo ""
echo "[install] Next steps:"
echo "  1. Create /etc/vantora/{api,worker,web,migrator,caddy,backup}.env (mode 0640, root:vantora)."
echo "  2. Install /etc/redis/vantora-{queue,cache}.conf (mode 0400, redis:redis) from infra/redis/*.example"
echo "     and enable redis-vantora-queue.service (6379) & redis-vantora-cache.service (6380)."
echo "  3. Bootstrap DB roles: sudo -u postgres env POSTGRES_USER=postgres POSTGRES_DB=vantora ... bash packages/db/init/00-roles.sh"
echo "  4. Copy infra/caddy/Caddyfile to /etc/caddy/Caddyfile and configure caddy.env drop-in."
echo "  5. Run sudo bash infra/scripts/firewall-ufw.sh"
echo "  6. Run sudo bash infra/scripts/deploy.sh"
