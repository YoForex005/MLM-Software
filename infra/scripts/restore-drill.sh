#!/usr/bin/env bash
set -euo pipefail
umask 077

# ==============================================================================
# Vantora Native PostgreSQL Restore Drill (ZERO Docker)
# Restores latest encrypted offsite dump into a temporary database
# `vantora_restore_drill` on 127.0.0.1 — NEVER touches the production database —
# verifies zero orphan/unbalanced ledger transactions and zero cached_balance
# drift, and drops the temporary database automatically on EXIT.
# ==============================================================================

# Load OFFSITE_BUCKET, AGE_IDENTITY_FILE, POSTGRES_USER / DRILL_PG_USER,
# optional POSTGRES_HOST (127.0.0.1), POSTGRES_PORT (5432), DRILL_PG_PASS, PGPASSFILE.
# shellcheck disable=SC1091
source /etc/vantora/backup.env

: "${OFFSITE_BUCKET:?OFFSITE_BUCKET is required}"
: "${AGE_IDENTITY_FILE:?AGE_IDENTITY_FILE is required}"

PGHOST="${POSTGRES_HOST:-127.0.0.1}"
PGPORT="${POSTGRES_PORT:-5432}"
DRILL_DB="vantora_restore_drill"
DRILL_PG_USER="${DRILL_PG_USER:-${POSTGRES_USER:-postgres}}"

if [[ -n "${POSTGRES_DB:-}" && "${DRILL_DB}" == "${POSTGRES_DB}" ]]; then
  echo "[drill] ERROR: Refusing to run restore drill against production database '${POSTGRES_DB}'" >&2
  exit 1
fi

export PGHOST PGPORT
if [[ -n "${DRILL_PG_PASS:-}" ]]; then
  export PGPASSWORD="${DRILL_PG_PASS}"
elif [[ -n "${POSTGRES_PASSWORD:-}" ]]; then
  export PGPASSWORD="${POSTGRES_PASSWORD}"
fi

TMP="$(mktemp -d /tmp/vantora_drill_XXXXXX)"
cleanup() {
  dropdb --if-exists -h "$PGHOST" -p "$PGPORT" -U "$DRILL_PG_USER" "$DRILL_DB" >/dev/null 2>&1 || true
  rm -rf "$TMP"
}
trap cleanup EXIT

# 1. Pull latest age-encrypted dump from B2 Object Lock, verify SHA-256, decrypt
echo "[drill] Downloading latest encrypted archive from ${OFFSITE_BUCKET}..."
rclone copyto "${OFFSITE_BUCKET}/latest.dump.age" "$TMP/latest.dump.age"
rclone copyto "${OFFSITE_BUCKET}/latest.dump.age.sha256" "$TMP/latest.dump.age.sha256"
(cd "$TMP" && sha256sum -c latest.dump.age.sha256)
age -d -i "${AGE_IDENTITY_FILE}" -o "$TMP/latest.dump" "$TMP/latest.dump.age"

# 2. Recreate isolated temporary database on loopback PostgreSQL
echo "[drill] Creating temporary database ${DRILL_DB} on ${PGHOST}:${PGPORT}..."
dropdb --if-exists -h "$PGHOST" -p "$PGPORT" -U "$DRILL_PG_USER" "$DRILL_DB"
createdb -h "$PGHOST" -p "$PGPORT" -U "$DRILL_PG_USER" "$DRILL_DB"

psql -h "$PGHOST" -p "$PGPORT" -U "$DRILL_PG_USER" -d "$DRILL_DB" -v ON_ERROR_STOP=1 <<'SQL'
  CREATE EXTENSION IF NOT EXISTS citext;
  CREATE EXTENSION IF NOT EXISTS ltree;
SQL

echo "[drill] Restoring archive with pg_restore --exit-on-error..."
pg_restore --exit-on-error --no-owner --no-privileges \
  -h "$PGHOST" -p "$PGPORT" -U "$DRILL_PG_USER" -d "$DRILL_DB" "$TMP/latest.dump"

# 3. Verify ZERO unbalanced/orphan txs (LEFT JOIN) & 100% member cached_balance parity
echo "[drill] Verifying ledger zero-sum and cached_balance invariants..."
psql -h "$PGHOST" -p "$PGPORT" -U "$DRILL_PG_USER" -d "$DRILL_DB" -v ON_ERROR_STOP=1 <<'SQL'
  DO $$
  DECLARE v_bad INT;
  BEGIN
    SELECT COUNT(*) INTO v_bad FROM (
      SELECT tx.id
      FROM public.ledger_transactions tx
      LEFT JOIN public.ledger_entries e ON e.transaction_id = tx.id
      GROUP BY tx.id
      HAVING COUNT(e.id) < 2
          OR COALESCE(SUM(CASE WHEN e.direction='debit' THEN e.amount ELSE -e.amount END), 1) <> 0
    ) q;
    IF v_bad > 0 THEN RAISE EXCEPTION 'Unbalanced/orphan transactions: %', v_bad; END IF;

    SELECT COUNT(*) INTO v_bad FROM (
      SELECT a.id
      FROM public.ledger_accounts a
      LEFT JOIN public.ledger_entries e ON e.account_id = a.id
      WHERE a.allow_overdraft = false
      GROUP BY a.id, a.normal_balance, a.cached_balance
      HAVING a.cached_balance <> COALESCE(SUM(CASE WHEN e.direction = a.normal_balance THEN e.amount ELSE -e.amount END), 0)
    ) b;
    IF v_bad > 0 THEN RAISE EXCEPTION 'cached_balance drift accounts: %', v_bad; END IF;
  END $$;
SQL

echo "[drill] Restore drill PASSED on native temporary database ${DRILL_DB} (will be dropped on EXIT)."
