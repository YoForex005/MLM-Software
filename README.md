<div align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="./apps/web/public/brand/vantora-lockup-dark.png" />
    <source media="(prefers-color-scheme: light)" srcset="./apps/web/public/brand/vantora-lockup-light.png" />
    <img alt="Vantora Asset Management" src="./apps/web/public/brand/vantora-lockup-dark.png" width="360" />
  </picture>

  <h1>Vantora Asset Management</h1>
  <p><strong>Capital With A Global Perspective</strong></p>
  <p>
    Institutional asset-management &amp; network-ledger platform featuring a mathematically hardened PostgreSQL double-entry core, isolated <code>ops.*</code> administration, zero-VPS-key BSC BEP20 custody, native bare-metal Linux deployment (<code>systemd</code> + Caddy 2 + PostgreSQL 16 + Redis 8.2 + UFW — zero Docker), and flat-hairline Obsidian &amp; Champagne Gold UX.
  </p>
</div>

---

## Architecture Overview

Vantora separates public member workflows, privileged administration, asynchronous financial workers, and durable accounting behind a native Caddy 2 reverse proxy and UFW host firewall — with **zero Docker** in development, CI, or production:

```mermaid
flowchart TB
  subgraph CLIENTS["Clients & Off-VPS Custody"]
    MEMBER["Member Browser (APP_DOMAIN)"]
    ADMIN["Admin Browser (ops.APP_DOMAIN + CIDR Allowlist + TOTP 2FA)"]
    SAFE["Safe Multisig Hardware Signers (Off-VPS)"]
  end

  subgraph EDGE["Edge Layer (Native UFW + Caddy 2)"]
    CADDY["Caddy 2 (Auto-TLS / route blocks / Log Redaction)"]
  end

  subgraph APP["Loopback systemd Services (user: vantora)"]
    WEB["vantora-web.service — Next.js 16.5.3 Standalone (127.0.0.1:3000)"]
    API["vantora-api.service — Fastify 5.12.10 HTTP API (127.0.0.1:4000)"]
    WORKER["vantora-worker.service — BullMQ 6.9.0 Worker (127.0.0.1:4001/readyz)"]
  end

  subgraph DATA["Loopback Native Data Services"]
    PG["PostgreSQL 16 (127.0.0.1:5432 — migrator / app / recon)"]
    REDISQ["redis-vantora-queue 8.2 (127.0.0.1:6379 — noeviction + AOF)"]
    REDISC["redis-vantora-cache 8.2 (127.0.0.1:6380 — allkeys-lru, no EVAL)"]
  end

  MEMBER -->|"HTTPS"| CADDY
  ADMIN -->|"HTTPS (IP Allowlist)"| CADDY
  SAFE -.->|"2-of-3 / 3-of-5 MultiSend TX"| DATA

  CADDY -->|"SSR / RSC / Assets (127.0.0.1:3000)"| WEB
  CADDY -->|"/api/v1/* (127.0.0.1:4000; portal blocks admin)"| API
  WEB -->|"API_INTERNAL_URL (no DB/JWT secrets)"| API

  API -->|"vantora_app + post_ledger_tx()"| PG
  API -->|"Queues & Locks"| REDISQ
  API -->|"Sliding Rate Limits"| REDISC
  REDISQ <-->|"Consume Jobs"| WORKER
  WORKER -->|"Idempotent Financial Jobs"| PG
```

### Technology Stack

| Layer | Version / Pin | Role |
| :--- | :--- | :--- |
| **Web Frontend** (`@vantora/web`) | Next.js `16.5.3` (App Router, `proxy.ts`, standalone), React `19.3.1`, Tailwind CSS `4.3.5`, TypeScript `5.9.3` | Obsidian & Champagne Gold UI (`#070708` dark default + warm alabaster light parity via SSR `vantora_theme` cookie, zero inline `<script>`). TanStack Table v8 + Virtual, `nuqs`, `d3-hierarchy` SVG binary tree. |
| **API & Worker** (`@vantora/api`) | Fastify `5.12.10` (ESM), Zod `4.6.7`, Pino `10.4.0`, BullMQ `6.9.0`, `ioredis` `6.2.0`, `@node-rs/argon2` `2.2.2`, `jose` `6.3.1`, `sharp` `0.35.6`, `pdfkit` `0.21.0`, `write-excel-file` `4.1.21`, `viem` `2.58.14` | Auth, RBAC, member/admin workflows, envelope-encrypted uploads (`/var/lib/vantora/uploads`), pure-JS PDF & formula-sanitized CSV/XLSX exports, and idempotent commission/rollup workers. |
| **Database Layer** (`@vantora/db`) | PostgreSQL `16` (prod) / `17` (local dev), Drizzle ORM `0.45.4`, `decimal.js` `10.6.0` | SQL-first migrations (`001_schema_and_hardened_ledger.sql`), hardened double-entry triggers, `SECURITY DEFINER` ledger posting functions, least-privilege roles, seed, and legacy Excel ETL. |
| **Shared Contracts** (`@vantora/shared`) | TypeScript `5.9.2`, Zod `4.6.7`, `decimal.js` `10.6.0`, `uuid` `14.0.3` | Shared enums, RBAC permission matrix, fixed-precision decimal/wei math, spreadsheet sanitization, validation schemas, and BSC/domain constants. |
| **Queues & Cache** | Native Redis `>= 8.2` (`redis-vantora-queue` `:6379` + `redis-vantora-cache` `:6380`) | `redis-queue` uses `noeviction` + AOF (`maxmemory 384mb`) for BullMQ durability; `redis-cache` uses `allkeys-lru` (`maxmemory 192mb`) with `EVAL`/`EVALSHA` disabled. |
| **Edge Proxy & TLS** | Native Caddy `2` (`systemd`) | Auto-TLS (HTTP/1–3), strict `route {}` ordering, `www.` apex redirect, `ADMIN_ALLOWED_CIDRS` IP gate, query/header log redaction, `X-Forwarded-Host` overwrite, and `X-Middleware-Subrequest` stripping. |
| **Process Manager & Firewall** | `systemd` + `ufw` (Ubuntu 24.04 LTS / Debian 12) | Hardened unprivileged `vantora` units (`NoNewPrivileges`, `ProtectSystem=strict`, `ReadWritePaths`, `LimitNOFILE=65536`); UFW permits only `22/tcp`, `80/tcp`, `443/tcp`, `443/udp`. |

---

## Security & Financial Integrity

- **Append-only double-entry ledger (`post_ledger_tx`):** All monetary movements execute exclusively via `SECURITY DEFINER public.post_ledger_tx(...)` with immutable triggers on `ledger_transactions`, `ledger_entries`, and `audit_logs`, `trg_ledger_tx_force_xid`, `trg_ledger_entries_same_xact`, deferred zero-sum verification (`trg_ledger_tx_balanced`), `trg_withdrawal_core_immutable`, and SHA-256 `request_hash` idempotency mismatch protection.
- **Exact fixed-precision arithmetic:** `NUMERIC(20,6)` ledger amounts, `NUMERIC(28,18)` accrual remainders, and `NUMERIC(78,0)` raw BEP20 wei (`BigInt` / `decimal.js`). IEEE-754 floating-point math is prohibited for financial values; member credits always truncate via `ROUND_DOWN`.
- **32-way sharded `sys_*` accounts:** 10 system account classes × 32 shards (`320` USDT system accounts) eliminate single-row write convoys during concurrent deposits, topups, ROI accruals, and commission runs.
- **Least-privilege PostgreSQL roles:** Bootstrapped via `packages/db/init/00-roles.sh` — `vantora_migrator` (DDL & migrations), `vantora_app` (zero direct `INSERT`/`UPDATE`/`DELETE` on ledger tables; `EXECUTE` only on `ensure_member_wallet` and `post_ledger_tx`; `INSERT`/`SELECT` only on `audit_logs`), and `vantora_recon` (read-only reconciliation).
- **Hybrid binary + bounded unilevel genealogy:** `network_nodes` tracks binary placement adjacency (`left`/`right` partial uniqueness, zero `ltree` placement paths), `sponsor_closure` enforces `CHECK (depth BETWEEN 0 AND 20)` for `O(1)` level overrides, and `leg_volume_events` rolls up asynchronously into `member_leg_volume_monthly`.
- **Zero-private-key BSC BEP20 custody:** Deposits derive unique static EOAs per member from an offline-generated BIP-44 `xpub` (`BSC_CHAIN_ID=56`, USDT contract `0x55d398326f99059fF775485246999027B3197955`, `18` decimals) confirmed via `>= 2` direct JSON-RPC 2.0 providers at `'finalized'`. Phase 1 payouts settle through off-VPS **Safe Multisig** (`2-of-3` / `3-of-5`, `MultiSend`) hardware wallets.
- **Isolated `ops.*` Admin Console & host boundaries:** Admin UI and `/api/v1/admin/*` run strictly on `ops.<domain>` with host-only `__Host-` cookies, mandatory TOTP 2FA, `ADMIN_ALLOWED_CIDRS` enforcement in Caddy, and direct PostgreSQL revocation checks. The member portal responds `404` for `/admin`, `/console`, `/api/v1/admin/*`, and `/metrics`.
- **Maker-Checker dual control:** Plans, commission rates, salary slabs, adjustments, and withdrawals enforce server-side dual approval (`maker_admin_id !== checker_admin_id`) with immutable audit trails.
- **Default-deny read-only impersonation:** Admin `Login as User` performs a 7-step cross-subdomain `#code=` fragment handoff into a non-renewable read-only impersonation session (`__Host-vnt_m_imp`), denying all mutating member actions by default.
- **Design-system token discipline (zero raw colors in JSX/TSX):** `apps/web/eslint.config.mjs` enforces `no-restricted-syntax` errors banning hardcoded `#hex`, `rgb()`, `hsl()`, `oklch()`, and `oklab()` literals in `apps/web/src/**/*.{ts,tsx,js,jsx}`. All colors flow through `apps/web/src/app/globals.css`.
- **Brand asset guardrail:** The repository master raster (`VANTORA_Logo_8K_Original_Unchanged.png`) contains a confirmed AI-glyph defect (`PERSPECT'VE`) in its bottom tagline band. Production UI uses only the cropped, unpremultiplied-alpha dual-theme assets in `apps/web/public/brand/` and renders `Capital With A Global Perspective` exclusively as live text.
- **Member IDs & KYC scope:** New members receive `VNT...` IDs; migrated legacy members retain `MFX...` verbatim. There is no member-side KYC upload UI — KYC review lives solely inside the Admin CRM panel.

---

## Monorepo Structure

```text
.
├── apps/
│   ├── api/                  # Fastify 5.12.10 HTTP API, BullMQ worker, modules (auth, member, admin)
│   └── web/                  # Next.js 16.5.3 App Router portal & ops.* console, UI primitives, brand assets
├── packages/
│   ├── db/                   # PostgreSQL DDL (sql/001_schema_and_hardened_ledger.sql), Drizzle schemas,
│   │                         # role bootstrap (init/00-roles.sh), migrate, seed, legacy Excel ETL, ledger tests
│   └── shared/               # Shared enums, RBAC permissions, Zod schemas, decimal/wei & crypto utilities
├── infra/
│   ├── caddy/                # Caddyfile (Auto-TLS, route blocks, CIDR allowlist, filtered access logs)
│   ├── redis/                # Native loopback ACL configs (redis-queue.conf.example, redis-cache.conf.example)
│   ├── systemd/              # Hardened units (vantora-api, vantora-worker, vantora-web)
│   └── scripts/              # install-linux-deps.sh, deploy.sh, backup-db.sh, restore-drill.sh, firewall-ufw.sh
├── scripts/                  # Local dev helpers (dev-postgres.ps1, export-brand-assets.py)
├── docs/                     # Architecture v3.0, Design System v1.2, Ajaraa Parity Spec v2.0
├── .github/workflows/ci.yml  # Native ubuntu-latest CI + auto-deploy to bare-metal VPS on main
├── .env.example              # Environment template (production secrets split into /etc/vantora/*.env)
└── AGENTS.md                 # Permanent workspace engineering, token-only, logo, and financial rules
```

---

## Local Development Quickstart

### Prerequisites

- **Node.js** `>= 24.0.0` (LTS)
- **pnpm** `10.34.10` (`corepack enable`)
- **PostgreSQL** `17` (Windows helper via `scripts/dev-postgres.ps1`) or `16` (native Linux/macOS)

### Setup & Run

```bash
# 1. Start isolated local PostgreSQL (Windows PowerShell helper; loopback 127.0.0.1:5432)
#    First time only: powershell -NoProfile -ExecutionPolicy Bypass -File scripts/dev-postgres.ps1 -Action init
pnpm pg:start

# 2. Configure local environment (never commit .env.local)
cp .env.example .env.local

# 3. Install workspace dependencies
pnpm install

# 4. Build shared contracts & API, apply hardened DDL migrations, and seed dev fixtures
pnpm --filter @vantora/shared build
DATABASE_MIGRATOR_URL="postgresql://vantora_migrator:<pass>@127.0.0.1:5432/vantora_dev" pnpm db:migrate
DATABASE_MIGRATOR_URL="postgresql://vantora_migrator:<pass>@127.0.0.1:5432/vantora_dev" pnpm db:seed

# 5. Start web (localhost:3000) & api (localhost:4000) in parallel
pnpm dev
# Optional background worker: pnpm --filter @vantora/api dev:worker

# 6. Run test suites (ledger invariants run as least-privilege vantora_app)
pnpm test

# 7. Typecheck, lint & production build
pnpm typecheck
pnpm lint
pnpm build
```

Local PostgreSQL cluster commands: `pnpm pg:start`, `pnpm pg:stop`, and `pnpm pg:status`. Local dev runs with `REDIS_MODE=memory`, `ALLOW_LOCAL_OPS_PATH=true`, and `UPLOAD_LOCAL_DIR=.local-uploads`.

---

## Legacy Data Migration & One-Time Password Reset

The ETL pipeline (`packages/db/src/migrate-legacy/index.ts`) ingests official Admin Excel/CSV exports placed inside the gitignored **`.local-migration/`** directory (override path via `LEGACY_MIGRATION_DIR`):

- **Required:** `registration_report.{csv,xlsx,xls}`
- **Optional (ingested when present):** `topups`, `fund_request_history`, `usdt_fund_request_report`, `direct_fund_credit`, `withdrawal_history`, `roi_income`, `level_income`, `salary_income`, `roi_compounding_report`

Run after `pnpm db:migrate` and `pnpm db:seed`:

```bash
DATABASE_MIGRATOR_URL="postgresql://vantora_migrator:<pass>@127.0.0.1:5432/vantora_dev" \
  pnpm db:migrate-legacy
```

The importer runs idempotently using deterministic UUIDv7-shaped keys, posts positive reconstructed opening balances via `sys_migration_opening` shards, quarantines duplicate or malformed emails/phones, enforces ledger reconciliation (`unbalancedTransactions = 0`, `cachedBalanceDriftAccounts = 0`), and writes a zero-PII **`discrepancy_report.json`** documenting the three known Excel export gaps:

1. Missing binary `placement_id` / `position_leg` (`left` / `right`) links
2. Negative or P2P-omitted wallet balance deltas
3. Missing per-user `btc_add` BEP20 withdrawal address bindings

**One-Time Password Setup (Zero Legacy Hash Migration):** Legacy login and transaction password hashes are never migrated. Migrated `MFX...` members establish fresh login and transaction passwords via Email OTP or one-time activation code (no username-only resets and no masked PII enumeration oracle), and re-bind their USDT BEP20 withdrawal address via Email OTP step-up during setup. Obtain a one-time read-only legacy database dump before live financial cutover to close the three Excel gaps to zero drift.

---

## Native Bare-Metal Linux Production Deployment (Zero Docker)

Production targets **Ubuntu 24.04 LTS / Debian 12** using **native `systemd`, Caddy 2, PostgreSQL 16, Redis >= 8.2, and UFW** — zero Docker containers. Only Caddy binds public ports `80/tcp`, `443/tcp`, and `443/udp`; PostgreSQL (`5432`), Redis (`6379`/`6380`), Web (`3000`), API (`4000`), Worker health (`4001`), and Caddy admin (`2019`) bind strictly to loopback.

### 1. Bootstrap Host Dependencies

```bash
sudo bash infra/scripts/install-linux-deps.sh
```

Installs Node.js 24 LTS, pnpm 10, PostgreSQL 16, Redis >= 8.2, Caddy 2, `age`, `rclone`, and `ufw`; sets `vm.overcommit_memory = 1`; creates the unprivileged `vantora` system user, `/etc/vantora` (`0750`), and `/var/lib/vantora/uploads/{slips,popups,kyc}`; and installs the `systemd` unit files from `infra/systemd/`.

### 2. Configure Secrets, Redis & Database Roles

Split configuration into least-privilege files under `/etc/vantora/` (`root:vantora`, mode `0640`; see [`.env.example`](.env.example)):

- `/etc/vantora/web.env` — `APP_DOMAIN`, `API_INTERNAL_URL`, `NEXT_PUBLIC_API_URL` (**zero** DB, JWT, OTP, or encryption secrets)
- `/etc/vantora/api.env` — `DATABASE_URL`, `REDIS_QUEUE_URL`, `REDIS_CACHE_URL`, JWT secrets, `OTP_HMAC_SECRET`, `DATA_ENCRYPTION_KEY`, `DATA_KEY_VERSION`, `TRUSTED_PROXY_CIDRS=127.0.0.1,::1`, `UPLOAD_LOCAL_DIR=/var/lib/vantora/uploads`, BSC RPC
- `/etc/vantora/worker.env` — `DATABASE_URL`, `REDIS_QUEUE_URL`, `REDIS_CACHE_URL`, `DATA_ENCRYPTION_KEY`, `UPLOAD_LOCAL_DIR=/var/lib/vantora/uploads`, BSC RPC
- `/etc/vantora/migrator.env` — `DATABASE_MIGRATOR_URL` only
- `/etc/vantora/caddy.env` — `TLS_CONTACT_EMAIL`, `APP_DOMAIN`, `ADMIN_DOMAIN`, `ADMIN_ALLOWED_CIDRS` (space-separated, non-empty)
- `/etc/vantora/backup.env` — `POSTGRES_HOST`, `POSTGRES_PORT`, `POSTGRES_USER`, `POSTGRES_DB`, `OFFSITE_BUCKET`, `AGE_RECIPIENT`, `AGE_IDENTITY_FILE`, `DRILL_PG_USER`, `DRILL_PG_PASS`, `BACKUP_DEADMAN_PING_URL`
- `/etc/redis/vantora-queue.conf` (`:6379`) & `/etc/redis/vantora-cache.conf` (`:6380`) — copied from `infra/redis/*.conf.example`, owned `redis:redis`, mode `0400`

Bootstrap least-privilege PostgreSQL roles once:

```bash
sudo -u postgres env \
  POSTGRES_USER=postgres POSTGRES_DB=vantora \
  MIGRATOR_PASS='<csprng>' APP_PASS='<csprng>' RECON_PASS='<csprng>' \
  bash packages/db/init/00-roles.sh
```

### 3. Enable Pure UFW Firewall

```bash
sudo bash infra/scripts/firewall-ufw.sh
```

Sets `default deny incoming`, `default allow outgoing`, and allows only `22/tcp`, `80/tcp`, `443/tcp`, and `443/udp`.

### 4. Deploy (`infra/scripts/deploy.sh`)

```bash
# flock lock -> isolated Node 24 PATH -> optional pre-deploy age backup ->
# record rollback SHA -> fetch & checkout as vantora ->
# pnpm install --frozen-lockfile -> build shared/db/api/web ->
# copy Next.js standalone static/public assets -> idempotent db:migrate ->
# systemctl restart vantora-worker vantora-api vantora-web ->
# reverse proxy check (nginx -t OR caddy validate & reload, no overwrite) ->
# local /healthz + /readyz checks (journalctl dump on failure)
sudo bash /opt/vantora/app/infra/scripts/deploy.sh
```

### 5. Encrypted Backups & Native Restore Drills

- **Hourly backup (`infra/scripts/backup-db.sh`):** Runs native `pg_dump -Fc --no-owner --no-privileges`, checks archive TOC with `pg_restore --list`, encrypts asymmetrically with `age`, writes SHA-256 checksums, uploads to Backblaze B2 Object Lock via `rclone`, and pings `BACKUP_DEADMAN_PING_URL` (`RPO <= 1h`).
- **Restore drill (`infra/scripts/restore-drill.sh`):** Downloads `latest.dump.age`, verifies SHA-256, decrypts, restores into an isolated temporary native PostgreSQL database `vantora_restore_drill` on `127.0.0.1` (auto-dropped on `EXIT`, never touching production), and asserts zero unbalanced/orphan ledger transactions and zero `cached_balance` drift.

### 6. CI/CD Auto-Deploy (GitHub Actions -> Bare-Metal Linux)

Every push to `main` (and manual `workflow_dispatch` on `main`) runs [`.github/workflows/ci.yml`](.github/workflows/ci.yml) with **zero Docker** in CI or production:

- **Triggers & concurrency:** `push` to `main`/`master`, `pull_request` to `main`/`master`, and `workflow_dispatch`. Stale runs are canceled only for pull requests so production deploys on `main` never abort mid-flight.
- **Required gates before deploy:** `quality-and-build`, `db-and-api-tests` (native PostgreSQL 16 + least-privilege `vantora_app`), and `caddy-validate` must all pass before the `deploy` job starts.
- **Repository secrets (`production` environment):**
  - `DEPLOY_HOST` — VPS hostname or IPv4 address
  - `DEPLOY_PORT` — SSH port (optional; defaults to `22`)
  - `DEPLOY_USER` — dedicated deploy SSH user
  - `DEPLOY_SSH_KEY` — private SSH key loaded via stdin into an ephemeral `ssh-agent` (never written to disk or echoed)
  - `DEPLOY_KNOWN_HOSTS` — pinned SSH host key line(s) enforced with `StrictHostKeyChecking=yes`
  - If any required secret is missing (e.g., on forks/mirrors), the `deploy` job logs a notice and skips cleanly so CI stays green.
- **Restricted SSH forced-command wrapper (`/usr/local/bin/vantora-ci-deploy`):** The deploy key invokes only the forced-command wrapper on the VPS, forwarding the verified 40-character `${GITHUB_SHA}` to `infra/scripts/deploy.sh` (serialized via `flock` on `/tmp/vantora-deploy.lock`).
- **Zero-Docker deployment & verification flow:** `deploy.sh` prepends `/opt/vantora/node24/bin` (leaving `/usr/local/bin/node` untouched), runs git/pnpm/builds as `vantora` (sourcing `/etc/vantora/web.env` for Next.js standalone build), runs idempotent `pnpm db:migrate` when `/etc/vantora/migrator.env` defines `DATABASE_MIGRATOR_URL`, restarts only `vantora-worker`, `vantora-api`, and `vantora-web`, validates active Nginx (`nginx -t` without overwriting configs) or Caddy, verifies local loopback health endpoints (`:4000/healthz`, `:4000/readyz`, `:4001/readyz`, `:3000/api/healthz` with `journalctl` dump on failure), and then the runner verifies live HTTPS routes and host isolation (`200` on client `/signin` and `/api/healthz`, `404` on client `/console`, `200` on admin `/console/login`, `404` on admin `/signin`).

---

## Documentation

| Document | Scope |
| :--- | :--- |
| [`docs/architecture.md`](docs/architecture.md) | Full-stack system & native bare-metal Linux deployment architecture (`v3.0`), double-entry ledger DDL contract, BSC BEP20 custody, auth/impersonation, and DR runbooks. |
| [`docs/design-system.md`](docs/design-system.md) | Authoritative Obsidian & Champagne Gold design system (`v1.2`), WCAG contrast table, typography, semantic tokens, brand-asset crop spec, and 11 component blueprints. |
| [`docs/functional-parity-ajaraa.md`](docs/functional-parity-ajaraa.md) | Verified PII-free business parity specification (`v2.0`), Excel export gap analysis, commission rules, and Member/Admin workflows. |
| [`AGENTS.md`](AGENTS.md) | Permanent workspace rules enforcing logo guardrails, token-only styling, responsive/a11y standards, and server-authoritative ledger hygiene. |

---

## Privacy & Repository Hygiene

Never commit secrets, real member PII, database backups, keys/certificates, uploads, or legacy exports. `.gitignore` excludes `.env*` (except `.env.example`), `.local-pgdata/`, `.local-migration/`, `.local-uploads/`, `*.dump`, `*.age`, `*.csv`, `*.xlsx`, `*.xls`, `*.pem`, `*.key`, `*.p12`, and `*.pfx`.
