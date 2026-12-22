#!/usr/bin/env bash
set -euo pipefail
umask 077

# ==============================================================================
# Vantora Native Bare-Metal Linux Deploy Script (ZERO Docker)
# Sequence: flock deploy lock -> isolated Node 24 PATH -> optional pre-deploy
#           age backup -> record rollback SHA -> fetch & checkout as vantora ->
#           pnpm install --frozen-lockfile -> build shared/db/api/web ->
#           copy standalone static/public assets -> idempotent db:migrate ->
#           systemctl restart worker, api, web -> reverse proxy check
#           (nginx -t OR caddy validate & reload, zero config overwrite) ->
#           local /healthz + /readyz smoke checks (journalctl dump on failure).
#
# Usage:
#   sudo bash /opt/vantora/app/infra/scripts/deploy.sh [40-char-commit-sha]
#   TARGET_SHA=<40-char-sha> SKIP_BACKUP=true sudo -E bash infra/scripts/deploy.sh
# ==============================================================================

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "${SCRIPT_DIR}/../.." && pwd)"
STATE_DIR="${STATE_DIR:-/var/lib/vantora}"
ROLLBACK_FILE="${ROLLBACK_FILE:-${STATE_DIR}/last-good-deploy.env}"
DEPLOY_LOCK_FILE="${DEPLOY_LOCK_FILE:-/tmp/vantora-deploy.lock}"
APP_USER="${APP_USER:-vantora}"
APP_HOME="${APP_HOME:-/opt/vantora}"
NODE_BIN_DIR="${NODE_BIN_DIR:-/opt/vantora/node24/bin}"
WEB_ENV_FILE="${WEB_ENV_FILE:-/etc/vantora/web.env}"
MIGRATOR_ENV_FILE="${MIGRATOR_ENV_FILE:-/etc/vantora/migrator.env}"
BACKUP_ENV_FILE="${BACKUP_ENV_FILE:-/etc/vantora/backup.env}"
CADDY_ENV_FILE="${CADDY_ENV_FILE:-/etc/vantora/caddy.env}"
CADDYFILE="${CADDYFILE:-/etc/caddy/Caddyfile}"
SKIP_BACKUP="${SKIP_BACKUP:-false}"
TARGET_SHA="${TARGET_SHA:-${1:-}}"

if [[ -n "${TARGET_SHA}" && ! "${TARGET_SHA}" =~ ^[0-9a-f]{40}$ ]]; then
  echo "[deploy] ERROR: TARGET_SHA must be a 40-character lowercase hex commit SHA (got: ${TARGET_SHA})" >&2
  exit 1
fi

# Exclusive deploy lock so concurrent pushes queue safely and never collide
exec 9>"${DEPLOY_LOCK_FILE}"
if ! flock -w 180 9; then
  echo "[deploy] ERROR: Timed out waiting 180s for deploy lock ${DEPLOY_LOCK_FILE}" >&2
  exit 1
fi

# Prepend isolated Node 24 toolchain without touching /usr/local/bin/node
if [[ -d "${NODE_BIN_DIR}" ]]; then
  export PATH="${NODE_BIN_DIR}:${PATH}"
fi

# Execute repo/build commands as APP_USER so REPO_ROOT stays owned by vantora:vantora
run_as_app() {
  if [[ "$(id -un)" == "${APP_USER}" ]]; then
    env "PATH=${PATH}" "HOME=${APP_HOME}" "$@"
  elif id -u "${APP_USER}" >/dev/null 2>&1; then
    sudo -n -u "${APP_USER}" env "PATH=${PATH}" "HOME=${APP_HOME}" "$@"
  else
    "$@"
  fi
}

dump_service_logs() {
  echo "[deploy] --- Recent service logs (vantora-api, vantora-worker, vantora-web) ---" >&2
  journalctl -u vantora-api -u vantora-worker -u vantora-web -n 30 --no-pager >&2 || true
}

wait_http_ok() {
  local name="$1"
  local url="$2"
  local timeout_sec="${3:-45}"
  local elapsed=0
  while (( elapsed < timeout_sec )); do
    if curl -fsS -m 5 "${url}" >/dev/null 2>&1; then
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

mkdir -p "${STATE_DIR}"
cd "${REPO_ROOT}"

# 1. Optional pre-deploy encrypted backup
if [[ "${SKIP_BACKUP}" == "true" ]]; then
  echo "[deploy] 1/9 Skipping pre-deploy backup (SKIP_BACKUP=true)."
elif [[ -f "${SCRIPT_DIR}/backup-db.sh" && -f "${BACKUP_ENV_FILE}" && -r "${BACKUP_ENV_FILE}" ]]; then
  echo "[deploy] 1/9 Running pre-deploy encrypted database backup..."
  bash "${SCRIPT_DIR}/backup-db.sh"
elif [[ -f "${SCRIPT_DIR}/backup-db.sh" ]]; then
  echo "[deploy] 1/9 Skipping pre-deploy backup (${BACKUP_ENV_FILE} not configured or unreadable)."
else
  echo "[deploy] 1/9 Skipping pre-deploy backup (backup-db.sh not found)."
fi

# 2. Record current SHA for rollback
PREV_SHA="$(run_as_app git -C "${REPO_ROOT}" rev-parse HEAD)"
cat > "${ROLLBACK_FILE}.tmp" <<EOF
PREV_SHA=${PREV_SHA}
RECORDED_AT=$(date -u +%Y-%m-%dT%H:%M:%SZ)
EOF
mv "${ROLLBACK_FILE}.tmp" "${ROLLBACK_FILE}"
echo "[deploy] 2/9 Recorded rollback SHA: ${PREV_SHA}"

# 3. Fetch & checkout cleanly as APP_USER
echo "[deploy] 3/9 Fetching origin/main as ${APP_USER}..."
run_as_app git -C "${REPO_ROOT}" fetch --prune origin main
if [[ -n "${TARGET_SHA}" ]]; then
  if ! run_as_app git -C "${REPO_ROOT}" cat-file -e "${TARGET_SHA}^{commit}" 2>/dev/null; then
    echo "[deploy] ERROR: Commit ${TARGET_SHA} not found after fetching origin/main" >&2
    exit 1
  fi
  echo "[deploy] Checking out target commit ${TARGET_SHA}..."
  run_as_app git -C "${REPO_ROOT}" reset --hard "${TARGET_SHA}"
else
  echo "[deploy] Fast-forwarding to origin/main (git merge --ff-only origin/main)..."
  run_as_app git -C "${REPO_ROOT}" merge --ff-only origin/main
fi
NEW_SHA="$(run_as_app git -C "${REPO_ROOT}" rev-parse HEAD)"
echo "[deploy] Commit: ${PREV_SHA} -> ${NEW_SHA}"

# 4. Install dependencies deterministically as APP_USER
echo "[deploy] 4/9 Installing dependencies (node=$(run_as_app node -v), pnpm=$(run_as_app pnpm -v))..."
run_as_app pnpm --dir "${REPO_ROOT}" install --frozen-lockfile

# 5. Build workspace packages & apps as APP_USER
echo "[deploy] 5/9 Building @vantora/shared, @vantora/db, @vantora/api, @vantora/web..."
run_as_app pnpm --dir "${REPO_ROOT}" --filter @vantora/shared build
run_as_app pnpm --dir "${REPO_ROOT}" --filter @vantora/db --if-present build
run_as_app pnpm --dir "${REPO_ROOT}" --filter @vantora/api build

run_as_app env "WEB_ENV_FILE=${WEB_ENV_FILE}" "REPO_ROOT=${REPO_ROOT}" bash -c '
  set -euo pipefail
  if [[ -f "${WEB_ENV_FILE}" && -r "${WEB_ENV_FILE}" ]]; then
    set -a
    # shellcheck disable=SC1090
    source "${WEB_ENV_FILE}"
    set +a
  fi
  export NODE_ENV=production
  export NEXT_TELEMETRY_DISABLED=1
  pnpm --dir "${REPO_ROOT}" --filter @vantora/web build
'

# Copy Next.js standalone static & public assets
STANDALONE_APP="${REPO_ROOT}/apps/web/.next/standalone/apps/web"
if [[ ! -f "${STANDALONE_APP}/server.js" ]]; then
  echo "[deploy] ERROR: Standalone server missing at ${STANDALONE_APP}/server.js" >&2
  exit 1
fi
run_as_app rm -rf "${STANDALONE_APP}/.next/static"
run_as_app mkdir -p "${STANDALONE_APP}/.next"
run_as_app cp -r "${REPO_ROOT}/apps/web/.next/static" "${STANDALONE_APP}/.next/static"
if [[ -d "${REPO_ROOT}/apps/web/public" ]]; then
  run_as_app rm -rf "${STANDALONE_APP}/public"
  run_as_app cp -r "${REPO_ROOT}/apps/web/public" "${STANDALONE_APP}/public"
fi
run_as_app mkdir -p "${STANDALONE_APP}/.next/cache"
if [[ "$(id -u)" -eq 0 ]] && id -u "${APP_USER}" >/dev/null 2>&1; then
  chown -R "${APP_USER}:${APP_USER}" "${REPO_ROOT}/apps/web/.next"
fi

# 6. Idempotent SQL migrations with least-privilege vantora_migrator credentials
echo "[deploy] 6/9 Checking database migrations..."
if [[ -f "${MIGRATOR_ENV_FILE}" && -r "${MIGRATOR_ENV_FILE}" ]]; then
  (
    set -a
    # shellcheck disable=SC1090
    source "${MIGRATOR_ENV_FILE}"
    set +a
    if [[ -n "${DATABASE_MIGRATOR_URL:-}" ]]; then
      echo "[deploy] Applying idempotent SQL migrations (pnpm db:migrate)..."
      export NODE_ENV=production
      pnpm --dir "${REPO_ROOT}" db:migrate
    else
      echo "[deploy] Skipping migrations (DATABASE_MIGRATOR_URL not defined in ${MIGRATOR_ENV_FILE})."
    fi
  )
elif [[ -f "${MIGRATOR_ENV_FILE}" ]]; then
  echo "[deploy] Skipping migrations (${MIGRATOR_ENV_FILE} exists but is not readable by $(id -un))."
else
  echo "[deploy] Skipping migrations (${MIGRATOR_ENV_FILE} not found)."
fi

# 7. Restart ONLY Vantora app services (never restart PostgreSQL, Redis, or host services)
echo "[deploy] 7/9 Restarting systemd services (vantora-worker, vantora-api, vantora-web)..."
systemctl restart vantora-worker vantora-api vantora-web

# 8. Reverse proxy check (auto-detect, zero clobbering of live configs)
echo "[deploy] 8/9 Verifying reverse proxy..."
if systemctl is-active --quiet nginx; then
  echo "[deploy] Detected active Nginx — validating config (nginx -t, no overwrite)..."
  nginx -t
elif systemctl is-active --quiet caddy; then
  echo "[deploy] Detected active Caddy — validating and reloading ${CADDYFILE}..."
  (
    if [[ -f "${CADDY_ENV_FILE}" && -r "${CADDY_ENV_FILE}" ]]; then
      set -a
      # shellcheck disable=SC1090
      source "${CADDY_ENV_FILE}"
      set +a
    fi
    caddy validate --config "${CADDYFILE}" --adapter caddyfile
  )
  systemctl reload caddy
else
  echo "[deploy] WARNING: Neither nginx nor caddy is active — skipping reverse proxy check." >&2
fi

# 9. Post-deploy health checks
echo "[deploy] 9/9 Running post-deploy health checks..."
if ! (
  wait_http_ok "api-healthz" "http://127.0.0.1:4000/healthz" 45 \
    && wait_http_ok "api-readyz" "http://127.0.0.1:4000/readyz" 45 \
    && wait_http_ok "worker-readyz" "http://127.0.0.1:4001/readyz" 45 \
    && wait_http_ok "web-healthz" "http://127.0.0.1:3000/api/healthz" 45
); then
  dump_service_logs
  echo "[deploy] FAILED. Previous commit recorded in ${ROLLBACK_FILE} (if present)." >&2
  exit 1
fi

echo "[deploy] SUCCESS — commit=${NEW_SHA} (previous=${PREV_SHA})"
