#!/usr/bin/env bash
set -euo pipefail
umask 077

# ==============================================================================
# Vantora Native Bare-Metal Linux Deploy Script (ZERO Docker)
# Sequence: pre-deploy age backup -> record rollback SHA -> git pull --ff-only ->
#           pnpm install --frozen-lockfile -> build shared/db/api/web ->
#           copy standalone static/public assets -> db:migrate ->
#           systemctl restart worker, api, web -> caddy validate & reload ->
#           local /healthz + /readyz smoke checks.
# ==============================================================================

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "${SCRIPT_DIR}/../.." && pwd)"
STATE_DIR="${STATE_DIR:-/var/lib/vantora}"
ROLLBACK_FILE="${STATE_DIR}/last-good-deploy.env"
APP_USER="${APP_USER:-vantora}"
MIGRATOR_ENV_FILE="${MIGRATOR_ENV_FILE:-/etc/vantora/migrator.env}"
CADDY_ENV_FILE="${CADDY_ENV_FILE:-/etc/vantora/caddy.env}"
CADDYFILE="${CADDYFILE:-/etc/caddy/Caddyfile}"
SKIP_BACKUP="${SKIP_BACKUP:-false}"

wait_http_ok() {
  local name="$1"
  local url="$2"
  local timeout_sec="${3:-45}"
  local elapsed=0
  while (( elapsed < timeout_sec )); do
    if curl -fsS -m 5 "$url" >/dev/null 2>&1; then
      echo "[deploy] ${name} OK (${elapsed}s): ${url}"
      return 0
    fi
    sleep 2
    elapsed=$((elapsed + 2))
  done
  echo "[deploy] ERROR: ${name} failed smoke check after ${timeout_sec}s: ${url}" >&2
  return 1
}

on_error() {
  echo "[deploy] FAILED. Previous commit recorded in ${ROLLBACK_FILE} (if present)." >&2
}
trap on_error ERR

mkdir -p "$STATE_DIR"
cd "$REPO_ROOT"

# 1. Pre-deploy encrypted backup
if [[ "${SKIP_BACKUP}" == "true" ]]; then
  echo "[deploy] 1/8 Skipping pre-deploy backup (SKIP_BACKUP=true)."
else
  echo "[deploy] 1/8 Running pre-deploy encrypted database backup..."
  "${SCRIPT_DIR}/backup-db.sh"
fi

# 2. Record current SHA for rollback
PREV_SHA="$(git rev-parse HEAD)"
cat > "${ROLLBACK_FILE}.tmp" <<EOF
PREV_SHA=${PREV_SHA}
RECORDED_AT=$(date -u +%Y-%m-%dT%H:%M:%SZ)
EOF
mv "${ROLLBACK_FILE}.tmp" "$ROLLBACK_FILE"
echo "[deploy] 2/8 Recorded rollback SHA: ${PREV_SHA}"

# 3. Fast-forward pull
echo "[deploy] 3/8 Pulling latest commits (git pull --ff-only)..."
git pull --ff-only
NEW_SHA="$(git rev-parse HEAD)"
echo "[deploy] Deploying commit: ${NEW_SHA}"

# 4. Install dependencies deterministically
echo "[deploy] 4/8 Installing dependencies (pnpm install --frozen-lockfile)..."
pnpm install --frozen-lockfile

# 5. Build packages & apps (note: @vantora/db uses --if-present if noEmit/no build script)
echo "[deploy] 5/8 Building @vantora/shared, @vantora/db, @vantora/api, @vantora/web..."
pnpm --filter @vantora/shared build \
  && pnpm --filter @vantora/db --if-present build \
  && pnpm --filter @vantora/api build \
  && pnpm --filter @vantora/web build

# Copy Next.js standalone static & public assets
STANDALONE_APP="${REPO_ROOT}/apps/web/.next/standalone/apps/web"
if [[ ! -f "${STANDALONE_APP}/server.js" ]]; then
  echo "[deploy] ERROR: Standalone server missing at ${STANDALONE_APP}/server.js" >&2
  exit 1
fi
rm -rf "${STANDALONE_APP}/.next/static"
mkdir -p "${STANDALONE_APP}/.next"
cp -r "${REPO_ROOT}/apps/web/.next/static" "${STANDALONE_APP}/.next/static"
if [[ -d "${REPO_ROOT}/apps/web/public" ]]; then
  rm -rf "${STANDALONE_APP}/public"
  cp -r "${REPO_ROOT}/apps/web/public" "${STANDALONE_APP}/public"
fi
mkdir -p "${STANDALONE_APP}/.next/cache"
if id -u "${APP_USER}" >/dev/null 2>&1; then
  chown -R "${APP_USER}:${APP_USER}" "${REPO_ROOT}/apps/web/.next/standalone"
fi

# 6. Run SQL migrations with least-privilege vantora_migrator credentials
echo "[deploy] 6/8 Applying database migrations..."
if [[ -f "${MIGRATOR_ENV_FILE}" ]]; then
  # shellcheck disable=SC1090
  set -a && source "${MIGRATOR_ENV_FILE}" && set +a
fi
: "${DATABASE_MIGRATOR_URL:?DATABASE_MIGRATOR_URL must be set in ${MIGRATOR_ENV_FILE} or env}"
DATABASE_MIGRATOR_URL="${DATABASE_MIGRATOR_URL}" pnpm db:migrate

# 7. Restart systemd services
echo "[deploy] 7/8 Restarting systemd services (vantora-worker, vantora-api, vantora-web)..."
systemctl restart vantora-worker vantora-api vantora-web

# 8. Validate & reload Caddy
echo "[deploy] 8/8 Validating and reloading Caddy..."
if [[ -f "${REPO_ROOT}/infra/caddy/Caddyfile" && "${CADDYFILE}" == "/etc/caddy/Caddyfile" ]]; then
  cp "${REPO_ROOT}/infra/caddy/Caddyfile" "${CADDYFILE}"
  chmod 0644 "${CADDYFILE}"
fi
(
  if [[ -f "${CADDY_ENV_FILE}" ]]; then
    # shellcheck disable=SC1090
    set -a && source "${CADDY_ENV_FILE}" && set +a
  fi
  caddy validate --config "${CADDYFILE}" --adapter caddyfile
)
systemctl reload caddy

# Local smoke checks
echo "[deploy] Running local smoke checks..."
wait_http_ok "api-healthz" "http://127.0.0.1:4000/healthz" 45
wait_http_ok "api-readyz" "http://127.0.0.1:4000/readyz" 45
wait_http_ok "worker-readyz" "http://127.0.0.1:4001/readyz" 45
wait_http_ok "web-healthz" "http://127.0.0.1:3000/api/healthz" 45

echo "[deploy] SUCCESS — commit=${NEW_SHA} (previous=${PREV_SHA})"
