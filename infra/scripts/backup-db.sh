#!/usr/bin/env bash
set -euo pipefail
umask 077

# ==============================================================================
# Vantora Day-1 Native Hourly Database Backup (ZERO Docker, RPO <= 1h)
# Streams native pg_dump -Fc -> pg_restore TOC check -> age encryption ->
# sha256sum -> rclone copyto Backblaze B2 Object Lock -> dead-man ping.
#
# Cron example (hourly at :07 UTC):
#   7 * * * * /opt/vantora/infra/scripts/backup-db.sh >> /var/log/vantora-backup.log 2>&1
# ==============================================================================

# Supplies OFFSITE_BUCKET, AGE_RECIPIENT, POSTGRES_USER, POSTGRES_DB,
# optional POSTGRES_HOST (127.0.0.1), POSTGRES_PORT (5432), POSTGRES_PASSWORD,
# PGPASSFILE, and BACKUP_DEADMAN_PING_URL.
# shellcheck disable=SC1091
source /etc/vantora/backup.env

: "${OFFSITE_BUCKET:?OFFSITE_BUCKET is required}"
: "${AGE_RECIPIENT:?AGE_RECIPIENT is required}"
: "${POSTGRES_USER:?POSTGRES_USER is required}"
: "${POSTGRES_DB:?POSTGRES_DB is required}"

PGHOST="${POSTGRES_HOST:-127.0.0.1}"
PGPORT="${POSTGRES_PORT:-5432}"
export PGHOST PGPORT
if [[ -n "${POSTGRES_PASSWORD:-}" ]]; then
  export PGPASSWORD="${POSTGRES_PASSWORD}"
fi

TMP="$(mktemp -d /tmp/vantora_backup_XXXXXX)"
cleanup() {
  rm -rf "$TMP"
}
trap cleanup EXIT

TS="$(date -u +%Y%m%dT%H%M%SZ)"
HOUR="$(date -u +%H)"
DOW="$(date -u +%u)"
DOM="$(date -u +%d)"

BASENAME="vantora_${TS}.dump.age"
RAW_DUMP="${TMP}/vantora_${TS}.dump"
ENC_DUMP="${TMP}/${BASENAME}"
SUM_FILE="${TMP}/${BASENAME}.sha256"

echo "[backup] Dumping ${POSTGRES_DB} from ${PGHOST}:${PGPORT} at ${TS}..."
pg_dump -Fc --no-owner --no-privileges -h "$PGHOST" -p "$PGPORT" -U "$POSTGRES_USER" "$POSTGRES_DB" > "$RAW_DUMP"

if [[ ! -s "$RAW_DUMP" ]]; then
  echo "[backup] ERROR: pg_dump output is empty" >&2
  exit 1
fi

# Verify custom-format archive TOC is readable before encrypting
pg_restore --list "$RAW_DUMP" >/dev/null

echo "[backup] Encrypting with asymmetric age key..."
age -r "$AGE_RECIPIENT" -o "$ENC_DUMP" "$RAW_DUMP"
rm -f "$RAW_DUMP"

# Generate checksum referencing canonical latest.dump.age name for restore-drill.sh
(
  cd "$TMP"
  sha256sum "$BASENAME" > "$SUM_FILE"
  cp "$ENC_DUMP" "${TMP}/latest.dump.age"
  sha256sum "latest.dump.age" > "${TMP}/latest.dump.age.sha256"
)

echo "[backup] Uploading hourly encrypted archive to ${OFFSITE_BUCKET}..."
rclone copyto "$ENC_DUMP" "${OFFSITE_BUCKET}/hourly/${BASENAME}"
rclone copyto "$SUM_FILE" "${OFFSITE_BUCKET}/hourly/${BASENAME}.sha256"

if [[ "$HOUR" == "00" ]]; then
  rclone copyto "$ENC_DUMP" "${OFFSITE_BUCKET}/daily/${BASENAME}"
  rclone copyto "$SUM_FILE" "${OFFSITE_BUCKET}/daily/${BASENAME}.sha256"
  if [[ "$DOW" == "7" ]]; then
    rclone copyto "$ENC_DUMP" "${OFFSITE_BUCKET}/weekly/${BASENAME}"
    rclone copyto "$SUM_FILE" "${OFFSITE_BUCKET}/weekly/${BASENAME}.sha256"
  fi
  if [[ "$DOM" == "01" ]]; then
    rclone copyto "$ENC_DUMP" "${OFFSITE_BUCKET}/monthly/${BASENAME}"
    rclone copyto "$SUM_FILE" "${OFFSITE_BUCKET}/monthly/${BASENAME}.sha256"
  fi
fi

# Update rolling pointers last after immutable archive succeeds
rclone copyto "${TMP}/latest.dump.age" "${OFFSITE_BUCKET}/latest.dump.age"
rclone copyto "${TMP}/latest.dump.age.sha256" "${OFFSITE_BUCKET}/latest.dump.age.sha256"

if [[ -n "${BACKUP_DEADMAN_PING_URL:-}" ]]; then
  curl -fsS -m 10 --retry 3 "$BACKUP_DEADMAN_PING_URL" >/dev/null
fi

echo "[backup] SUCCESS — ${BASENAME} uploaded and verified."
