#!/usr/bin/env bash
set -euo pipefail

# Vantora Asset Management — PostgreSQL 16/17 initdb role & schema bootstrap
# Mounted at: /docker-entrypoint-initdb.d/00-roles.sh (executable, read-only)
# Required env vars: POSTGRES_USER, POSTGRES_DB, MIGRATOR_PASS, APP_PASS, RECON_PASS

: "${POSTGRES_USER:?POSTGRES_USER is required}"
: "${POSTGRES_DB:?POSTGRES_DB is required}"
: "${MIGRATOR_PASS:?MIGRATOR_PASS is required}"
: "${APP_PASS:?APP_PASS is required}"
: "${RECON_PASS:?RECON_PASS is required}"

psql -v ON_ERROR_STOP=1 \
  --username "${POSTGRES_USER}" \
  --dbname "${POSTGRES_DB}" \
  -v db_name="${POSTGRES_DB}" \
  -v migrator_pass="${MIGRATOR_PASS}" \
  -v app_pass="${APP_PASS}" \
  -v recon_pass="${RECON_PASS}" <<'EOSQL'
-- 1. Required extensions
CREATE EXTENSION IF NOT EXISTS citext;
CREATE EXTENSION IF NOT EXISTS ltree;

-- 2. Dedicated least-privilege login roles (idempotent via \gexec)
SELECT format(
  'CREATE ROLE vantora_migrator LOGIN PASSWORD %L NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT',
  :'migrator_pass'
)
WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'vantora_migrator')\gexec

SELECT format(
  'ALTER ROLE vantora_migrator WITH LOGIN PASSWORD %L NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT',
  :'migrator_pass'
)\gexec

SELECT format(
  'CREATE ROLE vantora_app LOGIN PASSWORD %L NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT',
  :'app_pass'
)
WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'vantora_app')\gexec

SELECT format(
  'ALTER ROLE vantora_app WITH LOGIN PASSWORD %L NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT',
  :'app_pass'
)\gexec

SELECT format(
  'CREATE ROLE vantora_recon LOGIN PASSWORD %L NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT',
  :'recon_pass'
)
WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'vantora_recon')\gexec

SELECT format(
  'ALTER ROLE vantora_recon WITH LOGIN PASSWORD %L NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT',
  :'recon_pass'
)\gexec

-- 3. Per-role session timeout hardening
ALTER ROLE vantora_migrator SET lock_timeout = '10s';
ALTER ROLE vantora_migrator SET statement_timeout = '120s';
ALTER ROLE vantora_migrator SET idle_in_transaction_session_timeout = '60s';
ALTER ROLE vantora_migrator SET timezone = 'UTC';

ALTER ROLE vantora_app SET lock_timeout = '5s';
ALTER ROLE vantora_app SET statement_timeout = '30s';
ALTER ROLE vantora_app SET idle_in_transaction_session_timeout = '15s';
ALTER ROLE vantora_app SET timezone = 'UTC';

ALTER ROLE vantora_recon SET lock_timeout = '5s';
ALTER ROLE vantora_recon SET statement_timeout = '30s';
ALTER ROLE vantora_recon SET idle_in_transaction_session_timeout = '15s';
ALTER ROLE vantora_recon SET timezone = 'UTC';

-- 4. Lock down database & public schema (zero untrusted DDL)
SELECT format('REVOKE ALL ON DATABASE %I FROM PUBLIC', :'db_name')\gexec
SELECT format('GRANT CONNECT, TEMP ON DATABASE %I TO vantora_migrator, vantora_app', :'db_name')\gexec
SELECT format('GRANT CONNECT ON DATABASE %I TO vantora_recon', :'db_name')\gexec

REVOKE CREATE ON SCHEMA public FROM PUBLIC, vantora_app, vantora_recon;
GRANT USAGE, CREATE ON SCHEMA public TO vantora_migrator;
GRANT USAGE ON SCHEMA public TO vantora_app, vantora_recon;
EOSQL

echo "[00-roles.sh] Bootstrapped roles (vantora_migrator, vantora_app, vantora_recon), extensions (citext, ltree), timeouts, and public schema ACLs."
