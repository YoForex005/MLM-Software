# Vantora Asset Management — Full-Stack System & Linux Deployment Architecture

> **Document Status:** Deep-Reviewed Production Gold Master (`v3.0`)  
> **Supersedes:** `v2.0` (all P0/P1 findings across 5 independent deep-research audits resolved — PostgreSQL 16 internals & ledger, BSC BEP20 payment/custody, auth/migration/impersonation security, Linux SRE/Caddy 2/Compose boot safety, and 2026 CVE/EOL stack pinning — plus all 5 product/ops decisions locked; see [Section 12](#12-change-log--unbiased-review-resolution-table)).  
> **Scope:** Full-stack architecture for the Vantora Asset Management Institutional MLM & Asset Management Platform (`5,331` migrated users baseline): Member Portal, Isolated Admin Console (`ops.{$APP_DOMAIN}`), Core API, Double-Entry Ledger & Commission Workers, BIP-44 BSC BEP20 Deposit & Safe Multisig Payout Architecture, Legacy Migration, Security, DR, and Production Linux Deployment.  
> **Companion Documents:**  
> - `docs/design-system.md` — Authoritative Vantora Frontend Design System (`globals.css` / semantic tokens, Antigravity/Linear flat hairline layout, Obsidian & Champagne Gold `H: 35°–38°`, warm alabaster light parity, 11 UI primitives).  
> - `AGENTS.md` — Permanent workspace engineering, token-only, logo, responsive, and financial-integrity rules.  
> **Brand Asset:** `VANTORA_Logo_8K_Original_Unchanged.png` (repository root master asset; read-only, never mutate). Always crop out the defective bottom `PERSPECT'VE` tagline band when deriving alpha-transparent assets into `apps/web/public/brand/` and render `CAPITAL WITH A GLOBAL PERSPECTIVE` strictly in live HTML/SVG typography. Never copy the raw master PNG into `apps/web/public/` or serve it in production bundles.

---

## 1. Executive Architecture Summary & Locked Decisions

Vantora Asset Management pairs **institutional flat-hairline UX** with a **mathematically hardened, append-only PostgreSQL 16.16 double-entry ledger**, **bounded Hybrid Binary adjacency + Sponsor Unilevel genealogy**, **zero-VPS-key BSC BEP20 custody**, and **crash-safe idempotent financial workers** running on reproducible, CVE-patched Linux infrastructure.

1. **Mathematically Hardened Financial Core:** All balances move exclusively through `SECURITY DEFINER post_ledger_tx(...)` (`SET search_path = pg_catalog, public, pg_temp`) with composite currency foreign keys (including `reverses_tx_id` / `adjustment_of_tx_id`), `BEFORE INSERT` `tx_xid` enforcement, deferred unbounded-`NUMERIC` zero-sum checks on `ledger_transactions`, `TEXT` SHA-256 `request_hash` payload-mismatch detection (`409 Conflict`), 32-way sharded system accounts (zero write convoy), `ROUND_DOWN` member credit truncation with `accrual_remainder` carry (`credit = 0` handled without calling `post_ledger_tx`), `tx_xid < pg_snapshot_xmin(pg_current_snapshot())` GL watermarks, and **one strict global lock hierarchy** eliminating `42501` privilege crashes and AB-BA deadlocks.
2. **Hardened Admin, Session & Impersonation Isolation:** The Admin Console is locked to a **dedicated `ops.{$APP_DOMAIN}` subdomain** (`(admin)/console/*`) with host-only `__Host-` cookies, `Host` header + `(admin)/console/layout.tsx` guards (never relying on `proxy.ts` alone), `NODE_ENV=production => COOKIE_SECURE=true` startup assertion, direct PostgreSQL admin revocation checks (zero reliance on `allkeys-lru` cache), separate Login vs Transaction Password Argon2id semaphores, `7-step` `#code=` fragment impersonation handoff with non-renewable `__Host-vnt_m_imp` default-deny read-only sessions, HMAC-SHA256 peppered OTP/activation codes, and fail-closed CSRF checks.
3. **Zero-Private-Key BSC BEP20 Custody:** Deposits use **BIP-44 `xpub`-derived unique static EOA addresses per user (`deposit_addresses`)** — zero private keys on the VPS, eliminating same-amount collisions and tx-hash front-running — verified with exact `18`-decimal `BigInt` / `NUMERIC(78,0)` math on BEP20 USDT (`0x55d398326f99059fF775485246999027B3197955`, `chain_id = 56`) via `>= 2` direct JSON-RPC 2.0 providers using `eth_getBlockByNumber('finalized', false)` (`0.45s` post-Fermi/Osaka blocks). Phase 1 withdrawals execute 100% via **Safe Multisig** (`multisig.bnbchain.org`, `2-of-3` / `3-of-5` hardware wallets, `MultiSend` batching) verified on-chain before settling escrow.
4. **Boot-Safe, CVE-Patched Native Bare-Metal Linux Operations (Zero Docker):** Standardized strictly on **native `systemd` + Caddy 2 + PostgreSQL 16 + Redis >= 8.2 + UFW** on **Ubuntu 24.04 LTS / Debian 12** using Node.js 24 LTS, wrapped inside `route { ... }` Caddy blocks with URI token redaction, `X-Forwarded-Host` overwrite, and `X-Middleware-Subrequest` stripping, loopback-only data/app bindings (`127.0.0.1`), `infra/scripts/deploy.sh`, Day-1 lean hourly `age`-encrypted `pg_dump` (`RPO <= 1h`), native `vantora_restore_drill` verification, and pure **UFW** host firewalling.

### Locked Product & Architecture Decisions (All Open Questions Closed)

| Decision | Locked Choice | Architectural Impact |
| :--- | :--- | :--- |
| **1. Admin Hosting** | **Dedicated `ops.{$APP_DOMAIN}` subdomain** (`(admin)/console/*`) | Primary Caddy server block, IP/VPN allowlist across UI + `/api/v1/admin/*`, host-only `__Host-vnt_a_*` cookies (`SameSite=Strict`), `Host` + layout guard. *(Obscured single-domain prefix retained strictly as a non-default footnote in §4.2.)* |
| **2. Member IDs** | New signups: **`VNT` + digits**; migrated Ajaraa users: **`MFX...` verbatim** | `vnt_member_seq` generates `VNT100001+` for new accounts; migrated records preserve `MFX...` in both `member_code` and `legacy_user_code`. |
| **3. Member-Side KYC Upload** | **Explicitly skipped on Member Portal** | No `/kyc` route and no `/api/v1/kyc/upload` endpoint on the Member Portal. Admin `view_profile` retains the per-document KYC review panel (`PAN` / `Aadhar Front` / `Aadhar Back`) with clean `kyc_submissions.status` enum for Ajaraa parity. |
| **4. Commission & Plan Rules** | **100% Admin-configurable DB tables** (Maker-Checker audited) | Stored in `system_settings`, `plans`, `level_income_rules`, and `salary_slabs`, pre-seeded with verified Ajaraa defaults: **`7%` monthly ROI** (closing day **11**, `00:00 UTC`), **`5-day` ROI Compounding window** (hidden/blocked if same-month withdrawal exists), **`2%` monthly Salary slabs** (`30:70`/`70:30`, starting `$2,000 → $40` & `$5,000 → $100`), configurable **Level % depth `<= 20`**, configurable **first-topup activation fee**, **`Zero` vs `Investment` plans**, configurable **earning cap**, **`0%` default withdrawal fee**. |
| **5. Legacy Data Source** | **Admin Web Panel Excel exports only** (no direct MySQL/SSH access) | §11 documents exact coverage (`5,331` users, sponsors, deposits, topups, withdrawals, incomes), structural gaps vs DB dump (`placement_id`/`LEFT`/`RIGHT`, P2P-adjusted exact wallet balances, per-user `btc_add`), local-dev seeding + discrepancy report, optional BEP20 re-bind via Email OTP during one-time setup, and strong recommendation for a one-time DB dump before live financial cutover. |

### Architectural Decision Rationale & 2026 Pinned Stack Versions

| Layer | Pinned Baseline (2026 CVE-Hardened) | Key Rationale | Rejected Alternatives & Why |
| :--- | :--- | :--- | :--- |
| **Frontend (`apps/web`)** | **Next.js `>= 16.5.2`** (Active LTS), **React `>= 19.2.4`**, **Tailwind `>= 4.3.5`**, TS strict, `output: 'standalone'` | Next.js 16 uses **`proxy.ts`** (replacing deprecated `middleware.ts`); React `>= 19.2.4` patches React2Shell `CVE-2025-55182` (CVSS 10.0) + `CVE-2025-55184` / `CVE-2025-67779`. Includes `nuqs`, TanStack Table v8 + Virtual, `d3-hierarchy` + custom SVG binary tree. | **Next.js 15** (reaches EOL **Jan 31, 2027**); separate `packages/ui` package (removed — single consumer adds build friction); relying on `proxy.ts` alone without `Host` + layout auth guard. |
| **Backend API (`apps/api`)** | **Fastify `>= 5.12.10`** (TS ESM), **Zod `v4.2+`** (`@vantora/shared`), OpenAPI 3.1, Pino | Patches `CVE-2026-133326` (early-disconnect auth bypass), `CVE-2026-154395` (HTTP/2 DoS), and `CVE-2026-135218` (1-byte chunk DoS). Explicitly sets `requestTimeout` and locks `trustProxy` strictly to loopback (`127.0.0.1,::1`). | NestJS (DI overhead hides lock order); Express 4/5 (weaker schema typing); unbounded `trustProxy: true` (IP spoofing); Serverless (poor fit for pooled ACID locks & long workers). |
| **Database & ORM (`packages/db`)** | **PostgreSQL `16.16-bookworm`** + **Drizzle ORM `>= 0.45.2`** (SQL-first migrations) | `16.16` fixes Nov 2026 `CVE-2026-6460` (CVSS 8.8) + 51 CVEs; Drizzle `>= 0.45.2` fixes `CVE-2026-39356` (identifier SQLi), reinforced by static column allowlists on all sortable reports. `bookworm` ensures glibc collation parity. | `postgres:16-alpine` (musl collation drift); unpinned `16.x`; dynamic user-supplied SQL identifiers; `ltree` on skewed binary `placement_path` (8,191-byte GiST crash). |
| **Queues & Ephemeral Cache** | **Split Redis `>= 8.2.2`** (or **Valkey**): `redis-queue` (`noeviction` + AOF, `maxmemory 384mb`) & `redis-cache` (`allkeys-lru`, `maxmemory 192mb`, **`EVAL`/`EVALSHA` disabled**) + **BullMQ** (3 queues) | Fixes `CVE-2025-49844` (RediShell, CVSS 10.0). Isolates durable BullMQ queues & distributed locks (`redis-queue`) from evictable rate-limit cache (`redis-cache`). Disabling Lua scripting on `redis-cache` shrinks blast radius while keeping BullMQ atomic scripts functional on `redis-queue`. | Single Redis instance (eviction/OOM blast radius); Redis 7.x; storing admin revocation or locks in `allkeys-lru` `redis-cache`; `EVAL`/`EVALSHA` enabled on cache tier; Kafka/RabbitMQ. |
| **Crypto, Image & Exports** | **`@node-rs/argon2 >= 2.2.2`**, **`sharp >= 0.35.0`**, **zero-eval XLSX writer (`write-excel-file` / streaming sanitized CSV + hardened XLSX builder)**, **`PDFKit`** | Rust NAPI-RS Argon2id with **separate semaphores for Login vs Txn Password**; `sharp.block(...)` disables GIF/TIFF/VIPS loaders at startup; programmatic `PDFKit` keeps Chromium out of worker; strict formula-injection escaping on every spreadsheet export. | **`exceljs <= 4.4.0`** (rejected — active 2026 CVEs, risky table-totals/file-path APIs); Playwright/Chromium PDF rendering inside worker (massive RAM/attack surface); unbounded Argon2id concurrency. |
| **Object Storage / Uploads** | **Local encrypted disk (`/var/lib/vantora/uploads`)** Day-1 or **S3 / R2 / B2** | Envelope-encrypted blobs (`AES-256-GCM` + `DATA_KEY_VERSION`) owned `vantora:vantora` (`0750`), backed up alongside WORM Object Lock DB backups. | Unencrypted disk blobs or public static serving. |
| **Reverse Proxy & TLS** | **Native Caddy `2`** (`systemd`) | Auto ACME TLS, HTTP/3, `route { ... }` strict directive order, `www.` redirect, `format filter` URI redaction, `X-Forwarded-Host` overwrite, `X-Middleware-Subrequest` stripping. | Unguarded Caddy `handle` blocks (`sortRoutes` bypass risk); Nginx + Certbot cron; container proxy layers. |
| **Runtime & Host** | **Node.js `24` LTS** (through **Apr 2028**), **Native `systemd` + UFW** on **Ubuntu 24.04 LTS / Debian 12** | Zero Docker overhead, native glibc runtime, strict `ProtectSystem=strict` / `NoNewPrivileges` unit hardening, pure UFW (`22`, `80`, `443`). | **Node.js 22** (EOL Apr 2027); Docker/Compose runtime complexity; exposing app/DB ports publicly. |
| **Financial Arithmetic** | **`NUMERIC(20,6)`** ledger, **`NUMERIC(12,6)`** bps, **`NUMERIC(28,18)`** remainders, **`NUMERIC(78,0)`** raw BEP20 wei (`BigInt`) | Zero binary IEEE-754 drift end-to-end (`decimal.js` in `@vantora/shared` + native `BigInt` for `18`-decimal BEP20 USDT). Member credits always `ROUND_DOWN`. | JS `number` / `FLOAT`; integer-only bps; `6`-decimal assumptions on BSC BEP20 USDT (BSC USDT is **`18` decimals**!). |

---

## 2. High-Level System Topology

Only **Caddy 2** binds public ports (`80/tcp`, `443/tcp`, `443/udp`). All application services (`systemd`), PostgreSQL `16`, and both Redis `>= 8.2` instances bind exclusively to **loopback (`127.0.0.1`)** with zero published ports. Host firewall rules use pure **UFW** (`default deny incoming`, allow `22/tcp`, `80/tcp`, `443/tcp`, `443/udp`).

```mermaid
flowchart TB
  subgraph CLIENTS["External Clients and Callbacks"]
    MEMBER["Member Browser (portal domain)"]
    ADMIN["Admin Browser (ops subdomain + VPN / IP Allowlist + 2FA)"]
    SAFE_OPS["Safe Multisig Signers (Hardware Wallets, Off-VPS)"]
  end

  subgraph EDGE["Linux Host Edge Layer (Pure UFW Firewall)"]
    CADDY["Caddy 2.11.9 (route blocks / Auto-TLS / Log Redact / Strip Bypass Header)"]
  end

  subgraph APP["Private Application Network (No Public Ports)"]
    WEB["apps/web - Next.js 16.5.2 Standalone (node:24-slim, read_only)"]
    API["apps/api - Fastify 5.12.10 HTTP (0.0.0.0:4000, pool=15)"]
    WORKER["apps/api - BullMQ Worker (0.0.0.0:4001, 3 Queues, pool=10)"]
    MIGRATOR["migrator - One-Shot Ops Profile (vantora_migrator)"]
  end

  subgraph DATA["Private Data Layer (Internal Bridge Only)"]
    PG["PostgreSQL 16.16-bookworm (Roles: migrator / app / recon, shm 256mb)"]
    REDISQ["redis-queue 8.2.2 (noeviction + AOF + 384mb + Locks)"]
    REDISC["redis-cache 8.2.2 (allkeys-lru + 192mb + No EVAL)"]
  end

  subgraph EXT["External Services & Offsite DR"]
    S3["S3 / R2 / B2 Object Storage (Envelope-Encrypted Slips, Popups, Exports, Legacy KYC)"]
    DR["Backblaze B2 WORM Bucket (Day-1 Hourly age-Dump / Day-30 pgBackRest PITR)"]
    SMTP["SMTP / Email OTP & Turnstile Verification & Telegram Alerts"]
    BSC["BSC JSON-RPC 2.0 Quorum (NodeReal MegaNode + QuickNode / Alchemy)"]
  end

  MEMBER -->|"HTTPS portal domain"| CADDY
  ADMIN -->|"HTTPS ops subdomain (IP allowlist)"| CADDY
  SAFE_OPS -.->|"Offline 2-of-3 / 3-of-5 MultiSend TX"| BSC

  CADDY -->|"HTML / RSC / Static Assets"| WEB
  CADDY -->|"/api/v1/* (portal blocks /api/v1/admin/*)"| API
  WEB -->|"Internal HTTP SSR (no DB secrets)"| API

  API -->|"vantora_app + post_ledger_tx() + Direct Admin Revocation"| PG
  API -->|"Enqueue / Outbox / Run Locks"| REDISQ
  API -->|"Sliding Rate Limits (No Revocation)"| REDISC
  REDISQ <-->|"Consume 3 Queues & Locks"| WORKER
  WORKER -->|"1-Tx-per-Sub Ledger + Micro-Batch Rollup + SKIP LOCKED"| PG
  MIGRATOR -.->|"Deploy-time SQL Migrations"| PG

  PG -.->|"Day-1 Hourly age-Dump / Day-30 WAL PITR"| DR
  API -->|"Authenticated Streaming Proxy (Envelope AES-GCM)"| S3
  WORKER -->|"Zero-Eval XLSX / PDFKit / Sharp Popups"| S3
  WORKER -->|"Email OTP / Alerts"| SMTP
  WORKER -->|"eth_getBlockByNumber finalized + Transfer Log Quorum"| BSC
  API -->|"Read-only Intent Verification / Re-bind Checks"| BSC
```

### Runtime Separation & Connection Budgets

- **`apps/web` (Next.js `>= 16.5.2`):** Pure presentation shell, SSR `vantora_theme` cookie bootstrap, `proxy.ts` host routing, zero database connections, zero JWT/encryption/pepper/DB secrets in `/etc/vantora/web.env`.
- **`apps/api` HTTP server (`dist/server.js`):** Handles synchronous REST, auth, RBAC, `Host` header validation, direct PostgreSQL admin revocation checks, CSRF, separate Login & Txn-Password Argon2id semaphores, authenticated S3 streaming proxy, and SSE event streams. `pg.Pool` max = **`15`**. `/readyz` checks **PG `SELECT 1` + `redis-queue` `PING` + `redis-cache` `PING` ONLY** (never checks worker heartbeat — eliminates startup/deploy deadlock!).
- **`apps/api` Worker (`dist/worker.js`):** Same compiled artifact driving the `outbox_events` `SKIP LOCKED` relay, `bsc_scanner_cursors` finalized-block watcher, `leg_volume_events` single-writer micro-batch rollup, and 3 BullMQ queues (`ledger-batch`, `payouts-and-webhooks`, `background-io`). `pg.Pool` max = **`10`**. Exposes independent health on `0.0.0.0:4001/readyz` (monitored by container healthcheck + external alerting, not API readiness).
- **`migrator` (`profiles: [ops]`):** Runs `dist/migrate.js` strictly as `vantora_migrator` during deploy; never stays running alongside HTTP traffic.
- **PostgreSQL `16.16` (`max_connections = 100`):** Reserves headroom for `vantora_migrator` (`2`), `vantora_recon` (`3`), backup/DR (`2`), and emergency superuser ops (`~68` spare; introduce PgBouncer only in multi-replica HA).

---

## 3. Monorepo Directory Structure

`packages/ui` is **removed completely** — UI primitives and design tokens live in `apps/web/src/components/ui/` and `apps/web/src/app/globals.css` (single frontend consumer, matching `AGENTS.md` and `docs/design-system.md`).

```text
vantora-platform/
├── package.json                          # Root scripts (build, dev, typecheck, lint, test)
├── pnpm-workspace.yaml                   # Workspaces: apps/*, packages/*
├── tsconfig.base.json                    # Shared strict TS config (ESM, noUncheckedIndexedAccess)
├── eslint.config.mjs                     # Flat ESLint (raw-color rule scoped strictly to *.{ts,tsx,js,jsx}!)
├── .env.example                          # Documented env schema template (zero secrets)
├── .gitignore                            # MUST ignore .env*, .local-migration/, .local-uploads/, *.dump, *.age, *.csv, *.xlsx, *.pem, *.key
├── VANTORA_Logo_8K_Original_Unchanged.png # Immutable master brand asset (do not modify; never copy to public/)
├── AGENTS.md                             # Permanent Vantora workspace rules
│
├── apps/
│   ├── web/                              # Next.js >= 16.5.2 App Router (React >= 19.2.4, Tailwind >= 4.3.5)
│   │   ├── next.config.ts                # output: 'standalone', CSP/security headers, images config
│   │   ├── proxy.ts                      # Next.js 16 host routing (ops.* vs portal) — NOT deprecated middleware.ts!
│   │   ├── public/brand/                 # Alpha-transparent V-mark & cropped lockups (no raster tagline)
│   │   └── src/
│   │       ├── app/
│   │       │   ├── layout.tsx            # SSR vantora_theme cookie -> <html data-theme="..."> (zero inline script)
│   │       │   ├── globals.css           # Tailwind v4 @import + @theme inline + dark/light CSS tokens
│   │       │   ├── (auth)/               # login, register (?ref=, VNT+digits), forgot/reset, legacy-setup, verify-2fa
│   │       │   ├── (member)/             # Member Portal routes (Member-side KYC upload EXPLICITLY SKIPPED)
│   │       │   │   ├── dashboard/        # KPI overview, active popups, broadcasts, quick actions
│   │       │   │   ├── wallets/          # Fund Wallet, Working Wallet, Escrow, statements (account_seq)
│   │       │   │   ├── deposits/         # BIP-44 static BEP20 USDT (8-state) + Manual slip deposit
│   │       │   │   ├── topups/           # Investment / Zero topups ($100 step), cross-member activation
│   │       │   │   ├── transfers/        # Fund P2P (Txn Password) & Income P2P (Email OTP, 5-min cooldown)
│   │       │   │   ├── withdrawals/      # Bound payout address (48h cooldown), request, escrow status, history
│   │       │   │   ├── compounding/      # 5-day post-ROI compounding (hidden/blocked on same-month withdrawal)
│   │       │   │   ├── network/          # d3-hierarchy + SVG Binary tree (L/R), Sponsor unilevel, monthly 30:70
│   │       │   │   ├── earnings/         # roi_income, level_income, salary_income (Completed / LAPS)
│   │       │   │   ├── support/          # 1-to-1 escaped text chat (2000-char, read receipts) + tickets
│   │       │   │   └── settings/         # Profile, Login Password, Txn Password, Payout Address, TOTP 2FA, sessions
│   │       │   ├── (admin)/              # Served strictly on ops.<domain>
│   │       │   │   └── console/          # Routable Next.js segment
│   │       │   │       ├── layout.tsx    # Explicit server-side Host + admin-session guard (defense in depth!)
│   │       │   │       ├── overview/     # Platform KPIs, liabilities, active alerts, recon status
│   │       │   │       ├── members/      # Search (MFX/VNT/UUID), freeze, Activation Code issuer, Login-as-User
│   │       │   │       ├── network/      # d3-hierarchy Binary/Sponsor explorer, audited reparenting (Super Admin)
│   │       │   │       ├── topups/       # Configurable plans, level rules, salary slabs, activation fee, locks
│   │       │   │       ├── deposits/     # deposit_addresses watcher, 8-state intents, manual slips, legacy refs
│   │       │   │       ├── withdrawals/  # Maker-Checker Safe Multisig queue (TOTP bound to canonical raw digest)
│   │       │   │       ├── ledger/       # Append-only journals, adjustments, 32-shard watermarked GL snapshots
│   │       │   │       ├── commissions/  # ROI (7% day-11 UTC), Level (<=20), Salary (30:70), compounding logs
│   │       │   │       ├── kyc/          # view_profile per-doc review panel (PAN / Aadhar Front / Aadhar Back)
│   │       │   │       ├── comms/        # 1-to-1 Support Chat desk, broadcasts, popups (2MB 600x450)
│   │       │   │       ├── exports/      # Async sanitized XLSX / CSV & PDFKit export downloads
│   │       │   │       ├── settings/     # Maker-Checker system_settings, RBAC matrix, approval policies
│   │       │   │       └── audit/        # Append-only audit_logs + Merkle checkpoints
│   │       │   └── api/
│   │       │       ├── healthz/route.ts  # Container liveness probe
│   │       │       └── auth/refresh/route.ts # Single-flight refresh cookie relay (NEVER in RSC!)
│   │       ├── components/
│   │       │   ├── ui/                   # All 11 Vantora primitives + TanStack Table kit + d3-hierarchy SVG tree
│   │       │   └── features/             # Domain composites consuming src/components/ui/*
│   │       ├── hooks/                    # TanStack Query v5, nuqs URL state, BroadcastChannel refresh mutex, SSE
│   │       └── lib/                      # Typed API client, decimal/BigInt formatters, auth helpers
│   │
│   └── api/                              # Fastify >= 5.12.10 API + BullMQ Worker (TypeScript ESM)
│       └── src/
│           ├── server.ts                 # HTTP entrypoint (0.0.0.0:4000, requestTimeout, trustProxy, Argon2 semaphores)
│           ├── worker.ts                 # Worker entrypoint (0.0.0.0:4001/readyz, 3 queues, BSC watcher, relay)
│           ├── app.ts                    # Fastify factory (Host validator, sharp.block startup, CSRF, body limits)
│           ├── migrate.ts                # One-shot Drizzle SQL migrator (vantora_migrator role via ops profile)
│           ├── config/                   # Zod v4.2+ env loader (production COOKIE_SECURE=true assert)
│           ├── plugins/                  # db, redis-queue, redis-cache, auth-guards, csrf, helmet, rate-limit, pino
│           ├── common/                   # AppError, idempotency hash, UUIDv7 helper, decimal ROUND_DOWN, BigInt wei
│           ├── adapters/
│           │   ├── storage/              # S3/R2/B2 + MinIO envelope encryption (AES-256-GCM + key_version)
│           │   ├── payments/             # BIP-44 xpub derivation, dual JSON-RPC 2.0 BSC finalized watcher, Safe export
│           │   └── notifications/        # SMTP Email OTP & Telegram Bot dispatchers
│           ├── modules/                  # Domain-bounded modules (routes -> schemas -> service -> repository)
│           │   ├── auth/                 # Dual Argon2id semaphores, HMAC OTP, __Host-vnt_d, no plaintext grace cache
│           │   ├── users-rbac/           # Members, admin_users, recovery codes, Maker-Checker, 7-step impersonation
│           │   ├── network/              # Binary adjacency + optional sponsor_path + closure (<=20) + micro-batch rollup
│           │   ├── topups-plans/         # Configurable plans, level rules, salary slabs, topups, subscriptions
│           │   ├── ledger-wallets/       # ensure_member_wallet(), post_ledger_tx(), xid8 watermarked GL snapshots
│           │   ├── commissions/          # roi_income (credit=0 safe), level_income, salary_income (30:70), compounding
│           │   ├── deposits-withdrawals/ # BIP-44 8-state BEP20, onchain_transfer_events, Dual P2P, Safe Multisig
│           │   ├── kyc-compliance/       # Admin-only legacy PAN/Aadhar streaming review proxy (member upload skipped)
│           │   ├── support-comms/        # 1-to-1 escaped chat (2000-char), broadcasts, popups (sharp.block, 600x450)
│           │   └── audit-reporting/      # audit_logs, Merkle checkpoints, zero-eval XLSX/CSV + PDFKit, recon
│           └── jobs/                     # 3 BullMQ queues + outbox_events SKIP LOCKED relay + BSC scanner
│
├── packages/
│   ├── db/                               # PostgreSQL 16.16-bookworm + Drizzle ORM >= 0.45.2
│   │   ├── drizzle.config.ts
│   │   ├── init/                         # 00-roles.sh (executable psql env script — NOT unmounted .sql :'VAR'!)
│   │   ├── migrations/                   # Versioned SQL migrations (copied into api/migrator runner image!)
│   │   ├── seeds/                        # Idempotent roles, 32-shard sys accounts, Ajaraa default plans/slabs/rules
│   │   └── src/
│   │       ├── client.ts                 # Dual pg.Pool setup (api=15, worker=10) + timeouts
│   │       ├── schema/                   # Modular Drizzle table definitions
│   │       ├── migrate-legacy/           # Admin Excel ETL (5,331 users) + discrepancy report + reconcile.ts
│   │       └── index.ts
│   └── shared/                           # Isomorphic contracts shared across web, api, worker
│       └── src/
│           ├── schemas/                  # Zod v4.2+ .strict() DTOs + static sort-column allowlists
│           ├── enums/                    # Canonical 8-state deposit enum, KYC enum, wallet/income/RBAC enums
│           ├── decimal/                  # Exact fixed-point string math (ROUND_DOWN) + 18dp BigInt BEP20 helpers
│           └── constants/                # UUIDv7 validators, USDT BSC contract, error codes, idempotency builders
│
├── infra/
│   ├── caddy/
│   │   └── Caddyfile                     # www redirect + route{} portal & ops.* blocks (127.0.0.1 upstreams) + format filter
│   ├── redis/
│   │   ├── redis-queue.conf.example      # 127.0.0.1:6379, redis:redis 0400, noeviction, AOF everysec, maxmemory 384mb, +ping
│   │   └── redis-cache.conf.example      # 127.0.0.1:6380, redis:redis 0400, allkeys-lru, maxmemory 192mb, no EVAL/EVALSHA, +ping
│   ├── systemd/
│   │   ├── vantora-api.service           # User=vantora, /usr/bin/node dist/server.js, ProtectSystem=strict
│   │   ├── vantora-worker.service        # User=vantora, /usr/bin/node dist/worker.js, ProtectSystem=strict
│   │   └── vantora-web.service           # User=vantora, Next.js standalone 127.0.0.1:3000, NoNewPrivileges=true
│   └── scripts/
│       ├── install-linux-deps.sh         # Ubuntu 24.04 / Debian 12 native bootstrap (Node 24, pnpm, PG16, Redis, Caddy, age, rclone, ufw)
│       ├── deploy.sh                     # age backup -> git pull --ff-only -> pnpm build -> migrate -> systemctl restart -> caddy reload -> smoke
│       ├── backup-db.sh                  # Native hourly pg_dump -Fc -> pg_restore --list -> age -> sha256 -> B2 Object Lock + ping
│       ├── restore-drill.sh              # Native loopback temp DB vantora_restore_drill + EXIT dropdb + LEFT JOIN + balance parity
│       └── firewall-ufw.sh               # Pure UFW rules (22/tcp, 80/tcp, 443/tcp, 443/udp) — zero Docker
│
└── docs/
    ├── architecture.md                   # This document (v3.0)
    ├── design-system.md                  # Permanent Vantora Frontend Design System
    └── references/                       # Structural layout reference images
```

---

## 4. Frontend Architecture (`apps/web` — Next.js `>= 16.5.2`)

### 4.1 Compiler, Security & Runtime Standards

- **Next.js `>= 16.5.2`** App Router, **React `>= 19.2.4`**, **TypeScript `strict: true`** (`noUncheckedIndexedAccess`, `noImplicitOverride`), **Tailwind CSS `>= 4.3.5`** consuming semantic tokens from `apps/web/src/app/globals.css`.
- **`output: 'standalone'`** enabled in `next.config.ts` with `server-only` guards on server utilities; zero DB drivers, JWT signing keys, HMAC peppers, `xpub`, or encryption keys exist in `apps/web` or `/etc/vantora/web.env`.
- **Single-Origin Theme Persistence (CSP-Clean):** Root `layout.tsx` reads the `vantora_theme` cookie server-side and renders `<html lang="en" data-theme="dark">` (default) or `data-theme="light"` directly in SSR HTML. **Zero inline `<script>` theme bootstrap**, preserving strict nonce-based CSP with zero FOUC.
- **ESLint Token Guardrail:** Raw-color lint rules (`#hex`, `rgb()`, `hsl()` forbidden) apply strictly to **`*.{ts,tsx,js,jsx}`** inside `apps/web/src/**` so canonical token definitions inside `globals.css` remain clean.

### 4.2 Route Groups & Locked `ops.{$APP_DOMAIN}` Admin Isolation

| Route Group | Host / URL Surface | Auth Guard | Responsibility |
| :--- | :--- | :--- | :--- |
| `(auth)` | `portal`: `/login`, `/register`, `/forgot-password`, `/reset-password`, `/legacy-setup`, `/verify-2fa` | Public + Turnstile/CAPTCHA on sensitive flows | Member sign-in, `?ref=` sponsor cookie (`VNT` + digits assignment), **hardened `legacy-setup` keyed strictly on `member_code` (`MFX...`)**, TOTP challenge. |
| `(member)` | `portal`: `/dashboard`, `/wallets`, `/deposits`, `/topups`, `/transfers`, `/withdrawals`, `/compounding`, `/network`, `/earnings`, `/support`, `/settings` | Host-only `__Host-vnt_m_at` (`Path=/`, `SameSite=Lax`) OR non-renewable read-only `__Host-vnt_m_imp` verified by `apps/api` | Full Member Portal in Vantora Obsidian & Champagne Gold UI. **Member-side KYC upload is explicitly skipped.** Shows persistent read-only impersonation warning banner whenever `__Host-vnt_m_imp` is active. |
| `(admin)` | **Locked: `ops.{$APP_DOMAIN}`** → internally routed to `(admin)/console/*` | **3 layers:** Caddy IP/VPN allowlist + `proxy.ts` host check + **explicit `Host` & admin-session guard inside `(admin)/console/layout.tsx`** (`__Host-vnt_a_at`, `SameSite=Strict`, TOTP, RBAC) | Complete Admin Console (including `view_profile` per-doc `PAN`/`Aadhar Front`/`Aadhar Back` KYC review panel). **Member portal host rejects `/console*`, `/admin*`, and `/api/v1/admin/*` with `404` case-insensitively.** |
| `api/` | `/api/healthz`, `/api/auth/refresh` | Cookie-forwarded | Liveness check and single-flight refresh cookie relay. Zero SQL or business logic. |

- **`proxy.ts` (Next.js 16) Is Defense-in-Depth, Never Sole Auth:** Next.js 16 replaces deprecated `middleware.ts` with `proxy.ts`. Every privileged route additionally verifies the **`Host` header AND session validity** inside **`apps/web/src/app/(admin)/console/layout.tsx`** AND inside **`apps/api` Fastify hooks**. Caddy continues stripping `X-Middleware-Subrequest` (`request_header -X-Middleware-Subrequest` and `header_up -X-Middleware-Subrequest`) as layered mitigation against `CVE-2025-29927`-class bypasses.

> **Footnote — Non-Default Obscured-Path Fallback:** Vantora locks Admin hosting to **`ops.{$APP_DOMAIN}`**. Only if a future deployment contract strictly forbids a subdomain may an obscured path be enabled under fail-closed rules: forbid `NEXT_PUBLIC_ADMIN_BASE_PATH`, enforce `ADMIN_BASE_PATH` `^[a-z0-9-]{16,}$`, block `(?i)^/(admin|console)(/|$)` at Caddy inside `route { ... }`, allowlist IPs on BOTH prefix and `/api/v1/admin/*`, and redact the prefix in Caddy/Pino logs.

### 4.3 Client Refresh Coordination (Zero RSC Rotation Races)

- **Never rotate refresh tokens inside Next.js Server Components (RSC):** RSC cannot reliably commit `Set-Cookie` headers and parallel prefetches cause false reuse alerts.
- **Single-Flight Client Mutex + `BroadcastChannel`:** Browser API wrapper intercepts `401` responses behind an in-tab Promise lock coordinated across tabs via `BroadcastChannel('vnt-auth-refresh')`. Exactly one tab calls `POST /api/auth/refresh`; sibling tabs wait and retry. If the server detects an in-flight/recent rotation (`<= 15s`), it **never replays plaintext refresh tokens** — it issues a fresh access token or returns **`409 REFRESH_IN_PROGRESS`** so the sibling tab retries gracefully.
- **Impersonation Sessions Have Zero Refresh Path:** `__Host-vnt_m_imp` is a non-renewable `15-min` cookie; expiry cleanly returns the browser to session-ended state without minting new cookies.

### 4.4 State, Hybrid Pagination, Visualization & Design System Rules

- **TanStack Query v5 + `nuqs`:** `staleTime: 0` for wallet balances, deposits, withdrawal queues, and compounding eligibility; `30s–5m` for plan catalogs and monthly business snapshots. **`nuqs`** synchronizes filter/tab/sort/pagination params cleanly in URL state validated against static allowlists. **Zero optimistic balance mutations.**
- **TanStack Table v8 + Virtualization (Hybrid Pagination Cap `limit <= 250`):**
  - **Ledgers & High-Volume Statements:** Strict **keyset cursor pagination** (`cursor_id` UUIDv7 / `account_seq`, **`limit <= 250`**) — zero drifting deep `OFFSET` scans.
  - **Operational Admin Reports:** Bounded offset pagination strictly capped at **`limit <= 250`** with static sortable column allowlists (closing `CVE-2026-39356` identifier-SQLi vectors alongside Drizzle `>= 0.45.2`).
  - Horizontal-only hairline tables (`padding: 12px 16px 12px 0`, sentence-case `12px / 600` headers, right-aligned numeric columns, zero vertical borders, zero zebra striping).
- **Binary Tree Visualization:** **`d3-hierarchy` + custom SVG binary tree** consuming Vantora semantic CSS tokens (`LEFT`/`RIGHT` placement nodes, active/inactive indicators, lazy subtree expansion — no third-party canvas widget lock-in or hardcoded hex colors).
- **Forms & Exact Decimals:** React Hook Form + Zod `v4.2+` schemas from `@vantora/shared`. Monetary strings travel exclusively as exact decimal strings (`"1250.500000"`); raw on-chain BEP20 USDT amounts use `18`-decimal `BigInt` strings — never `parseFloat()`.
- **Vantora Design System (`apps/web/src/components/ui/`):** Exports all 11 reference primitives from `docs/design-system.md`, backed exclusively by semantic tokens in `globals.css`. Mandatory `tabular-nums` on every financial figure, `Inter` + `JetBrains Mono` via `next/font/google`, and `150ms cubic-bezier(0.2, 0, 0, 1)` motion respecting `prefers-reduced-motion`.

---

## 5. Backend Modular Domain Architecture (`apps/api` — Fastify `>= 5.12.10`)

### 5.1 Layered Module Boundaries & Fastify Hardening

```text
routes.ts  -->  schemas.ts  -->  service.ts  -->  repository.ts  -->  packages/db (PostgreSQL 16.16)
                                     |
                                     +-->  outbox_events (same ACID tx)  -->  SKIP LOCKED relay  -->  BullMQ (3 queues)
```

- **Fastify `>= 5.12.10` Server Safeguards:** Explicitly configure `requestTimeout` (e.g., `30_000` ms HTTP, overridden only for streaming uploads), `connectionTimeout`, `keepAliveTimeout`, **`trustProxy` locked strictly to loopback (`127.0.0.1,::1`)** (never `true`!), `Host` allowlist hook rejecting unexpected `Host` headers (`portal` vs `ops.{$APP_DOMAIN}`), and `sharp.block(...)` disabling GIF/TIFF/VIPS loaders at startup.
- **`routes.ts`**: OpenAPI metadata, auth/RBAC/CSRF/impersonation-readonly `preHandler` hooks, route-scoped `bodyLimit` (`1MB` default, `15MB` strictly on manual-slip/support uploads, `2MB` on admin popups).
- **`schemas.ts`**: Zod `v4.2+` `.strict()` validation re-exporting `@vantora/shared` + static sort-column allowlists (`z.enum(...)`). Unknown keys return `400`.
- **`service.ts`**: Business invariants, global lock ordering (§5.2.5), `ensure_member_wallet(...)` + `post_ledger_tx(...)` invocation, `request_hash` generation, audit & outbox writes. No Fastify `req`/`reply` objects.
- **`repository.ts`**: Parameterized Drizzle `>= 0.45.2` queries, advisory/subscription locks following the global lock hierarchy (**zero caller-side `ledger_accounts FOR UPDATE`**!). Never calls external HTTP inside DB transactions.

### 5.2 Core Domain Modules (10 Bounded Modules)

#### 1. `auth` — Hardened Identity, Dual Argon2id Semaphores, Device Binding & MFA
- **Startup Guard:** Boot fails immediately if **`NODE_ENV === 'production' && COOKIE_SECURE !== true`** or if `OTP_HMAC_PEPPER`, `MEMBER_JWT_SECRET`, or `ADMIN_JWT_SECRET` are missing/weak.
- **Separate `@node-rs/argon2 >= 2.2.2` Semaphores:** `memoryCost: 65536` KiB, `timeCost: 3`, `parallelism: 1` for both `password_hash` and `transaction_password_hash`, isolated behind **two independent in-process semaphores** (Login semaphore max **`2`**, Transaction Password semaphore max **`1`**; burst overflow returns `503` + `Retry-After`) so a login-flood cannot starve authenticated members' P2P transfers or OOM an 8 GB host.
- **Account Lockout on Transaction Password:** Tracks `transaction_password_failed_attempts` and `transaction_password_locked_until` on `users` (progressive lockout + security alert on repeated failures; cleared atomically on valid match).
- **Host-Only Cookies & Isolated Audiences:** Distinct signing secrets (`MEMBER_JWT_SECRET` vs `ADMIN_JWT_SECRET`, supporting `kid` rotation) and distinct JWT `aud`/`iss`:
  - Prod (`COOKIE_SECURE=true`): Member **`__Host-vnt_m_at` / `__Host-vnt_m_rt`** (`Path=/`, `SameSite=Lax`, `HttpOnly`, `Secure`, no `Domain`); Device **`__Host-vnt_d`** (random opaque token for member risk scoring across mobile/CG-NAT); Impersonation **`__Host-vnt_m_imp`** (non-renewable, NO refresh token!); Admin **`__Host-vnt_a_at` / `__Host-vnt_a_rt`** (`Path=/`, `SameSite=Strict`, `HttpOnly`, `Secure`, no `Domain` on `ops.*`).
  - Local HTTP dev (`COOKIE_SECURE=false`): drops `__Host-` prefix and `Secure` flag cleanly.
- **Zero-Plaintext Refresh Grace Window (`15s`):** Access JWT TTL `10–15 min`; opaque SHA-256 hashed refresh token (`7d` member / `12h` admin). **Plaintext refresh tokens are NEVER cached or re-returned.** If a just-rotated token arrives within `15s`:
  - **Members (mobile/CG-NAT friendly):** Verify `__Host-vnt_d` device cookie + UA/risk score (no hard IP kill on roaming mobile carriers!). Issue a **fresh short-lived access token** (or return **`409 REFRESH_IN_PROGRESS`** for concurrent in-flight rotation). Outside `15s` or mismatched device/high-risk anomaly → revoke entire `token_family_id` + P1 alert.
  - **Admins (VPN-allowlisted):** Require **strict exact IP match** + UA hash within `15s` grace; any IP mismatch or replay outside `15s` revokes the entire `token_family_id` + P1 alert immediately.
- **Direct PostgreSQL Admin Revocation (Zero Eviction Risk):** `requireAdminAuth` queries **PostgreSQL directly** (indexed PK lookup on `admin_users.revoked_before`, `admin_users.status`, and `sessions.revoked_at`) on every admin request — **never `allkeys-lru` `redis-cache`!** Zero 15-min JWT survival window, zero cache-eviction bypass, and fails closed (`503`) if PG is unreachable.
- **Peppered OTP Challenges (`otp_challenges`):** `6`-digit OTP hashed with **HMAC-SHA256 (`OTP_HMAC_PEPPER`)**, bound strictly to `(user_id, purpose, payload_hash)`, **revoke-on-resend**, and atomic **`UPDATE ... SET attempts = attempts + 1 WHERE id = $1 AND attempts < 5 AND used_at IS NULL AND revoked_at IS NULL AND expires_at > now()` pre-increment** before checking constant-time HMAC match (eliminates parallel brute-force race!).
- **TOTP Replay Protection & Recovery Codes:** Mandatory for all admins; AES-256-GCM encrypted secret (`key_version` envelope) + separate **`admin_recovery_codes`** table (single-use hashed codes). Atomic `WHERE COALESCE(last_used_totp_step, -1) < $step` prevents 30s replay.
- **Fail-Closed CSRF:** Cookie-authenticated mutating routes reject requests with `403` when both `Origin` and `Sec-Fetch-Site` are absent, or when `Origin` does not match the exact portal or `ops.{$APP_DOMAIN}` origin.

#### 2. `users-rbac` — Members, Dual Control & 7-Step Impersonation Handoff
- **Members (`users`):** New signups get **`VNT` + digits** (`vnt_member_seq`); migrated Ajaraa users preserve **`MFX...` verbatim** in both `member_code` and `legacy_user_code`. Tracks `email` (`CITEXT`, **NO global `UNIQUE(email)`** for legacy duplicates — non-unique lookup index + `UNIQUE(email) WHERE is_email_verified = true`!), `is_email_verified`, `contact_issue_flag`, `revoked_before`, `must_reset_password`, `password_hash` (`CHECK (must_reset_password = false OR password_hash IS NULL)`), `transaction_password_hash`, `transaction_password_failed_attempts`, `transaction_password_locked_until`, `withdrawal_cooldown_until`, `status`.
- **Admin RBAC (`admin_users`, `roles`, `roles_permissions`, `admin_recovery_codes`):** Separate operator table with seeded roles (`super_admin`, `finance_ops`, `compliance_kyc`, `support_readonly`).
- **Generic Dual-Control Maker-Checker (`approval_requests`):** Enforced (`maker_admin_id <> checker_admin_id`) for withdrawals above threshold, manual deposit slips above threshold, manual ledger credits/clawbacks, **ALL commission/plan/rule/setting edits** (`system_settings`, `plans`, `level_income_rules`, `salary_slabs`), admin/RBAC edits, and legacy `admin_receiver_addresses` changes.
- **7-Step Cross-Subdomain `Login as User` Handoff (`admin_impersonation_sessions`):**
  1. Admin (`members:impersonate`) on `ops.*` passes step-up TOTP + mandatory ticket/reason.
  2. Server inserts `admin_impersonation_sessions` (`expires_at <= started_at + 15 min`), generating random 256-bit one-time `code`, storing **ONLY `handoff_hash`** (HMAC-SHA256), `handoff_expires_at = now() + 30s`, `handoff_used_at = NULL`, logged in `audit_logs`.
  3. Admin browser redirects to `https://{$APP_DOMAIN}/impersonate#code=<raw>` — **URL `#fragment` only** (never query string, so Caddy access logs and `Referer` never record it!).
  4. Portal client JS strips the fragment immediately via `history.replaceState(...)` and sends `POST /api/v1/auth/impersonation/exchange` with `{ code }`.
  5. API atomically consumes `handoff_hash` (`WHERE handoff_used_at IS NULL AND handoff_expires_at > now() SET handoff_used_at = now()` — single-use, `30s` TTL!).
  6. API mints non-renewable **`__Host-vnt_m_imp`** cookie (**NO refresh token**, `15-min` max TTL, `SameSite=Lax`, `HttpOnly`, `Secure`) bound to `impersonation_session_id`.
  7. **Per-Request Admin Revocation + Default-Deny Read-Only:** On EVERY request carrying `__Host-vnt_m_imp`, `apps/api` checks PostgreSQL directly to confirm the **originating admin is still `active`, not past `revoked_before`, and `ended_at IS NULL`**. Middleware enforces **default-deny read-only**: **ONLY `GET`, `HEAD`, `OPTIONS`, and `POST /api/v1/auth/impersonation/end` are permitted** — every other mutation returns `403 IMPERSONATION_READ_ONLY`.

#### 3. `network` — Binary Adjacency, Bounded Sponsor Closure & Micro-Batch Volume Rollup
1. **Pure Binary Adjacency (`network_nodes` — `placement_path` `ltree` DROPPED!):**
   - `placement_path` `ltree` GiST is **DROPPED completely** because skewed binary legs exceed PG16's **8,191-byte GiST tuple limit** at ~depth `505` internal / ~`1,021` leaf!
   - Binary placement uses **pure adjacency `(placement_id, position_leg)`** backed by covering index `idx_network_placement_covering (placement_id, position_leg) INCLUDE (user_id, is_active)` and partial `UNIQUE (placement_id, position_leg) WHERE position_leg IN ('left', 'right')`, plus self-loop `CHECK`s. Extreme-leg spillover walks run inside a bounded `23505` retry-rewalk loop (max `8` attempts, escalating to `pg_advisory_xact_lock(hashtextextended('placement:' || root_sponsor_id::text, 0))`).
   - **Optional `sponsor_path` (`ltree`):** Uses **valid PostgreSQL 16 GiST syntax**: `USING GIST (sponsor_path gist_ltree_ops (siglen = 64))` + **`CHECK (nlevel(sponsor_path) <= 400)`** (base36 `n<seq>` labels; NO B-tree index on `ltree`).
2. **Bounded-Depth Sponsor Closure (`sponsor_closure`):**
   - Capped strictly at **`CHECK (depth BETWEEN 0 AND 20)`** (configurable `system_settings.max_level_income_depth <= 20`). Powers `level_income` slicing in `O(1)` index lookup.
3. **Single-Writer Micro-Batch Monthly Leg Rollup (`leg_volume_events` → `member_leg_volume_monthly`):**
   - Topups append idempotent events into `leg_volume_events` (`UNIQUE(topup_id, event_type)` — distinguishing `'volume'` vs `'first_activation'` so active counts never double-count repeat topups!).
   - A **single-writer (`concurrency: 1`)** `ledger-batch` job drains **`200–500` unprocessed events per transaction**: runs **`WITH RECURSIVE`** up `placement_id` capturing each step's `position_leg`, aggregates **`GROUP BY ancestor_id, period_month`** in memory/CTE, and upserts `member_leg_volume_monthly` **once per ancestor per 500-event batch** (so the founder root row locks **once per 500 topups**, not once per topup!), then marks `processed_at = now()` atomically in the same transaction.
   - **Salary Qualification Gate:** The monthly `salary_income` job **refuses to run** (retrying/alerting P1) if ANY row exists in `leg_volume_events WHERE period_month = $month AND processed_at IS NULL`.
- **Admin Reparenting Guard:** Forbidden post-activation except emergency Super Admin override under `pg_advisory_xact_lock(hashtextextended('genealogy:reparent', 0))`, cycle-checked recursively via `placement_id` (and `NOT (new_sponsor_path <@ moving_sponsor_path)` for sponsor moves), atomically updating `sponsor_closure`, queueing full rollup rebuild, and logging critical `audit_logs`.

#### 4. `topups-plans` — Admin-Configurable Plans, Rules, Topups & Subscriptions
- **Fully Admin-Configurable Rule Tables (ALL Maker-Checker Audited):**
  - `plans`: code, version, currency, `min_amount` (`100.000000`), `step_amount` (`100.000000`), `tenure_days`, **`monthly_roi_pct` / `yield_rate_bps NUMERIC(12,6)`** (seeded default: **`7%` monthly ROI**, closing day **`11`**, **`00:00 UTC`**), `capping_multiplier` (configurable earning cap), `activation_fee_amount` (configurable first-topup activation fee), `rules_json`, `status`.
  - `level_income_rules`: `(plan_id, level_depth 1..20, rate_pct NUMERIC(8,4), min_direct_required, is_active)` — editable depth `<= 20` via Maker-Checker.
  - `salary_slabs`: `(slab_code, target_business, power_cap_pct=70, weaker_min_pct=30, monthly_reward_pct=2, monthly_reward_amount, is_active)` — pre-seeded with **`2%` monthly Salary slabs at `30:70` / `70:30` starting at `$2,000 → $40` & `$5,000 → $100`**.
  - `system_settings`: `roi_closing_day=11`, `roi_closing_tz='UTC'`, `compounding_window_days=5`, `max_level_income_depth=20`, `default_withdrawal_fee_pct=0`, `p2p_income_cooldown_seconds=300`, `maker_checker_thresholds`, feature flags.
- **`topups` (`Investment` vs `Zero`):**
  - `CHECK ((topup_type = 'zero' AND amount >= 0) OR (topup_type = 'investment' AND amount >= 100 AND MOD(amount, 100) = 0))` — allows `Zero` plans with `amount >= 0` (e.g., `$0` free slot OR fee-bearing promo slot) while locking `Investment` plans to `min $100, step $100`.
  - Cross-member activation (`paid_by_user_id` may differ from `beneficiary_user_id`) debits payer's `member_fund` (plus optional first-topup `activation_fee_amount` → `sys_fee_revenue_shard`) and emits `leg_volume_events` (`first_activation` deduped on beneficiary's first active topup).
  - Pending-topup lock: partial `UNIQUE (beneficiary_user_id) WHERE status = 'pending'`.
- **`subscriptions`:** Immutable `plan_snapshot JSONB`, `principal_amount`, `total_earned`, `max_earning_cap`, `accrual_remainder NUMERIC(28,18) NOT NULL DEFAULT 0`, `next_accrual_on`, `status`, guarded by `CHECK (total_earned >= 0 AND (max_earning_cap IS NULL OR total_earned <= max_earning_cap))`.

#### 5. `ledger-wallets` — Strict Global Lock Hierarchy & Sharded Double-Entry Ledger
- **ONE Global Lock Hierarchy (Zero `42501`, Zero AB-BA Deadlocks!):**
  Every mutating financial path acquires locks strictly in this ascending order:
  1. **`pg_advisory_xact_lock(hashtextextended('member_working:' || user_id::text, 0))`** — when touching 2 users (e.g., P2P transfers), **sort both `user_id` UUIDs strictly ascending** before acquiring locks!
  2. **`subscriptions`** — `SELECT ... FROM subscriptions WHERE id = $1 FOR UPDATE` (**ascending `id`** when locking multiple).
  3. **`post_ledger_tx(...)`** — internally locks **`ledger_accounts`** where `allow_overdraft = false` in **ascending `account_id` order**.
  - **Hard Rule:** Application code (`vantora_app`) **NEVER** calls `SELECT ... FROM ledger_accounts ... FOR UPDATE` directly (lacks `UPDATE` privilege → PostgreSQL `42501`!) and **NEVER** runs direct `INSERT` into `ledger_accounts` — it calls **`SECURITY DEFINER ensure_member_wallet(p_account_id, p_user_id, p_account_type, p_currency)`** strictly allowlisting `member_fund`, `member_working`, `member_locked_escrow`!
- **Dual-Wallet + Escrow Member Taxonomy (`account_class = 'liability'`, `normal_balance = 'credit'`, `allow_overdraft = false`):** `member_fund`, `member_working`, `member_locked_escrow`.
- **32-Way Sharded System Accounts (`shard_key 0..31`, `owner_type = 'system' => allow_overdraft = true`):** `sys_gateway_clearing`, `sys_yield_reserve`, `sys_commission_pool`, `sys_fee_revenue`, `sys_rounding_dust`, `sys_migration_opening`. Deterministic shard `abs(hashtextextended(idempotency_key, 0)) % 32`.
- **Unambiguous Withdrawal Escrow Path:**
  1. **Request:** `DR member_working (gross)` → `CR member_locked_escrow (gross)` (`wdr_hold:{request_id}`).
  2. **Settle (after Maker-Checker + finalized on-chain `Transfer` log verification):** `DR member_locked_escrow (gross)` → `CR sys_gateway_clearing_shard (net)` + `CR sys_fee_revenue_shard (fee)` *(exact `net + fee = gross`; default fee `0%` → fee leg omitted when `fee = 0`, 2-leg entry!)*.
  3. **Reject / Cancel:** `DR member_locked_escrow (gross)` → `CR member_working (gross)` (`wdr_release:{request_id}`).
- **`tx_xid` Watermarked GL Snapshots (Replaces `posted_at - 5 min`!):** Sharded `sys_*` rows skip `FOR UPDATE` and synchronous `cached_balance` updates (`account_seq = NULL`). Asynchronous snapshots query strictly **`tx_xid < pg_snapshot_xmin(pg_current_snapshot())`** backed by **`idx_ledger_tx_ccy_xid (currency, tx_xid)`** — mathematically guaranteeing zero skipped in-flight transactions regardless of long-running commits or clock skew!

#### 6. `commissions` — Configurable `7%` Day-11 ROI, `<=20` Level, `2%` `30:70` Salary & `5-Day` Compounding
- **3 Income Streams (`income_records` + linked `ledger_transactions`):**
  1. **`roi_income`** — Pre-seeded **`7%` monthly ROI on closing day `11`, `00:00 UTC`** (configurable via `plans` / `system_settings`). **Replay-first check:** checks existing `ledger_transactions.idempotency_key = 'roi:{sub_id}:{YYYY-MM-DD}'` (or `income_records`) **BEFORE** recomputing yield! Computes `exact_yield = principal_amount * (yield_rate_bps / 10000) + accrual_remainder`. Computes `credit = ROUND_DOWN(min(exact_yield, remaining_cap), 6)`.
     - **Sub-Micro-Unit `credit = 0` Safe Path:** If `credit == 0` (e.g., fractional dust below `0.000001`), **do NOT call `post_ledger_tx(...)`** (`ledger_entries` enforces `amount > 0`) — simply update `subscriptions.accrual_remainder` and advance `next_accrual_on` atomically!
     - If `credit > 0`, post inside 1-tx-per-subscription calling `post_ledger_tx(...)`, gating `income_records` & `subscriptions` updates strictly on `applied = true`.
  2. **`level_income`** — Walks bounded `sponsor_closure` (`depth 1..max_level_income_depth`, ceiling `<= 20`) reading dynamic percentages from **`level_income_rules`**.
  3. **`salary_income`** — Verifies **zero unprocessed `leg_volume_events`** for `period_month` (UTC), then reads `member_leg_volume_monthly` in `O(1)` against **`salary_slabs`** (pre-seeded **`2%` monthly**, **`30:70` / `70:30`**, starting **`$2,000 → $40`** & **`$5,000 → $100`**). Records `'completed' | 'laps'` explicitly.
- **`roi_compounding_requests` (Strict `5-Day` UTC Window & Lock Hierarchy):**
  - Available **only within `5 days`** of `roi_income.credited_at` and **hidden/blocked if any non-rejected/non-cancelled withdrawal exists for the same UTC `period_month`**.
  - Both withdrawal submission and compounding submission acquire Lock Level (1) **`pg_advisory_xact_lock(hashtextextended('member_working:' || user_id::text, 0))`**, re-check the `5-day` UTC window and opposing table inside that transaction, and only then proceed to `post_ledger_tx(...)`. Zero `ledger_accounts FOR UPDATE`, zero race!

#### 7. `deposits-withdrawals` — BIP-44 Unique BEP20 USDT, Safe Multisig Payouts & Dual P2P
- **BIP-44 `xpub`-Derived Static Deposit Addresses (`deposit_addresses` — Zero VPS Private Keys!):**
  - Each member receives a **unique static BSC EOA deposit address** derived deterministically from an offline-generated BIP-44 **`xpub`** (`m/44'/60'/0'/0/{derivation_index}`, zero private keys anywhere on VPS/cloud!). Completely eliminates same-amount collisions and tx-hash front-running theft.
  - `admin_receiver_addresses` is retained **solely for legacy reference / manual-slip instructions** with offline cryptographic attestation and **P0 alert on any rotation**.
- **Exact BSC BEP20 USDT Contract, `18`-Decimal Math & Finalized Quorum:**
  - **Contract:** `0x55d398326f99059fF775485246999027B3197955` | **`chain_id = 56`** | **`18` decimals** (`raw wei` stored as **`NUMERIC(78,0)`**: `expected_amount_raw`, `received_amount_raw`, `net_amount_raw`; **strict `BigInt` math**, never JS `number`!).
  - **Canonical Address Hygiene:** Validate EIP-55 checksum at input boundary; store canonical lowercase `0x...`; **reject burn & unsafe targets** (`0x000...000`, `0x000...dEaD`, USDT contract itself, and any platform `deposit_addresses` entry).
  - **On-Chain Transfer Verification (`onchain_transfer_events`):** Direct **JSON-RPC 2.0 quorum across `>= 2` independent providers** (**NodeReal MegaNode + QuickNode/Alchemy** — **zero BscScan REST API dependency!**). Uses **`eth_getBlockByNumber('finalized', false)`** (2026 post-Fermi/Osaka BSC block time is **`0.45s`** — never hardcode "15 blocks"!). Verifies: `receipt.status === 0x1`, `log.address === USDT_CONTRACT`, `log.topics.length === 3`, `Transfer` topic0 (`0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef`), exact `to` topic match, and exact `BigInt` value. Persists every observed log into **`onchain_transfer_events`** (`UNIQUE(chain_id, tx_hash, log_index)`) shared across auto-deposits, manual slips, and payout verification, tracked by **`bsc_scanner_cursors`**.
- **Canonical 8-State USDT Deposit Enum (`usdt_deposit_intents`):**
  - Exact Ajaraa-aligned 8 states: **`created | opened | tx_submitted | confirmed | credited | failed | expired | rejected`** (plus nullable `mismatch_detail` & `confirming_since` columns — zero enum drift!).
  - Constraints: `CHECK (expires_at > created_at)` (default `10 min` app TTL) and `CHECK (expected_amount >= 10 AND MOD(expected_amount, 10) = 0)`. Credits `DR sys_gateway_clearing_shard -> CR member_fund`.
- **Manual Slip Deposits (`manual_fund_requests`):** Min `$100`, step `$10`, receipt slip (`<= 15MB`) envelope-encrypted in S3/R2, checked against `onchain_transfer_events` when crypto tx hash supplied, Maker-Checker above threshold.
- **Dual P2P Transfers (Ascending User-ID Advisory Locks):**
  - **`fund_transfers`:** `member_fund -> recipient member_fund`. Requires **Transaction Password** (separate Argon2id semaphore + lockout), ascending advisory locks if velocity/balance checks span both users, `sender_id <> recipient_id`, `gross_amount = net_amount + fee_amount`.
  - **`income_transfers`:** `member_working -> recipient member_fund` (or `member_working`). Requires **`otp_challenges`** (HMAC-SHA256 peppered, `(user_id, 'income_transfer', payload_hash)`-bound, atomic `attempts < 5` pre-increment) + **`5-min` same-recipient cooldown** enforced under sender's `member_working` advisory lock. `CHECK (sender_id <> recipient_id AND net_amount > 0 AND gross_amount = net_amount + fee_amount)`.
- **Phase 1 Withdrawal Custody — 100% Safe Multisig (Zero VPS Private Keys!):**
  - Member payouts bind strictly to OTP-verified **`member_payout_addresses`** (`48h` cooldown on add/change, burn/contract address rejection). **`admin_create_withdrawal` is locked strictly to the member's OTP-verified bound address** (no arbitrary admin-typed destination!).
  - Approved batches (`default_withdrawal_fee_pct = 0%`, configurable via Maker-Checker) export as **Safe Multisig `MultiSend` batch JSON** (`multisig.bnbchain.org`, **`2-of-3` / `3-of-5` hardware wallets**). **Zero withdrawal private keys exist on the VPS.** *(Phase 2 note: if 24/7 instant small payouts are ever required later, introduce a dedicated isolated KMS/signer host with `wallet_nonces` table + `concurrency: 1` and strict daily hot-cap.)*
  - Checker step-up TOTP binds to canonical plaintext: **`SHA-256(withdrawal_id || '|' || net_amount_raw || '|' || lowercase_dest || '|chain_id=56')`**.
  - Settlement uniqueness: **`UNIQUE(chain_id, payout_tx_hash, payout_log_index) WHERE payout_tx_hash IS NOT NULL`**. Escrow settles **ONLY after the finalized on-chain `Transfer` log is confirmed in `onchain_transfer_events`** matching `lowercase_dest` and `net_amount_raw`!
  - DB trigger freezes `net_amount`, `fee_amount`, `gross_amount`, `currency`, `user_id`, `destination_enc`, `destination_masked`, and `approval_request_id` post-insert.

#### 8. `kyc-compliance` — Admin-Only Legacy Review Proxy (Member Upload Skipped)
- **Locked Decision:** Member-side KYC upload is **explicitly skipped** — no Member Portal upload page or `/api/v1/kyc/upload` endpoint is exposed.
- **Admin `view_profile` Review Panel (Ajaraa Parity):** Retains read/review of migrated/legacy `PAN`, `Aadhar Front`, and `Aadhar Back` documents (`kyc_submissions.doc_type IN ('pan','aadhar_front','aadhar_back')`, `status IN ('pending','approved','rejected','resubmit_required')`) stored envelope-encrypted (`AES-256-GCM` + `key_version`) in S3/R2/B2 and streamed solely via authenticated `/api/v1/admin/kyc/*` proxy (`Content-Disposition: attachment`, `X-Content-Type-Options: nosniff`, `Cache-Control: private, no-store`, logged in `audit_logs`).

#### 9. `support-comms` — 1-to-1 Escaped Chat, Broadcasts & Hardened Popups
- **`support_messages`:** 1-to-1 plain-text escaped messaging (`char_length(body) BETWEEN 1 AND 2000`, zero raw HTML), `read_at`, optional ref, separate internal operator notes.
- **`admin_broadcasts`:** Targeted banners (`all`, `by_status`, `active_investors`, `by_rank`).
- **`dashboard_popups`:** `<= 2 MB`, re-encoded via **`sharp >= 0.35.0`** (`sharp.block` blocking GIF/TIFF/VIPS at startup!) to `600×450` safe WebP/PNG (EXIF stripped).
- **SSE Live Updates:** `/api/v1/events/*` with Caddy `flush_interval -1` and compression disabled.

#### 10. `audit-reporting` — Lock-Free Merkle Sealing, Zero-Eval Exports & Reconciliation
- **Append-Only `audit_logs` + `audit_checkpoints`:** No inline `prev_hash` write lock; `BEFORE UPDATE/DELETE/TRUNCATE` triggers; `background-io` seals Merkle roots every `5 min` + daily UTC close to external WORM sink.
- **Hardened Async Exports (`export_jobs` — Zero `exceljs <= 4.4.0`!):**
  - **Spreadsheets:** Uses a hardened zero-eval XLSX writer (**`write-excel-file`** / streaming sanitized CSV + hardened XLSX builder — **NO table-totals or file-path APIs**). Every string cell neutralizes formula injection by prefixing `'`: leading **`=` `+` `-` `@` `\t` `\r` `\n`**, **leading whitespace** before trigger chars, AND **full-width Unicode `＝` `＋` `－` `＠`**. Exact **`6dp` amounts formatted as safe strings** (no floating-point Excel rounding corruption!).
  - **PDFs:** Pure programmatic **`PDFKit`** (zero Playwright/Chromium inside worker container!).
  - Stored envelope-encrypted in S3/R2, `24h` TTL, RBAC-verified streaming download.
- **Automated Reconciliation (`reconciliation_runs`):** Hourly + daily checks asserting zero unbalanced/orphan `ledger_transactions`, `100%` `member_*` `cached_balance` parity, **`tx_xid < pg_snapshot_xmin(pg_current_snapshot())`** watermarked `sys_*` totals vs `onchain_transfer_events` BSC totals, zero stuck `member_locked_escrow` holds, and zero unprocessed `leg_volume_events` past SLA. Drift `!= 0` raises **P0 Critical** and halts payout export approval.

---

## 6. Core Database Schema Blueprint

### 6.1 Entity-Relationship Overview

```mermaid
erDiagram
  USERS ||--o{ SESSIONS : "authenticates"
  ADMIN_USERS ||--o{ SESSIONS : "authenticates"
  ADMIN_USERS ||--o{ ADMIN_RECOVERY_CODES : "backup_mfa"
  ROLES ||--o{ ADMIN_USERS : "assigned"
  ROLES ||--o{ ROLES_PERMISSIONS : "grants"
  ADMIN_USERS ||--o{ APPROVAL_REQUESTS : "maker_or_checker"
  ADMIN_USERS ||--o{ ADMIN_IMPERSONATION_SESSIONS : "impersonates"
  USERS ||--o{ ADMIN_IMPERSONATION_SESSIONS : "target"
  USERS ||--o{ OTP_CHALLENGES : "peppered_otp"
  USERS ||--o{ MEMBER_PAYOUT_ADDRESSES : "binds_48h"

  USERS ||--|| NETWORK_NODES : "binary_adjacency"
  USERS ||--o{ SPONSOR_CLOSURE : "bounded_ancestor"
  USERS ||--o{ SPONSOR_CLOSURE : "bounded_descendant"
  USERS ||--o{ MEMBER_LEG_VOLUME_MONTHLY : "monthly_30_70"
  TOPUPS ||--o{ LEG_VOLUME_EVENTS : "emits"

  PLANS ||--o{ TOPUPS : "defines"
  PLANS ||--o{ LEVEL_INCOME_RULES : "configures"
  USERS ||--o{ TOPUPS : "beneficiary"
  TOPUPS ||--o| SUBSCRIPTIONS : "activates"
  USERS ||--o{ SUBSCRIPTIONS : "holds"

  USERS ||--o{ LEDGER_ACCOUNTS : "owns"
  LEDGER_ACCOUNTS ||--o{ LEDGER_ENTRIES : "records"
  LEDGER_TRANSACTIONS ||--o{ LEDGER_ENTRIES : "balances"
  COMMISSION_RUNS ||--o{ LEDGER_TRANSACTIONS : "generates"
  USERS ||--o{ INCOME_RECORDS : "earns"
  INCOME_RECORDS ||--o| ROI_COMPOUNDING_REQUESTS : "5d_compound"

  USERS ||--|| DEPOSIT_ADDRESSES : "bip44_static_eoa"
  DEPOSIT_ADDRESSES ||--o{ USDT_DEPOSIT_INTENTS : "receives"
  ONCHAIN_TRANSFER_EVENTS ||--o| USDT_DEPOSIT_INTENTS : "verifies_finalized"
  ONCHAIN_TRANSFER_EVENTS ||--o| WITHDRAWAL_REQUESTS : "settles_payout"
  USERS ||--o{ MANUAL_FUND_REQUESTS : "submits"
  USERS ||--o{ FUND_TRANSFERS : "p2p_fund"
  USERS ||--o{ INCOME_TRANSFERS : "p2p_income"
  USERS ||--o{ WITHDRAWAL_REQUESTS : "requests"

  USERS ||--o{ KYC_SUBMISSIONS : "admin_legacy_review"
  USERS ||--o{ SUPPORT_MESSAGES : "chats"
  USERS ||--o{ PASSWORD_SETUP_TOKENS : "legacy_reset"
  USERS ||--o{ ACTIVATION_CODES : "fallback_code"
  AUDIT_CHECKPOINTS ||--o{ AUDIT_LOGS : "seals_range"
```

### 6.2 Core Table Specifications & Hardened Constraints

> **Strict Primary Key & Precision Conventions:**  
> - **App-generated UUIDv7 ONLY** on all paginated, ledger, audit, and transactional tables — **`DEFAULT gen_random_uuid()` is FORBIDDEN** (DDL omits default so un-ordered inserts fail loudly!).  
> - All timestamps `TIMESTAMPTZ` in **UTC**.  
> - Ledger amounts: **`NUMERIC(20,6)`**; yield rates: **`NUMERIC(12,6)`** bps; accrual remainders: **`NUMERIC(28,18)`**; raw BEP20 USDT wei (`18` decimals): **`NUMERIC(78,0)`**.

| Table | Purpose | Critical Columns & Types | Hardened Constraints & Indexes |
| :--- | :--- | :--- | :--- |
| **`users`** | Member identity & legacy code | `id` (UUIDv7), `member_code` (`VNT...` or legacy `MFX...`), `legacy_user_code`, `email` (`CITEXT`), `is_email_verified`, `contact_issue_flag`, `phone`, `password_hash` (nullable), `transaction_password_hash` (nullable), `transaction_password_failed_attempts`, `transaction_password_locked_until`, `must_reset_password`, `revoked_before`, `totp_secret_enc`, `key_version`, `last_used_totp_step`, `status`, `kyc_tier`, `withdrawal_cooldown_until` | `UNIQUE(member_code)`, partial `UNIQUE(legacy_user_code) WHERE legacy_user_code IS NOT NULL`, **NO global `UNIQUE(email)`** (non-unique `idx_users_email`; partial `UNIQUE(email) WHERE is_email_verified = true`!), `CHECK (email IS NULL OR (btrim(email) <> '' AND position(' ' IN email::text) = 0))`, **`CHECK (must_reset_password = false OR password_hash IS NULL)`**, `CHECK (status IN ('pending_setup','active','frozen_withdrawals','suspended','closed'))`. |
| **`admin_users`** | Isolated operator identities | `id`, `role_id`, `email` (`CITEXT`), `password_hash`, `totp_secret_enc`, `key_version`, `last_used_totp_step`, `revoked_before`, `status` | `UNIQUE(email)`, `CHECK (status IN ('active','suspended','disabled'))`. Queried **directly in PG** for admin revocation. |
| **`admin_recovery_codes`** | Single-use admin MFA backup | `id`, `admin_id`, `code_hash` (`TEXT`), `used_at`, `created_at` | HMAC-SHA256 peppered hash; `UNIQUE(admin_id, code_hash)`; revoked on TOTP re-enroll. |
| **`sessions`** | Rotating refresh + device bind | `id`, `principal_type`, `principal_id`, `token_family_id`, `refresh_hash`, `device_cookie_hash`, `ip_addr` (`INET`), `ua_hash`, `replaced_by_id`, `rotated_at`, `expires_at`, `revoked_at` | `UNIQUE(refresh_hash)`, index `(token_family_id)`, partial index `(principal_type, principal_id) WHERE revoked_at IS NULL`. **No plaintext refresh cache!** |
| **`otp_challenges`** | Peppered, payload-bound OTP | `id`, `user_id`, `purpose`, `destination_hash`, `payload_hash` (`TEXT`), `otp_hmac` (`TEXT`), `attempts`, `expires_at`, `used_at`, `revoked_at`, `created_at` | **HMAC-SHA256 peppered**; atomic `attempts < 5` pre-increment; revoke-on-resend partial unique `(user_id, purpose) WHERE used_at IS NULL AND revoked_at IS NULL`; `CHECK (attempts BETWEEN 0 AND 5)`. |
| **`password_setup_tokens`** | Legacy OTP reset token | `id`, `user_id`, `channel`, `otp_challenge_id`, `token_hash` (`TEXT`), `expires_at`, `used_at` | Single-use `15-min` token post-OTP; `UNIQUE(token_hash)`; quarantined accounts (`contact_issue_flag = true` / duplicate contact) blocked from Path A. |
| **`activation_codes`** | Admin `24h` fallback code | `id`, `user_id`, `code_hmac` (`TEXT`), `attempts`, `issued_by_admin_id`, `reason`, `expires_at`, `used_at`, `revoked_at` | **HMAC-SHA256 peppered** (not unsalted SHA-256!); `UNIQUE(code_hmac)`; `CHECK (attempts BETWEEN 0 AND 5)`; `24h` max TTL; partial `UNIQUE(user_id) WHERE used_at IS NULL AND revoked_at IS NULL`. |
| **`admin_impersonation_sessions`** | `7-step` read-only handoff | `id`, `admin_id`, `target_user_id`, `reason`, `handoff_hash` (`TEXT`), `handoff_expires_at`, `handoff_used_at`, `started_at`, `expires_at`, `ended_at` | `UNIQUE(handoff_hash)`, `CHECK (handoff_expires_at <= started_at + interval '30 seconds')`, `CHECK (expires_at <= started_at + interval '15 minutes')`. **No refresh token; default-deny read-only.** |
| **`member_payout_addresses`** | OTP-verified withdrawal bind | `id`, `user_id`, `chain_id` (`56`), `token` (`'USDT'`), `address_lower`, `address_eip55`, `is_active`, `verified_otp_id`, `cooldown_until`, `created_at` | `CHECK (address_lower ~ '^0x[0-9a-f]{40}$')`, rejects zero/dead/contract/deposit addresses, **`48h` cooldown**, partial `UNIQUE(user_id, chain_id, token) WHERE is_active = true`. |
| **`deposit_addresses`** | BIP-44 `xpub` static EOA | `id`, `user_id`, `chain_id` (`56`), `derivation_index` (`BIGINT`), `address_lower`, `address_eip55`, `xpub_fingerprint`, `created_at` | `UNIQUE(user_id, chain_id)`, `UNIQUE(chain_id, derivation_index)`, `UNIQUE(chain_id, address_lower)`. **Zero private keys on VPS!** |
| **`onchain_transfer_events`** | Shared finalized BEP20 log ledger | `id`, `chain_id` (`56`), `block_number`, `block_hash`, `tx_hash`, `log_index`, `token_contract`, `from_addr`, `to_addr`, `amount_raw` (`NUMERIC(78,0)`), `matched_kind`, `matched_id`, `finalized_at` | **`UNIQUE(chain_id, tx_hash, log_index)`**; `token_contract = '0x55d398326f99059ff775485246999027b3197955'`; verified across `>= 2` JSON-RPC 2.0 providers at `'finalized'`. |
| **`bsc_scanner_cursors`** | RPC finalized block cursor | `chain_id` (`PK`), `provider_name`, `last_finalized_block` (`BIGINT`), `last_block_hash`, `updated_at` | `PK(chain_id, provider_name)`; detects reorgs/divergences across quorum providers. |
| **`network_nodes`** | Pure binary adjacency + optional `sponsor_path` | `user_id` (`PK`), `node_seq`, `path_label` (`n<base36>`), `sponsor_id`, `placement_id`, `position_leg` (`'left'\|'right'\|'none'`), `sponsor_path` (`ltree`), `is_active`, `sponsor_depth`, `direct_count` | **NO `placement_path` `ltree`!** Covering index **`(placement_id, position_leg) INCLUDE (user_id, is_active)`**, partial `UNIQUE(placement_id, position_leg) WHERE position_leg IN ('left','right')`, self-loop `CHECK`s, **`USING GIST (sponsor_path gist_ltree_ops (siglen = 64))`**, **`CHECK (nlevel(sponsor_path) <= 400)`**. |
| **`sponsor_closure`** | Bounded unilevel closure | `ancestor_id`, `descendant_id`, `depth` | `PK(ancestor_id, descendant_id)`, **`CHECK (depth BETWEEN 0 AND 20)`**, index `(ancestor_id, depth)`. |
| **`leg_volume_events`** | Idempotent rollup input feed | `id` (UUIDv7), `topup_id`, `beneficiary_user_id`, `event_type` (`'volume'\|'first_activation'`), `period_month` (`DATE` UTC), `amount` (`NUMERIC(20,6)`), `processed_at`, `created_at` | **`UNIQUE(topup_id, event_type)`**; partial index `(processed_at, id) WHERE processed_at IS NULL`; drained single-writer `200–500`/tx! |
| **`member_leg_volume_monthly`** | O(1) `30:70` Salary & Business | `user_id`, `period_month` (`DATE` UTC), `left_business`, `right_business`, `left_active_count`, `right_active_count`, `updated_at` | `PK(user_id, period_month)`. Salary gate asserts zero unprocessed `leg_volume_events` for `period_month`. |
| **`plans`** | Admin-configurable plans | `id`, `code`, `version`, `currency`, `min_amount`, `max_amount`, `step_amount`, `tenure_days`, `yield_rate_bps` (`NUMERIC(12,6)`), `capping_multiplier`, `activation_fee_amount`, `rules_json`, `approval_request_id`, `status` | `UNIQUE(code, version)`; Maker-Checker gated; default `7%` monthly ROI (`700.000000` bps on closing day `11`, `00:00 UTC`). |
| **`level_income_rules`** | Configurable level % `<= 20` | `id`, `plan_id`, `level_depth`, `rate_pct` (`NUMERIC(8,4)`), `min_direct_required`, `is_active`, `approval_request_id` | `UNIQUE(plan_id, level_depth)`, **`CHECK (level_depth BETWEEN 1 AND 20)`**, Maker-Checker gated. |
| **`salary_slabs`** | Configurable `30:70` Salary | `id`, `slab_code`, `target_business`, `power_cap_pct`, `weaker_min_pct`, `monthly_reward_pct`, `monthly_reward_amount`, `is_active`, `approval_request_id` | Seeded: `2%` monthly, `30:70`/`70:30`, `$2,000 → $40` & `$5,000 → $100`; Maker-Checker gated. |
| **`topups`** | `Investment` / `Zero` topups | `id`, `paid_by_user_id`, `beneficiary_user_id`, `plan_id`, `topup_type` (`'investment'\|'zero'`), `amount`, `activation_fee_amount`, `currency`, `status`, `funding_tx_id`, `subscription_id`, `created_at` | Partial `UNIQUE(beneficiary_user_id) WHERE status = 'pending'`; **`CHECK ((topup_type = 'zero' AND amount >= 0) OR (topup_type = 'investment' AND amount >= 100 AND MOD(amount, 100) = 0))`**. |
| **`subscriptions`** | Active ROI contracts | `id`, `user_id`, `topup_id`, `plan_id`, `currency`, `principal_amount`, `total_earned`, `max_earning_cap`, `accrual_remainder` (`NUMERIC(28,18)`), `plan_snapshot`, `status`, `next_accrual_on`, `created_at` | `CHECK (total_earned >= 0 AND (max_earning_cap IS NULL OR total_earned <= max_earning_cap))`, `CHECK (accrual_remainder >= 0)`, partial index `(status, next_accrual_on) WHERE status = 'active'`. |
| **`ledger_accounts`** | Dual-wallet & 32-shard sys | `id`, `owner_type`, `user_id`, `account_type`, `account_class`, `normal_balance`, `shard_key`, `currency`, `allow_overdraft`, `cached_balance`, `last_entry_seq` | `UNIQUE(id, currency)`, **`owner_type = 'system' => allow_overdraft = true`**, no direct `INSERT`/`UPDATE` for `vantora_app` (use `ensure_member_wallet(...)`!). |
| **`ledger_transactions`** | Append-only journal header | `id` (UUIDv7), `idempotency_key`, **`request_hash TEXT`**, `tx_xid xid8`, `tx_type`, `currency`, `reference_type`, `reference_id`, `commission_run_id`, `reverses_tx_id`, `adjustment_of_tx_id`, `actor_type`, `actor_id`, `posted_at` | `TEXT CHECK (request_hash ~ '^[0-9a-f]{64}$')`, **composite currency FKs** on `reverses_tx_id` & `adjustment_of_tx_id` (`<> id`), `BEFORE INSERT` `tx_xid` trigger, **`idx_ledger_tx_ccy_xid (currency, tx_xid)`**, append-only (`UPDATE`/`DELETE`/`TRUNCATE` blocked). |
| **`ledger_entries`** | Append-only legs | `id` (UUIDv7), `transaction_id`, `account_id`, `direction`, `amount` (`NUMERIC(20,6)`), `currency`, `account_seq` (`BIGINT` nullable), `created_at` | Composite FKs `(transaction_id, currency)` & `(account_id, currency)`; `uq_ledger_account_seq` (**redundant `idx_ledger_entries_acct_seq` dropped!**); `CHECK (amount > 0)`; `tx_xid` match trigger; append-only. |
| **`usdt_deposit_intents`** | Canonical 8-state BEP20 intent | `id`, `user_id`, `deposit_address_id`, `chain_id` (`56`), `expected_amount`, `expected_amount_raw` (`NUMERIC(78,0)`), `received_amount_raw`, `onchain_event_id`, `tx_hash`, **`status`**, `mismatch_detail`, `confirming_since`, `ledger_tx_id`, `expires_at`, `created_at` | **`CHECK (status IN ('created','opened','tx_submitted','confirmed','credited','failed','expired','rejected'))`**, **`CHECK (expires_at > created_at)`**, **`CHECK (expected_amount >= 10 AND MOD(expected_amount, 10) = 0)`**, partial `UNIQUE(onchain_event_id) WHERE onchain_event_id IS NOT NULL`. |
| **`admin_receiver_addresses`** | Legacy/manual-slip ref only | `id`, `chain_id`, `token`, `address_lower`, `attestation_sig`, `is_active`, `approval_request_id` | Not default auto-deposit target; offline cryptographic attestation + P0 alert on rotation. |
| **`manual_fund_requests`** | Slip deposit (`min $100, step $10`) | `id`, `user_id`, `idempotency_key`, `rail`, `amount`, `reference_tx_hash`, `slip_object_key`, `slip_key_version`, `status`, `maker_admin_id`, `checker_admin_id`, `ledger_tx_id` | `CHECK (amount >= 100 AND MOD(amount, 10) = 0)`, partial `UNIQUE(rail, reference_tx_hash) WHERE reference_tx_hash IS NOT NULL`, `checker <> maker`. |
| **`fund_transfers`** | P2P Fund Wallet (Txn Pwd) | `id`, `idempotency_key`, `sender_id`, `recipient_id`, `gross_amount`, `fee_amount`, `net_amount`, `ledger_tx_id`, `created_at` | `UNIQUE(idempotency_key)`, `CHECK (sender_id <> recipient_id AND net_amount > 0 AND gross_amount = net_amount + fee_amount)`. |
| **`income_transfers`** | P2P Income Wallet (OTP + 5m) | `id`, `idempotency_key`, `sender_id`, `recipient_id`, `to_account_type`, `gross_amount`, `fee_amount`, `net_amount`, `otp_challenge_id`, `ledger_tx_id`, `created_at` | `UNIQUE(idempotency_key)`, **`CHECK (sender_id <> recipient_id AND net_amount > 0 AND gross_amount = net_amount + fee_amount)`**, index `(sender_id, recipient_id, created_at DESC)`. |
| **`withdrawal_requests`** | Safe Multisig + Escrow payouts | `id`, `user_id`, `idempotency_key`, `chain_id` (`56`), `currency`, `gross_amount`, `fee_amount`, `net_amount`, `net_amount_raw` (`NUMERIC(78,0)`), `destination_masked`, `destination_enc`, `key_version`, `approval_request_id`, `status`, `maker_admin_id`, `checker_admin_id`, `checker_totp_digest`, `payout_tx_hash`, `payout_log_index`, `onchain_event_id`, `hold_ledger_tx_id`, `settle_ledger_tx_id` | **`UNIQUE(chain_id, payout_tx_hash, payout_log_index) WHERE payout_tx_hash IS NOT NULL`**, `CHECK (gross_amount > 0 AND net_amount > 0 AND gross_amount = net_amount + fee_amount)`, `checker <> maker`, trigger freezing **`net_amount`, `fee_amount`, `gross_amount`, `currency`, `user_id`, `destination_enc`, `destination_masked`, `approval_request_id`** post-insert! |
| **`kyc_submissions`** | Admin-only legacy doc review | `id`, `user_id`, `doc_type`, `object_key`, `key_version`, `status`, `reviewed_by_admin_id`, `review_note`, `reviewed_at` | `CHECK (doc_type IN ('pan','aadhar_front','aadhar_back'))`, **`CHECK (status IN ('pending','approved','rejected','resubmit_required'))`**. Member upload skipped. |
| **`approval_requests`** | Generic Maker-Checker | `id`, `action_type`, `target_type`, `target_id`, `payload_hash`, `payload_json`, `maker_admin_id`, `checker_admin_id`, `status`, `checker_totp_digest`, `expires_at` | `CHECK (checker_admin_id IS NULL OR checker_admin_id <> maker_admin_id)`. Governs plans/rules/settings/payouts/credits/RBAC. |
| **`commission_runs`**, **`income_records`**, **`roi_compounding_requests`**, **`support_messages`**, **`admin_broadcasts`**, **`dashboard_popups`**, **`outbox_events`**, **`audit_logs`**, **`audit_checkpoints`**, **`ledger_account_watermarks`**, **`export_jobs`**, **`reconciliation_runs`**, **`system_settings`** | Operations & audit | Same hardened UUIDv7, UTC `TIMESTAMPTZ`, `CHECK`, append-only, and `SKIP LOCKED` conventions as core tables. | `roi_compounding_requests` verifies `5-day` UTC window & zero same-month withdrawal under `member_working` advisory lock. `dashboard_popups`: `<= 2MB`, `600×450`. `support_messages`: `1..2000` escaped chars. |

### 6.3 Hardened PostgreSQL 16.16 Double-Entry Ledger, Wallet & Rollup SQL

```sql
-- 0. Schema lock-down (roles created by executable packages/db/init/00-roles.sh)
REVOKE CREATE ON SCHEMA public FROM PUBLIC, vantora_app, vantora_recon;

-- 1. Core double-entry tables (NO DEFAULT gen_random_uuid(); UUIDv7 supplied by app!)
CREATE TABLE public.ledger_accounts (
  id              UUID PRIMARY KEY,
  owner_type      TEXT NOT NULL CHECK (owner_type IN ('member', 'system')),
  user_id         UUID NULL REFERENCES public.users(id),
  account_type    TEXT NOT NULL,
  account_class   TEXT NOT NULL CHECK (account_class IN ('asset','liability','equity','revenue','expense')),
  normal_balance  TEXT NOT NULL CHECK (normal_balance IN ('debit','credit')),
  shard_key       SMALLINT NOT NULL DEFAULT 0 CHECK (shard_key BETWEEN 0 AND 31),
  currency        TEXT NOT NULL,
  allow_overdraft BOOLEAN NOT NULL DEFAULT false,
  cached_balance  NUMERIC(20,6) NOT NULL DEFAULT 0,
  last_entry_seq  BIGINT NOT NULL DEFAULT 0,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT uq_ledger_accounts_id_ccy UNIQUE (id, currency),
  CONSTRAINT ck_owner_user CHECK (
    (owner_type = 'member' AND user_id IS NOT NULL AND shard_key = 0 AND allow_overdraft = false) OR
    (owner_type = 'system' AND user_id IS NULL AND allow_overdraft = true)
  ),
  CONSTRAINT ck_no_overdraft CHECK (allow_overdraft OR cached_balance >= 0)
);

CREATE UNIQUE INDEX uq_member_wallet ON public.ledger_accounts (user_id, account_type, currency)
  WHERE owner_type = 'member';
CREATE UNIQUE INDEX uq_system_shard ON public.ledger_accounts (account_type, currency, shard_key)
  WHERE owner_type = 'system';

-- Append-only header (NO mutable status column; composite currency FKs on reversals/adjustments)
CREATE TABLE public.ledger_transactions (
  id                  UUID PRIMARY KEY,
  idempotency_key     TEXT NOT NULL UNIQUE,
  request_hash        TEXT NOT NULL CHECK (request_hash ~ '^[0-9a-f]{64}$'),
  tx_xid              xid8 NOT NULL DEFAULT pg_current_xact_id(),
  tx_type             TEXT NOT NULL,
  currency            TEXT NOT NULL,
  reference_type      TEXT NOT NULL,
  reference_id        TEXT NOT NULL,
  commission_run_id   UUID NULL,
  reverses_tx_id      UUID NULL,
  adjustment_of_tx_id UUID NULL,
  actor_type          TEXT NOT NULL,
  actor_id            UUID NULL,
  metadata            JSONB NOT NULL DEFAULT '{}'::jsonb,
  posted_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT uq_ledger_tx_id_ccy UNIQUE (id, currency),
  CONSTRAINT fk_reverses_tx_ccy
    FOREIGN KEY (reverses_tx_id, currency) REFERENCES public.ledger_transactions(id, currency),
  CONSTRAINT fk_adjustment_tx_ccy
    FOREIGN KEY (adjustment_of_tx_id, currency) REFERENCES public.ledger_transactions(id, currency),
  CONSTRAINT ck_rev_not_self CHECK (reverses_tx_id IS NULL OR reverses_tx_id <> id),
  CONSTRAINT ck_adj_not_self CHECK (adjustment_of_tx_id IS NULL OR adjustment_of_tx_id <> id),
  CONSTRAINT ck_not_both_rev_adj CHECK (NOT (reverses_tx_id IS NOT NULL AND adjustment_of_tx_id IS NOT NULL))
);

CREATE UNIQUE INDEX uq_ledger_reverses_once ON public.ledger_transactions (reverses_tx_id)
  WHERE reverses_tx_id IS NOT NULL;
CREATE INDEX idx_ledger_adjustment_of ON public.ledger_transactions (adjustment_of_tx_id)
  WHERE adjustment_of_tx_id IS NOT NULL;
-- Watermark snapshot index replacing posted_at - 5 min heuristic
CREATE INDEX idx_ledger_tx_ccy_xid ON public.ledger_transactions (currency, tx_xid);

CREATE TABLE public.ledger_entries (
  id             UUID PRIMARY KEY,
  transaction_id UUID NOT NULL,
  account_id     UUID NOT NULL,
  direction      TEXT NOT NULL CHECK (direction IN ('debit', 'credit')),
  amount         NUMERIC(20,6) NOT NULL CHECK (amount > 0),
  currency       TEXT NOT NULL,
  account_seq    BIGINT NULL, -- Monotonic per member_* account; NULL on sharded sys_*
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT fk_entry_tx_ccy   FOREIGN KEY (transaction_id, currency) REFERENCES public.ledger_transactions(id, currency),
  CONSTRAINT fk_entry_acct_ccy FOREIGN KEY (account_id, currency)     REFERENCES public.ledger_accounts(id, currency)
);

-- Covers ascending & descending (backward scan) per-account statement pagination
CREATE UNIQUE INDEX uq_ledger_account_seq ON public.ledger_entries (account_id, account_seq)
  WHERE account_seq IS NOT NULL;
CREATE INDEX idx_ledger_entries_tx ON public.ledger_entries (transaction_id);

-- 2. Strict append-only & tx_xid triggers (hardened search_path = pg_catalog, pg_temp)
CREATE OR REPLACE FUNCTION public.forbid_ledger_mutation()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  RAISE EXCEPTION 'Ledger table %.% is strictly append-only.', TG_TABLE_SCHEMA, TG_TABLE_NAME;
END;
$$;

CREATE TRIGGER trg_ledger_tx_no_mut
  BEFORE UPDATE OR DELETE ON public.ledger_transactions
  FOR EACH ROW EXECUTE FUNCTION public.forbid_ledger_mutation();
CREATE TRIGGER trg_ledger_tx_no_trunc
  BEFORE TRUNCATE ON public.ledger_transactions
  FOR EACH STATEMENT EXECUTE FUNCTION public.forbid_ledger_mutation();

CREATE TRIGGER trg_ledger_entries_no_mut
  BEFORE UPDATE OR DELETE ON public.ledger_entries
  FOR EACH ROW EXECUTE FUNCTION public.forbid_ledger_mutation();
CREATE TRIGGER trg_ledger_entries_no_trunc
  BEFORE TRUNCATE ON public.ledger_entries
  FOR EACH STATEMENT EXECUTE FUNCTION public.forbid_ledger_mutation();

-- Force tx_xid = pg_current_xact_id() on header INSERT (blocks spoofed historical xid8)
CREATE OR REPLACE FUNCTION public.enforce_tx_xid_current()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  NEW.tx_xid := pg_catalog.pg_current_xact_id();
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_ledger_tx_force_xid
  BEFORE INSERT ON public.ledger_transactions
  FOR EACH ROW EXECUTE FUNCTION public.enforce_tx_xid_current();

-- Block post-commit entry injection into historical transactions
CREATE OR REPLACE FUNCTION public.assert_entry_same_xact()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_tx_xid xid8;
BEGIN
  SELECT tx_xid INTO v_tx_xid FROM public.ledger_transactions WHERE id = NEW.transaction_id;
  IF v_tx_xid IS NULL OR v_tx_xid <> pg_catalog.pg_current_xact_id() THEN
    RAISE EXCEPTION 'Cannot append entry to committed/foreign transaction %', NEW.transaction_id;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_ledger_entries_same_xact
  BEFORE INSERT ON public.ledger_entries
  FOR EACH ROW EXECUTE FUNCTION public.assert_entry_same_xact();

-- Deferred zero-sum & non-empty check on HEADER (eliminates 0-entry orphan bypass)
CREATE OR REPLACE FUNCTION public.assert_ledger_tx_balanced()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_count    INT;
  v_debits   NUMERIC;
  v_credits  NUMERIC;
  v_ccy_cnt  INT;
  v_min_ccy  TEXT;
BEGIN
  SELECT
    COUNT(*),
    COALESCE(SUM(CASE WHEN direction = 'debit'  THEN amount ELSE 0 END), 0)::NUMERIC,
    COALESCE(SUM(CASE WHEN direction = 'credit' THEN amount ELSE 0 END), 0)::NUMERIC,
    COUNT(DISTINCT currency),
    MIN(currency)
  INTO v_count, v_debits, v_credits, v_ccy_cnt, v_min_ccy
  FROM public.ledger_entries
  WHERE transaction_id = NEW.id;

  IF v_count < 2 THEN
    RAISE EXCEPTION 'Transaction % must contain >= 2 entries (got %)', NEW.id, v_count;
  END IF;
  IF v_ccy_cnt <> 1 OR v_min_ccy <> NEW.currency THEN
    RAISE EXCEPTION 'Transaction % entry currency mismatch (header=%, distinct=%)', NEW.id, NEW.currency, v_ccy_cnt;
  END IF;
  IF v_debits <= 0 OR v_debits <> v_credits THEN
    RAISE EXCEPTION 'Transaction % unbalanced: debits=% credits=%', NEW.id, v_debits, v_credits;
  END IF;
  RETURN NULL;
END;
$$;

CREATE CONSTRAINT TRIGGER trg_ledger_tx_balanced
  AFTER INSERT ON public.ledger_transactions
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION public.assert_ledger_tx_balanced();

-- 3. Strict SECURITY DEFINER allowlisted member wallet creator (no raw INSERT grant!)
CREATE OR REPLACE FUNCTION public.ensure_member_wallet(
  p_account_id   UUID,
  p_user_id      UUID,
  p_account_type TEXT,
  p_currency     TEXT
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_id UUID;
BEGIN
  IF p_account_id IS NULL OR p_user_id IS NULL OR p_currency IS NULL THEN
    RAISE EXCEPTION 'Missing wallet identity arguments' USING ERRCODE = '22023';
  END IF;
  IF p_account_type NOT IN ('member_fund', 'member_working', 'member_locked_escrow') THEN
    RAISE EXCEPTION 'Disallowed member wallet type: %', p_account_type USING ERRCODE = '22023';
  END IF;

  SELECT id INTO v_id
  FROM public.ledger_accounts
  WHERE owner_type = 'member'
    AND user_id = p_user_id
    AND account_type = p_account_type
    AND currency = p_currency;

  IF v_id IS NOT NULL THEN
    RETURN v_id;
  END IF;

  INSERT INTO public.ledger_accounts (
    id, owner_type, user_id, account_type, account_class,
    normal_balance, shard_key, currency, allow_overdraft
  ) VALUES (
    p_account_id, 'member', p_user_id, p_account_type, 'liability',
    'credit', 0, p_currency, false
  )
  ON CONFLICT (user_id, account_type, currency) WHERE owner_type = 'member' DO NOTHING
  RETURNING id INTO v_id;

  IF v_id IS NULL THEN
    SELECT id INTO v_id
    FROM public.ledger_accounts
    WHERE owner_type = 'member'
      AND user_id = p_user_id
      AND account_type = p_account_type
      AND currency = p_currency;
  END IF;

  RETURN v_id;
END;
$$;

-- 4. SECURITY DEFINER posting gateway (fast-path SELECT, 6dp sync pre-check, net-delta check)
CREATE OR REPLACE FUNCTION public.post_ledger_tx(
  p_tx_id               UUID,
  p_idempotency_key     TEXT,
  p_request_hash        TEXT,
  p_tx_type             TEXT,
  p_currency            TEXT,
  p_reference_type      TEXT,
  p_reference_id        TEXT,
  p_commission_run_id   UUID,
  p_reverses_tx_id      UUID,
  p_adjustment_of_tx_id UUID,
  p_actor_type          TEXT,
  p_actor_id            UUID,
  p_metadata            JSONB,
  p_entries             JSONB -- [{entry_id, account_id, direction, amount}]
)
RETURNS TABLE (tx_id UUID, applied BOOLEAN)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_inserted_id   UUID;
  v_existing_id   UUID;
  v_existing_hash TEXT;
  v_cnt           INT;
  v_debits        NUMERIC;
  v_credits       NUMERIC;
  v_bad_amt       INT;
  v_acct_id       UUID;
  v_net_delta     NUMERIC;
  v_acct          RECORD;
  v_entry         RECORD;
  v_delta         NUMERIC(20,6);
  v_next_seq      BIGINT;
BEGIN
  IF p_tx_id IS NULL OR p_idempotency_key IS NULL OR p_request_hash !~ '^[0-9a-f]{64}$'
     OR p_entries IS NULL OR jsonb_typeof(p_entries) <> 'array' THEN
    RAISE EXCEPTION 'Invalid ledger posting payload' USING ERRCODE = '22023';
  END IF;

  -- Fast-path idempotency SELECT avoids burning XIDs on replays
  SELECT id, request_hash INTO v_existing_id, v_existing_hash
  FROM public.ledger_transactions
  WHERE idempotency_key = p_idempotency_key;

  IF v_existing_id IS NOT NULL THEN
    IF v_existing_hash <> p_request_hash THEN
      RAISE EXCEPTION 'IDEMPOTENCY_PAYLOAD_MISMATCH for key %', p_idempotency_key USING ERRCODE = 'VNT01';
    END IF;
    RETURN QUERY SELECT v_existing_id, false;
    RETURN;
  END IF;

  -- Synchronous pre-check using unbounded NUMERIC (assert exact 6dp, >0, valid direction, zero-sum)
  SELECT
    COUNT(*),
    COALESCE(SUM(CASE WHEN e.direction = 'debit'  THEN e.amount ELSE 0 END), 0),
    COALESCE(SUM(CASE WHEN e.direction = 'credit' THEN e.amount ELSE 0 END), 0),
    COUNT(*) FILTER (
      WHERE e.entry_id IS NULL OR e.account_id IS NULL
         OR e.direction NOT IN ('debit', 'credit')
         OR e.amount IS NULL OR e.amount <= 0
         OR e.amount <> trunc(e.amount, 6)
    )
  INTO v_cnt, v_debits, v_credits, v_bad_amt
  FROM jsonb_to_recordset(p_entries) AS e(entry_id UUID, account_id UUID, direction TEXT, amount NUMERIC);

  IF v_cnt < 2 OR v_bad_amt > 0 OR v_debits <= 0 OR v_debits <> v_credits THEN
    RAISE EXCEPTION 'Ledger entries failed pre-check (cnt=%, bad=%, dr=%, cr=%)', v_cnt, v_bad_amt, v_debits, v_credits
      USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.ledger_transactions (
    id, idempotency_key, request_hash, tx_xid, tx_type, currency,
    reference_type, reference_id, commission_run_id,
    reverses_tx_id, adjustment_of_tx_id, actor_type, actor_id, metadata
  ) VALUES (
    p_tx_id, p_idempotency_key, p_request_hash, pg_catalog.pg_current_xact_id(), p_tx_type, p_currency,
    p_reference_type, p_reference_id, p_commission_run_id,
    p_reverses_tx_id, p_adjustment_of_tx_id, p_actor_type, p_actor_id, COALESCE(p_metadata, '{}'::jsonb)
  )
  ON CONFLICT (idempotency_key) DO NOTHING
  RETURNING id INTO v_inserted_id;

  IF v_inserted_id IS NULL THEN
    SELECT id, request_hash INTO v_existing_id, v_existing_hash
    FROM public.ledger_transactions
    WHERE idempotency_key = p_idempotency_key;

    -- Snapshot guard under REPEATABLE READ / SERIALIZABLE where conflicting row may be invisible
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Concurrent idempotency conflict for key %; retry transaction', p_idempotency_key
        USING ERRCODE = '40001';
    END IF;
    IF v_existing_hash <> p_request_hash THEN
      RAISE EXCEPTION 'IDEMPOTENCY_PAYLOAD_MISMATCH for key %', p_idempotency_key USING ERRCODE = 'VNT01';
    END IF;
    RETURN QUERY SELECT v_existing_id, false;
    RETURN;
  END IF;

  -- Lock ONLY member_* (allow_overdraft = false) rows in ascending UUID order!
  FOR v_acct_id IN
    SELECT DISTINCT e.account_id
    FROM jsonb_to_recordset(p_entries) AS e(entry_id UUID, account_id UUID, direction TEXT, amount NUMERIC)
    JOIN public.ledger_accounts a ON a.id = e.account_id
    WHERE a.allow_overdraft = false
    ORDER BY e.account_id ASC
  LOOP
    PERFORM 1 FROM public.ledger_accounts WHERE id = v_acct_id FOR UPDATE;
  END LOOP;

  -- Assert multi-leg net delta >= 0 per member account (credit-before-debit safe!)
  FOR v_acct IN
    SELECT
      a.id,
      a.cached_balance,
      SUM(CASE WHEN e.direction = a.normal_balance THEN e.amount ELSE -e.amount END)::NUMERIC AS net_delta
    FROM jsonb_to_recordset(p_entries) AS e(entry_id UUID, account_id UUID, direction TEXT, amount NUMERIC)
    JOIN public.ledger_accounts a ON a.id = e.account_id
    WHERE a.allow_overdraft = false
    GROUP BY a.id, a.cached_balance
  LOOP
    v_net_delta := v_acct.net_delta;
    IF v_acct.cached_balance + v_net_delta < 0 THEN
      RAISE EXCEPTION 'INSUFFICIENT_FUNDS on account %', v_acct.id USING ERRCODE = 'VNT02';
    END IF;
  END LOOP;

  -- Insert entries applying credits (normal_balance) BEFORE debits for multi-leg same-account safety
  FOR v_entry IN
    SELECT e.entry_id, e.account_id, e.direction, e.amount::NUMERIC(20,6) AS amount,
           a.normal_balance, a.allow_overdraft
    FROM jsonb_to_recordset(p_entries) AS e(entry_id UUID, account_id UUID, direction TEXT, amount NUMERIC)
    LEFT JOIN public.ledger_accounts a ON a.id = e.account_id
    ORDER BY e.account_id ASC,
             CASE WHEN e.direction = a.normal_balance THEN 0 ELSE 1 END ASC,
             e.entry_id ASC
  LOOP
    IF v_entry.normal_balance IS NULL THEN
      RAISE EXCEPTION 'Ledger account % not found', v_entry.account_id USING ERRCODE = '22023';
    END IF;

    v_next_seq := NULL;
    IF NOT v_entry.allow_overdraft THEN
      v_delta := CASE WHEN v_entry.direction = v_entry.normal_balance
                      THEN v_entry.amount ELSE -v_entry.amount END;
      UPDATE public.ledger_accounts
      SET cached_balance = cached_balance + v_delta,
          last_entry_seq = last_entry_seq + 1
      WHERE id = v_entry.account_id
      RETURNING last_entry_seq INTO v_next_seq;
    END IF;

    INSERT INTO public.ledger_entries (
      id, transaction_id, account_id, direction, amount, currency, account_seq
    ) VALUES (
      v_entry.entry_id, v_inserted_id, v_entry.account_id,
      v_entry.direction, v_entry.amount, p_currency, v_next_seq
    );
  END LOOP;

  RETURN QUERY SELECT v_inserted_id, true;
END;
$$;

-- 5. Single-writer micro-batch leg volume rollup schema (F-09)
CREATE TABLE public.leg_volume_events (
  id                  UUID PRIMARY KEY,
  topup_id            UUID NOT NULL REFERENCES public.topups(id),
  beneficiary_user_id UUID NOT NULL REFERENCES public.users(id),
  event_type          TEXT NOT NULL CHECK (event_type IN ('volume', 'first_activation')),
  period_month        DATE NOT NULL, -- 1st of UTC month
  amount              NUMERIC(20,6) NOT NULL CHECK (amount >= 0),
  processed_at        TIMESTAMPTZ NULL,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT uq_leg_event_topup_type UNIQUE (topup_id, event_type)
);

CREATE INDEX idx_leg_events_unprocessed ON public.leg_volume_events (id)
  WHERE processed_at IS NULL;

-- Executed inside single-writer (concurrency: 1) tx over 200-500 events per batch:
--   WITH RECURSIVE batch AS (... LIMIT 500 FOR UPDATE),
--   ancestors AS (
--     SELECT n.placement_id AS ancestor_id, n.position_leg, b.period_month,
--            b.amount, (b.event_type = 'first_activation') AS is_first_act
--     FROM batch b JOIN public.network_nodes n ON n.user_id = b.beneficiary_user_id
--     WHERE n.placement_id IS NOT NULL
--     UNION ALL
--     SELECT n.placement_id, n.position_leg, a.period_month, a.amount, a.is_first_act
--     FROM ancestors a JOIN public.network_nodes n ON n.user_id = a.ancestor_id
--     WHERE n.placement_id IS NOT NULL
--   ),
--   agg AS (
--     SELECT ancestor_id, period_month,
--            SUM(amount) FILTER (WHERE position_leg = 'left')  AS l_biz,
--            SUM(amount) FILTER (WHERE position_leg = 'right') AS r_biz,
--            COUNT(*) FILTER (WHERE is_first_act AND position_leg = 'left')  AS l_act,
--            COUNT(*) FILTER (WHERE is_first_act AND position_leg = 'right') AS r_act
--     FROM ancestors GROUP BY ancestor_id, period_month
--   )
--   INSERT INTO public.member_leg_volume_monthly (...) SELECT ... FROM agg
--   ON CONFLICT (user_id, period_month) DO UPDATE SET ...;
--   (Locks founder root row ONCE per 500-event micro-batch!)

-- 6. Binary adjacency covering index & optional sponsor_path PG16 GiST syntax
CREATE INDEX idx_network_placement_covering
  ON public.network_nodes (placement_id, position_leg) INCLUDE (user_id, is_active);
CREATE INDEX idx_network_sponsor_path_gist
  ON public.network_nodes USING GIST (sponsor_path gist_ltree_ops (siglen = 64));

-- 7. Strict runtime privileges (NO direct INSERT/UPDATE on ledger_accounts!)
REVOKE ALL ON public.ledger_transactions, public.ledger_entries, public.ledger_accounts FROM PUBLIC, vantora_app;
GRANT SELECT ON public.ledger_transactions, public.ledger_entries, public.ledger_accounts TO vantora_app, vantora_recon;
REVOKE ALL ON FUNCTION public.ensure_member_wallet(UUID,UUID,TEXT,TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.ensure_member_wallet(UUID,UUID,TEXT,TEXT) TO vantora_app;
REVOKE ALL ON FUNCTION public.post_ledger_tx(UUID,TEXT,TEXT,TEXT,TEXT,TEXT,TEXT,UUID,UUID,UUID,TEXT,UUID,JSONB,JSONB) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.post_ledger_tx(UUID,TEXT,TEXT,TEXT,TEXT,TEXT,TEXT,UUID,UUID,UUID,TEXT,UUID,JSONB,JSONB) TO vantora_app;
```

---

## 7. Background Jobs, Outbox Relay, BSC Watcher & Commission Reliability

Financial batch runs guarantee **once-only settlement and crash-safe resumption** across 4 layers:
1. Short-lived **`redis-queue`** distributed run lock (`noeviction` — **NEVER `allkeys-lru` `redis-cache`!**).
2. `commission_runs.run_key` unique header recording UTC `cutoff_at` and `cursor_last_id`.
3. Per-item deterministic `idempotency_key` + `request_hash` inside `post_ledger_tx(...)`.
4. Transactional **`outbox_events`** polled via `FOR UPDATE SKIP LOCKED` with deterministic BullMQ `jobId = outbox_events.id`.

### 7.1 Monthly Day-11 ROI Accrual Sequence (Global Lock Order & `credit = 0` Safe)

```mermaid
sequenceDiagram
  autonumber
  participant SCHED as "BullMQ Scheduler / Admin"
  participant RQ as "redis-queue 8.2.2 (noeviction + locks)"
  participant W as "Worker (ledger-batch)"
  participant DB as "PostgreSQL 16.16"

  SCHED->>RQ: Enqueue job (runKey="roi:2026-12-11", dryRun=false)
  RQ-->>W: Deliver job (acquire run lock on redis-queue)
  W->>DB: INSERT/SELECT commission_runs (cutoff_at UTC, cursor_last_id)
  loop Next page of 200 active subs (id > cursor_last_id AND created_at <= cutoff_at)
    loop Each single subscription (1 ACID Tx per sub!)
      W->>DB: Check existing idempotency_key BEFORE recomputing yield
      alt already posted (replay)
        DB-->>W: Existing ledger_tx_id found -> SKIP cleanly
      else new accrual
        W->>DB: BEGIN TX
        W->>DB: 1. pg_advisory_xact_lock(member_working:user_id)
        W->>DB: 2. SELECT subscriptions WHERE id=$1 FOR UPDATE
        Note over W,DB: ROUND_DOWN(principal * yield_rate_bps/10000 + accrual_remainder, 6) clamped by cap
        alt credit = 0 (sub-micro-unit remainder only)
          W->>DB: UPDATE subscriptions (accrual_remainder, next_accrual_on) - skip post_ledger_tx
          W->>DB: COMMIT
        else credit > 0
          W->>DB: 3. ensure_member_wallet() + post_ledger_tx(shard=hash%32, DR sys_yield_reserve_s, CR member_working)
          alt applied = true
            W->>DB: INSERT income_records (roi_income) + UPDATE subscriptions + INSERT outbox_events
          end
          W->>DB: COMMIT (deferred unbounded-NUMERIC zero-sum trigger)
        end
      end
    end
    W->>DB: Checkpoint UPDATE commission_runs (cursor_last_id, counters)
  end
  W->>DB: Mark commission_runs status=completed
```

### 7.2 Consolidated 3-Queue BullMQ Topology

| Queue Name | Consolidated Workloads | Concurrency | Retention & Retry Policy | Notes |
| :--- | :--- | :--- | :--- | :--- |
| **`ledger-batch`** | Configurable day-11 `roi_income` (`7%`), `level_income` (`<=20`), monthly `30:70` `salary_income` (`2%`), **`leg_volume_events` micro-batch rollup (`200–500`/tx)**, hourly/daily `reconciliation_runs` | **`1`** (rollup / ROI / salary / recon), `2` (level) | `removeOnComplete: { age: 604800, count: 1000 }`, `removeOnFail: { count: 2000 }`, `5` attempts exp `30s` | Supports `is_dry_run = true`. Salary job enforces zero unprocessed `leg_volume_events` gate! |
| **`payouts-and-webhooks`** | Dual-RPC BSC finalized `Transfer` scanner (`bsc_scanner_cursors` → `onchain_transfer_events`), 8-state deposit crediting, Safe Multisig payout verification | `1` (scanner cursor), `4` (event matching) | Bounded caps; `3` attempts RPC-only (fail over provider quorum; never blind-credit unfinalized blocks!). | `UNIQUE(chain_id, tx_hash, log_index)` & `UNIQUE(chain_id, payout_tx_hash, payout_log_index)`. |
| **`background-io`** | Email OTP / SMTP / Telegram alerts, zero-eval XLSX/CSV & `PDFKit` exports, `sharp >= 0.35.0` `600×450` popup processing, `5-min`/daily `audit_checkpoints` Merkle sealing | `4–8` | `removeOnComplete: { count: 500 }`, `removeOnFail: { count: 1000 }`, `5` attempts exp `20s` | Never blocks or rolls back committed financial transactions. |

### 7.3 Transactional `outbox_events` Relay (`FOR UPDATE SKIP LOCKED`)

Every `250–1000ms`, the worker claims up to `50` rows without blocking concurrent relays:

```sql
WITH claimed AS (
  SELECT id FROM public.outbox_events
  WHERE published_at IS NULL AND available_at <= now()
  ORDER BY available_at ASC, id ASC
  LIMIT 50
  FOR UPDATE SKIP LOCKED
)
SELECT o.* FROM public.outbox_events o JOIN claimed c ON c.id = o.id;
```

Calls `queue.add(row.job_name, row.payload_json, { jobId: row.id })`. UUIDv7 `jobId` guarantees idempotent enqueueing across crashes. Rows failing `>= 10` attempts raise P1 alert with exponential backoff.

---

## 8. Security, Financial Integrity & Observability Checklist

### 8.1 Security & 2026 CVE Hardening
- [ ] **Pinned 2026 Baselines:** Next.js `>= 16.5.2` (`proxy.ts`), React `>= 19.2.4` (React2Shell patched), Node.js `24-slim`, Fastify `>= 5.12.10` (`requestTimeout`, locked `trustProxy`), Drizzle `>= 0.45.2` (+ static sort allowlists), PG `16.16-bookworm`, Redis `>= 8.2.2` (`EVAL`/`EVALSHA` disabled on `redis-cache`), `@node-rs/argon2 >= 2.2.2` (separate Login & Txn-Pwd semaphores), `sharp >= 0.35.0` (`sharp.block` at startup), Caddy `>= 2.11.9`, Tailwind `>= 4.3.5`, Zod `v4.2+`.
- [ ] **TLS, Headers & Edge (`route { ... }`):** TLS 1.2/1.3, HTTP/3, HSTS `max-age=31536000; includeSubDomains` (preload deferred), `X-Frame-Options: DENY`, `nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy`. Both Caddy site blocks wrapped in **`route { ... }`**, stripping `X-Middleware-Subrequest` (request + upstream), redirecting `www.`, redacting sensitive URI tokens via `format filter`, validated by CI **`caddy adapt --pretty`**.
- [ ] **3-Layer `ops.{$APP_DOMAIN}` Isolation:** Caddy IP/VPN allowlist (`ADMIN_ALLOWED_CIDRS`) + `proxy.ts` host routing + explicit `Host` & session check in `(admin)/console/layout.tsx` AND `apps/api`. Portal host `404`s `/admin*`, `/console*`, `/api/v1/admin/*`, `/api/v1/docs*`, `/metrics`.
- [ ] **Auth, Legacy & Impersonation:** `NODE_ENV=production => COOKIE_SECURE=true` assert; no plaintext refresh grace cache (`409 REFRESH_IN_PROGRESS` / fresh AT); `__Host-vnt_d` device binding for members, strict IP for admins; direct PG admin revocation; HMAC-SHA256 peppered `otp_challenges` & `activation_codes`; `/legacy-setup` keyed strictly on `member_code` with zero oracle + duplicate-contact quarantine + Turnstile; `7-step` `#code=` impersonation handoff → non-renewable `__Host-vnt_m_imp` default-deny read-only.
- [ ] **BSC Custody:** Zero private keys on VPS (BIP-44 `xpub` static deposit addresses + Safe Multisig `2-of-3`/`3-of-5` payouts); exact `18`-decimal `BigInt`/`NUMERIC(78,0)` math; burn/contract rejection; `>= 2` direct JSON-RPC 2.0 `'finalized'` quorum.
- [ ] **Host Firewall (UFW):** Pure `ufw` baseline (`infra/scripts/firewall-ufw.sh`): default deny incoming, allow `22/tcp` (key-only + Fail2ban), `80/tcp`, `443/tcp`, `443/udp`; all data and app daemons bound to loopback.
- [ ] **Route-Scoped Body Limits:** `1 MB` default; `8 MB` on `/api/v1/member/deposits/manual` (5 MB slip + multipart overhead; zero member KYC upload!); `4 MB` on `/api/v1/admin/popups` (2 MB image + multipart overhead).

### 8.2 Financial Integrity Controls
- [ ] Append-only `ledger_transactions` & `ledger_entries`, `BEFORE UPDATE/DELETE/TRUNCATE` triggers (`SET search_path = pg_catalog, pg_temp`), `BEFORE INSERT` `tx_xid` enforcement, composite currency FKs (incl. `reverses_tx_id`/`adjustment_of_tx_id` `<> id`), deferred unbounded-`NUMERIC` zero-sum trigger, `SECURITY DEFINER post_ledger_tx()` + `ensure_member_wallet()` (`REVOKE CREATE ON SCHEMA public`), `TEXT` SHA-256 `request_hash` (`409`), fast-path `SELECT`, `40001` RR/SER guard, net-delta credit-before-debit check.
- [ ] Strict global lock hierarchy: (1) ascending `member_working` advisory lock → (2) ascending `subscriptions FOR UPDATE` → (3) `post_ledger_tx` ascending `ledger_accounts`. Zero caller-side `ledger_accounts FOR UPDATE`.
- [ ] `tx_xid < pg_snapshot_xmin(pg_current_snapshot())` GL watermarks (`idx_ledger_tx_ccy_xid`); `credit = 0` sub-micro-unit ROI skip; `leg_volume_events` single-writer micro-batch rollup (`200–500`/tx) + Salary unprocessed gate.
- [ ] Safe Multisig `UNIQUE(chain_id, payout_tx_hash, payout_log_index)`, frozen payout columns trigger, canonical raw-wei TOTP digest, member-bound OTP-verified destination.
- [ ] Zero-eval XLSX writer / sanitized CSV (escaping `= + - @ \t \r \n`, leading whitespace, full-width `＝＋－＠`, `6dp` string formatting) + pure programmatic `PDFKit`.

### 8.3 Observability, Health & Alerts
- **Pino JSON Logging:** Automated redaction strips passwords, txn passwords, OTPs, TOTP secrets, recovery codes, handoff codes, tokens, cookies, API keys, KYC payloads, and `format filter` redacts sensitive URI tokens in Caddy logs.
- **Health Endpoints (No Deploy Deadlock!):**
  - `api` `GET /readyz`: PG `SELECT 1` + `redis-queue` `PING` + `redis-cache` `PING` (**worker heartbeat intentionally EXCLUDED!**).
  - `worker` `GET 0.0.0.0:4001/readyz`: PG + `redis-queue` + internal loop liveness.
  - `web` `GET /api/healthz`: Next.js standalone liveness.
- **Metrics (`/metrics`):** Internal-only Prometheus scrape (`ledger_tx_posted_total`, `reconciliation_drift_count`, `argon2_login_wait_ms`, `argon2_txn_wait_ms`, `outbox_unpublished_lag`, `bsc_finalized_lag_blocks`, `leg_events_unprocessed_count`, `bullmq_jobs_failed_total`).

| Alert Condition | Severity | Response |
| :--- | :--- | :--- |
| `reconciliation_drift_count > 0` or orphan/unbalanced tx | **P0 Critical** | Halt Safe Multisig export queue; page Super Admin + Finance Ops. |
| Missing hourly backup heartbeat (`> 2h` Day 1) or WAL lag (`> 10m` Day 30) | **P0 Critical** | External dead-man's switch (Healthchecks.io / Better Stack) pages on-call. |
| Legacy `admin_receiver_addresses` mutation or BSC RPC quorum divergence | **P0 Critical** | Pause auto-deposit crediting until quorum consensus resumes. |
| `leg_events_unprocessed_count > 0` at Salary run or `outbox_unpublished_lag > 60s` | **P1 High** | Inspect single-writer rollup worker & queue; rerun safely. |
| Admin refresh-reuse IP mismatch or login-semaphore saturation | **P1 High** | Inspect `audit_logs`, verify VPN/CIDR allowlist, rotate credentials. |

---

## 9. Production Native Bare-Metal Linux Deployment (`systemd` + Caddy 2 + PostgreSQL 16 + Redis 8.2 + UFW — ZERO Docker)

> **Single Standardized Path:** **100% Native Bare-Metal Linux** on **Ubuntu 24.04 LTS / Debian 12** — **zero Docker** in development, CI, or production.  
> **Host Bootstrap:** Run `sudo bash infra/scripts/install-linux-deps.sh` to install Node.js 24 LTS, `pnpm 10`, PostgreSQL 16, Redis `>= 8.2`, Caddy 2, `age`, `rclone`, and `ufw`, apply `vm.overcommit_memory = 1` in `/etc/sysctl.d/99-vantora.conf`, create the unprivileged `vantora` system user, provision `/etc/vantora` (`0750`) and `/var/lib/vantora/uploads/{slips,popups,kyc}`, and install the `systemd` unit files.  
> **Loopback-Only Isolation:** Only Caddy binds public ports `80/tcp`, `443/tcp`, and `443/udp`. PostgreSQL (`5432`), Redis (`6379`/`6380`), Web (`3000`), API (`4000`), Worker health (`4001`), and Caddy admin (`2019`) bind strictly to `127.0.0.1`.  
> **CI Validation Gates:** `.github/workflows/ci.yml` runs pure `ubuntu-latest` native jobs — zero Docker services or containers — validating workspace builds, native PostgreSQL 16 migrate/seed/ledger/API tests, and native `caddy validate` + `caddy adapt --pretty`.

### 9.1 `infra/caddy/Caddyfile` (`route { ... }`, `127.0.0.1` Upstreams & `ops.*` Isolation)

> **`ADMIN_ALLOWED_CIDRS` Note:** Caddy `remote_ip` expects a **space-separated, non-empty list of CIDRs** (e.g. `ADMIN_ALLOWED_CIDRS="203.0.113.10/32 10.8.0.0/24"` — never comma-separated and never empty!).  
> Both site blocks wrap directives inside **`route { ... }`**, overwrite `X-Forwarded-Host {host}` and `X-Real-IP {remote_host}`, strip `X-Middleware-Subrequest`, and redact `token`, `code`, `otp`, `ref`, `Cookie`, and `Authorization` in access logs via `format filter`.

- **Member Portal (`{$APP_DOMAIN}`):**
  - Blocks `/(admin|console)(/|$)`, `/api/v1/admin/*`, and `/metrics` with `404`.
  - `/api/v1/member/deposits/manual`: `max_size 8MB` (5 MB slip + multipart overhead) → `127.0.0.1:4000`.
  - `/api/v1/*`: `encode zstd gzip`, `max_size 1MB` → `127.0.0.1:4000`.
  - Default `handle`: `encode zstd gzip`, `max_size 1MB` → `127.0.0.1:3000`.
- **Isolated Admin Console (`{$ADMIN_DOMAIN}`):**
  - First directive inside `route`: `@not_allowed not remote_ip {$ADMIN_ALLOWED_CIDRS}` → `respond @not_allowed 404`.
  - `/api/v1/admin/popups`: `max_size 4MB` (2 MB popup image + multipart overhead) → `127.0.0.1:4000`.
  - `/api/v1/admin/*`: `encode zstd gzip`, `max_size 1MB` → `127.0.0.1:4000`.
  - Default `handle`: `encode zstd gzip`, `max_size 1MB` → `127.0.0.1:3000`.

*(Authoritative source file: [`infra/caddy/Caddyfile`](../infra/caddy/Caddyfile).)*

### 9.2 Native `systemd` Units & Split Loopback Redis Instances

| Service / Unit | Bind / Port | Env File (`/etc/vantora/`) | Hardening & Notes |
| :--- | :--- | :--- | :--- |
| **`vantora-api.service`** | `127.0.0.1:4000` | `api.env` | `User=vantora`, `ExecStart=/usr/bin/node /opt/vantora/apps/api/dist/server.js`, `Restart=on-failure`, `NoNewPrivileges=true`, `ProtectSystem=strict`, `ReadWritePaths=/var/lib/vantora/uploads /tmp`, `LimitNOFILE=65536`. |
| **`vantora-worker.service`** | `127.0.0.1:4001/readyz` | `worker.env` | `User=vantora`, `ExecStart=/usr/bin/node /opt/vantora/apps/api/dist/worker.js`, same hardening, `TimeoutStopSec=50s`. |
| **`vantora-web.service`** | `127.0.0.1:3000` | `web.env` *(zero DB/JWT/crypto secrets!)* | `User=vantora`, `WorkingDirectory=/opt/vantora/apps/web/.next/standalone/apps/web`, `HOSTNAME=127.0.0.1`, `PORT=3000`, `ExecStart=/usr/bin/node server.js`, `NoNewPrivileges=true`, `ProtectSystem=strict`. |
| **`postgresql.service`** | `127.0.0.1:5432` | Bootstrapped via `packages/db/init/00-roles.sh` | Least-privilege roles (`vantora_migrator`, `vantora_app`, `vantora_recon`); `listen_addresses = '127.0.0.1'`. |
| **`redis-vantora-queue`** | `127.0.0.1:6379` (`::1`) | `infra/redis/redis-queue.conf.example` | `maxmemory 384mb`, `maxmemory-policy noeviction`, `appendonly yes`, `appendfsync everysec`, `user health ... -@all +ping`, `redis:redis 0400`. |
| **`redis-vantora-cache`** | `127.0.0.1:6380` (`::1`) | `infra/redis/redis-cache.conf.example` | `maxmemory 192mb`, `maxmemory-policy allkeys-lru`, `save ""`, `appendonly no`, `user health ... -@all +ping`, `user default ... -@scripting -eval -evalsha`. |
| **`caddy.service`** | `80/tcp`, `443/tcp`, `443/udp`, admin `127.0.0.1:2019` | `caddy.env` | Auto ACME TLS, HTTP/1–3, `route {}`, filtered JSON logs under `/var/log/caddy`. |

### 9.3 Pure UFW Firewall, Deploy & Backup / Native Restore Drills

1. **Pure UFW Firewall (`infra/scripts/firewall-ufw.sh`):** Sets `ufw default deny incoming`, `ufw default allow outgoing`, permits `22/tcp` (pair with key-only SSH + Fail2ban), `80/tcp`, `443/tcp`, and `443/udp`, and enables UFW.
2. **Native Deploy Sequence (`infra/scripts/deploy.sh`):**
   1. Pre-deploy encrypted backup via `backup-db.sh`.
   2. Record previous `HEAD` SHA in `/var/lib/vantora/last-good-deploy.env`.
   3. `git pull --ff-only`.
   4. `pnpm install --frozen-lockfile`.
   5. Build `@vantora/shared`, `@vantora/db` (`--if-present`), `@vantora/api`, and `@vantora/web`.
   6. Copy Next.js standalone `.next/static` and `public` assets into `apps/web/.next/standalone/apps/web` and `chown` to `vantora:vantora`.
   7. Load `DATABASE_MIGRATOR_URL` from `/etc/vantora/migrator.env` and run `pnpm db:migrate`.
   8. `systemctl restart vantora-worker vantora-api vantora-web`.
   9. Validate `/etc/caddy/Caddyfile` (with `/etc/vantora/caddy.env`) and run `systemctl reload caddy`.
   10. Smoke-check `http://127.0.0.1:4000/healthz`, `/readyz`, `http://127.0.0.1:4001/readyz`, and `http://127.0.0.1:3000/api/healthz`.
3. **Day-1 Hourly Offsite Backups (`infra/scripts/backup-db.sh`, `RPO <= 1h`):** Sources `/etc/vantora/backup.env` (validates `POSTGRES_USER`, `POSTGRES_DB`, `OFFSITE_BUCKET`, `AGE_RECIPIENT`), runs native `pg_dump -Fc --no-owner --no-privileges`, verifies TOC with `pg_restore --list`, encrypts with `age`, computes `sha256sum`, uploads via `rclone copyto` to Backblaze B2 Object Lock (hourly/daily/weekly/monthly + rolling `latest.dump.age`), and pings `BACKUP_DEADMAN_PING_URL`. For `RPO <= 5m` WAL PITR, install native `pgbackrest` alongside PostgreSQL 16 and enable `archive_mode = on`.
4. **Native Restore Drill (`infra/scripts/restore-drill.sh`):** Downloads `latest.dump.age`, verifies SHA-256, decrypts with `age`, creates a temporary loopback database `vantora_restore_drill` (auto-dropped via `EXIT` trap; never touches production!), restores via `pg_restore --exit-on-error`, and asserts zero orphan/unbalanced transactions (`LEFT JOIN`) and zero `cached_balance` drift.

### 9.4 Realistic Bare-Metal Linux VPS Sizing & Verified FinOps Estimate

| Stage | Topology | vCPU / RAM / Storage | Est. Monthly Cost (USD) |
| :--- | :--- | :--- | :--- |
| **Lean Launch (Minimum)** | Single VPS (Hetzner CPX31/CAX31 class; native `systemd` + Caddy 2 + PG 16 + 2×Redis) + Backblaze B2 Object Lock | **4 vCPU / 8 GB RAM / 120–160 GB NVMe** | **`~$11–$24/mo`** VPS/B2 *+ BSC RPC (`$0–$49/mo` NodeReal/QuickNode) + SMTP (`$0–$20/mo`)* |
| **Growth / Day-30 Hardened** | Dedicated VPS + native `pgBackRest` PITR (`RPO <= 5m`) + commercial dual BSC RPC | **6–8 vCPU / 16 GB RAM / 240 GB NVMe** | **`~$32–$54/mo`** VPS/B2 *+ dual BSC RPC + SMTP* |
| **Scale / HA** | LB → blue/green `web`/`api`, dedicated `worker`, PG Primary + Standby + PgBouncer, Managed Redis | **12+ vCPU replicated** | Custom HA sizing |

---

## 10. Ajaraa Functional Parity Baseline & Phased Roadmap

### 10.1 Verified Ajaraa Parity Matrix (`v3.0` Gold Master)

| Domain Area | Verified Live Ajaraa Requirement | Exact Vantora `v3.0` Implementation |
| :--- | :--- | :--- |
| **User Scale & Codes** | `5,331` users, legacy codes (`MFX...`) | Migrated preserve **`MFX...`** verbatim; new signups **`VNT` + digits** (`vnt_member_seq`). |
| **Genealogy** | Hybrid Binary Placement (`LEFT`/`RIGHT`) + Sponsor Unilevel | Pure binary adjacency (`placement_id`, `position_leg`) + covering index + bounded `sponsor_closure` (`<=20`) + optional `sponsor_path` GiST (`nlevel <= 400`) + single-writer micro-batch `leg_volume_events`. |
| **Dual Wallets** | Fund + Working (+ escrow) | `member_fund`, `member_working`, `member_locked_escrow` via `ensure_member_wallet(...)` + `post_ledger_tx(...)`. |
| **Configurable Rules** | `7%` day-11 ROI, `2%` `30:70` Salary (`$2k→$40`, `$5k→$100`), level %, fees, cap | 100% DB-driven (`system_settings`, `plans`, `level_income_rules`, `salary_slabs`), pre-seeded w/ Ajaraa defaults, Maker-Checker audited. |
| **Topups** | `Investment` (`min $100 step $100`) & `Zero` (`>= $0`), cross-member activation, pending lock | `topups` + `subscriptions` + `plans.activation_fee_amount` + partial `UNIQUE(beneficiary_user_id) WHERE status='pending'`. |
| **Auto Deposits** | BEP20 USDT, 8-state enum, `10-min` expiry | **BIP-44 `xpub` static EOA (`deposit_addresses`)**, `18`-dp `NUMERIC(78,0)` BEP20 USDT, `>=2` RPC `'finalized'` quorum, **`onchain_transfer_events`**, exact 8 states (`created\|opened\|tx_submitted\|confirmed\|credited\|failed\|expired\|rejected`). |
| **Manual Deposits** | Min `$100` step `$10`, slip upload | `manual_fund_requests` + envelope-encrypted S3/R2 proxy + Maker-Checker. |
| **Dual P2P** | Fund P2P (Txn Pwd) & Income P2P (Email OTP + `5m` cooldown) | Separate Argon2id semaphores + lockout; peppered `otp_challenges`; ascending `member_working` advisory locks. |
| **Withdrawals** | Escrow + approval + BEP20 payout | **Safe Multisig (`2-of-3`/`3-of-5`, `MultiSend`)**, OTP-bound `member_payout_addresses` (`48h` cooldown), `0%` default fee, frozen columns, `UNIQUE(chain_id, payout_tx_hash, payout_log_index)`. |
| **ROI Compounding** | `5-day` window; hidden/blocked on same-month withdrawal | `roi_compounding_requests`, UTC `period_month`, `member_working` advisory lock. |
| **KYC** | Admin `view_profile` review (`PAN`/`Aadhar Front`/`Aadhar Back`) | **Member-side upload explicitly skipped**; Admin streaming review panel retained (`kyc_submissions.status`). |
| **Comms & Impersonation** | 1-to-1 escaped chat (`2000-char`), broadcasts, `2MB 600×450` popups, `Login as User` | `support_messages`, `admin_broadcasts`, `sharp.block` popups, **`7-step` `#code=` fragment handoff** → non-renewable `__Host-vnt_m_imp` read-only. |
| **Exports** | Excel & PDF exports | Zero-eval XLSX writer / sanitized CSV (full-width & whitespace formula defense, `6dp` strings) + pure programmatic **`PDFKit`**. |

### 10.2 Delivery Phases

| Phase | Deliverable | Exit Gate |
| :--- | :--- | :--- |
| **Phase 1 — Foundation** | Monorepo (`pnpm`), `apps/web/src/components/ui/` + `globals.css` (dark/light), `packages/db` (`00-roles.sh`, hardened §6.3 SQL, `ensure_member_wallet`, `leg_volume_events`, `deposit_addresses`, `onchain_transfer_events`), `auth` (dual Argon2id semaphores, HMAC OTP, direct PG admin revocation), CI SHA builds + `caddy adapt --pretty`. | DB trigger & concurrency tests pass (incl. `42501`-free locking, AB-BA deadlock fuzz, `credit = 0` ROI, `40001` snapshot race, `409` hash mismatch, micro-batch rollup); `next 16.5.2` / CVE audit clean. |
| **Phase 2 — Member Portal** | `(auth)` + `(member)` screens in Obsidian & Champagne Gold (member KYC upload **skipped**), `VNT+digits` signup, BIP-44 static deposit view (8-state), Topups, Dual P2P, Safe-backed Withdrawals (OTP address bind), `5-day` Compounding, `d3-hierarchy` SVG binary tree, Chat, Settings. | Dark/light/mobile verified; zero raw hex in `*.{ts,tsx,js,jsx}`; `tabular-nums` audit clean. |
| **Phase 3 — Isolated Admin (`ops.*`)** | `(admin)/console/*` on `ops.{$APP_DOMAIN}` (`proxy.ts` + layout guard + Caddy `route{}`), Maker-Checker rule editors, Safe Multisig `MultiSend` batch exporter + on-chain settlement verifier, `view_profile` legacy KYC panel, `7-step` read-only impersonation, popups, zero-eval XLSX/`PDFKit` exports, Merkle checkpoints. | Dual control enforced; portal `404`s admin paths; impersonation strictly read-only; RPC quorum tests pass. |
| **Phase 4 — Migration & Cutover** | Local Admin Excel ETL (`5,331` users) + discrepancy report, Playwright E2E, `/legacy-setup` quarantine tests, Ubuntu 24.04 native `systemd` + Caddy 2 + UFW + hourly `age` DR + native `restore-drill.sh`, strongly-recommended pre-cutover DB dump check. | Discrepancies signed off (or resolved via DB dump); clean `restore-drill.sh` log; dead-man's switch green; `.local-migration/` absent from git. |

---

## 11. Legacy Data Migration (Admin Excel Export Reality) & Hardened Password Setup

### 11.1 Honest Data Source Scope: Admin Web Panel Exports Only

**Locked Fact:** Vantora currently has **Admin Web Panel access ONLY — NO direct MySQL/SSH database access** to the legacy Ajaraa host. All raw exports are staged exclusively in **`.local-migration/`** (strictly **gitignored** and excluded from production deploys!).

| Category | Status | Exact Details |
| :--- | :--- | :--- |
| **(a) Available via Official Admin Excel Exports** | **Confirmed** | `5,331` user profiles, `MFX...` codes, sponsor references, deposit logs, topup histories, withdrawal histories, and historical `roi_income` / `level_income` / `salary_income` rows. |
| **(b) Exact Structural Gaps vs Direct DB Dump** | **Known Gaps** | 1. **Binary placement pointers** (`placement_id` + `LEFT` / `RIGHT` leg assignment).<br>2. **P2P-adjusted exact wallet balances** (internal P2P transfers may leave sum-of-deposits minus sum-of-withdrawals differing from live wallet balance).<br>3. **Per-user `btc_add` BEP20 payout bindings** (missing or incomplete in summary exports). |
| **(c) Pragmatic Dev + Pre-Cutover Strategy** | **Required Gate** | Use Excel exports for **local-dev seeding & full UI/workflow QA**, emitting a mandatory **Reconciliation Discrepancy Report** (`reconcile.ts`) flagging every missing binary leg, balance delta, and missing `btc_add`. During `/legacy-setup`, allow **optional BEP20 payout address re-bind via Email OTP** (`48h` cooldown applies). **Before live financial cutover, strongly obtain a one-time read-only MySQL DB dump** (or signed balance-sheet attestation) so live binary legs and exact opening balances match `0.000000` drift! |

### 11.2 Idempotent ETL Sequence (`packages/db/src/migrate-legacy/`)

1. **`01-users.ts`:** Load `5,331` users preserving **`MFX...` verbatim** in both `member_code` and `legacy_user_code`. Flag malformed/duplicate emails or phones with **`contact_issue_flag = true`** and `is_email_verified = false` (global `UNIQUE(email)` is dropped so duplicates import cleanly without failing!). Hard-set `must_reset_password = true`, **`password_hash = NULL`**, `transaction_password_hash = NULL`, `status = 'pending_setup'`.
2. **`02-network.ts`:** Import sponsor hierarchy (`sponsor_id`, `sponsor_path` with `nlevel <= 400`, bounded `sponsor_closure` `depth <= 20`). Populate binary `(placement_id, position_leg)` strictly where verified source pointers exist; any missing legs from Excel-only exports are written to `discrepancy_report.json` (never silently guessed in production!).
3. **`03-history.ts`:** Import historical `topups` / `subscriptions`, deposits, `withdrawal_requests`, and `income_records` (`completed`/`laps`), plus legacy `kyc_submissions` references if present.
4. **`04-opening-balances.ts`:** Post verified opening balances via `ensure_member_wallet(...)` + `post_ledger_tx(...)` against 32-shard `sys_migration_opening` (`mig:opening:{legacy_user_code}:{wallet_type}`). Re-runs hit the fast-path `SELECT` cleanly (`applied = false`).
5. **`05-deposit-addresses.ts`:** Pre-derive unique static BIP-44 `deposit_addresses` from offline `xpub` for all active members.

### 11.3 Reconciliation Gate (`reconcile.ts`)

1. **Exact Financial Parity (or Signed Discrepancy Waiver):** Compare `SUM(migrated member_fund / member_working / member_locked_escrow)` against source totals; flag every P2P-gap account in `discrepancy_report.json`.
2. **Genealogy Parity:** Zero orphaned sponsors/placements, zero cycles, zero duplicate `(placement_id, position_leg)`, `total users == 5,331`, `Left + Right == Active + Inactive` on verified dump.
3. **Ledger Invariant Proof:** Zero unbalanced/orphan transactions; `100%` `member_*` `cached_balance` parity.

### 11.4 Hardened `/legacy-setup` One-Time Password Reset

Every migrated member (`must_reset_password = true`, `password_hash IS NULL`) must complete one of two hardened paths:

1. **Path A — Email-First Verified OTP (`otp_challenges` + `password_setup_tokens`):**
   - Keyed **strictly on `member_code` (`MFX...`)** — **ZERO masked email/phone oracle** (always returns generic `200`, never hints whether an account exists or reveals `a***@g***.com`!).
   - **Duplicate-Contact Quarantine (Blocks MLM Upline Takeover!):** Any account sharing an email/phone with another legacy account (`contact_issue_flag = true` or duplicate count `> 1`) is **automatically quarantined from Path A** and routed silently to Admin Path B!
   - Protected by **multi-key rate limits** (per `member_code`, per IP, per destination email, global circuit breaker) + **Turnstile/CAPTCHA**.
   - Peppered HMAC-SHA256 OTP (`attempts < 5` atomic pre-increment) yields a `15-min` single-use setup token to set fresh **Argon2id Login Password**, **Transaction Password**, optional **TOTP 2FA**, and **optional Email-OTP-verified BEP20 payout address re-bind**.
2. **Path B — Admin-Issued Single-Use `24h` Activation Code (`activation_codes`):**
   - Strictly for quarantined duplicate-contact or missing-contact accounts after out-of-band identity verification.
   - Stored solely as **HMAC-SHA256 peppered digest** (`code_hmac`) with **`attempts <= 5`**, single-use, `24h` TTL, bound to one `user_id`, audited in `audit_logs`.
3. **Strict Prohibition:** Unverified `MFX...`-only password resets remain strictly forbidden.

---

## 12. Change Log & Unbiased Review Resolution Table

### 12.1 `v2.0 → v3.0` Deep-Review Resolution (All 5 Audits + Locked User Decisions)

| Audit / ID | Severity | Defect Exposed in `v2.0` | Resolution in `v3.0` Gold Master | Section(s) |
| :--- | :--- | :--- | :--- | :--- |
| **Locked-1..5** | **Decision** | Open questions on Admin hosting, Member IDs, Member KYC upload, Plan/Commission mutability, and legacy MySQL availability. | Locked: **`ops.{$APP_DOMAIN}`**; new **`VNT`+digits** / migrated **`MFX...` verbatim**; member KYC upload **explicitly skipped** (Admin `view_profile` `PAN`/`Aadhar` retained); **100% Admin-configurable** Maker-Checker rule tables seeded w/ Ajaraa defaults; honest **Admin Excel-only** §11 w/ gaps & pre-cutover DB dump recommendation. | §1, §4.2, §5.2, §6.2, §10, §11 |
| **CVE-Stack** | **P0/P1** | Next.js 15 (EOL Jan 2027), Node 22 (EOL Apr 2027), React <19.2.4 (React2Shell), Fastify <5.12.10, Drizzle <0.45.2, PG <16.16, Redis 7 (RediShell), `exceljs <= 4.4.0`, unpinned `sharp`/Argon2/Caddy/Tailwind. | Pinned **Next.js `>=16.5.2`** (`proxy.ts` + layout `Host` guard), **React `>=19.2.4`**, **Node `24-slim`**, **Fastify `>=5.12.10`** (`requestTimeout`, locked `trustProxy`, Zod `v4.2+`), **Drizzle `>=0.45.2`**, **PG `16.16-bookworm`**, **Redis `>=8.2.2`** (`-eval -evalsha` on cache), **`@node-rs/argon2 >=2.2.2`** (2 semaphores), **`sharp >=0.35.0`** (`sharp.block`), **Caddy `>=2.11.9`**, **Tailwind `>=4.3.5`**, zero-eval XLSX writer + **`PDFKit`**. | §1, §3, §4, §5, §8, §9 |
| **PG `F-01`/`F-04`** | **P0** | Caller-side `ledger_accounts FOR UPDATE` crashes with `42501` (`vantora_app` lacks `UPDATE`); AB-BA deadlock risk. | Eliminated all caller-side `ledger_accounts FOR UPDATE`. Established **1 global lock hierarchy**: (1) asc `member_working` advisory lock → (2) asc `subscriptions FOR UPDATE` → (3) `post_ledger_tx` asc `ledger_accounts`. | §5.2.5, §5.2.6, §6.3, §7.1 |
| **PG `F-02`/`F-03`** | **P0** | `placement_path` `ltree` GiST crashes 8,191-byte limit (~depth 505/1,021); invalid PG16 GiST `siglen` clause syntax. | **Dropped `placement_path` completely**; pure binary adjacency + covering index; valid PG16 **`USING GIST (sponsor_path gist_ltree_ops (siglen = 64))`** + `CHECK (nlevel(sponsor_path) <= 400)`. | §5.2.3, §6.2, §6.3 |
| **PG `F-09`** | **P1** | Unspecified `leg_volume_events` rollup schema risked root-node convoy and unguarded Salary runs. | Added full `leg_volume_events` DDL + **single-writer (`concurrency: 1`) `200–500` events/tx** `WITH RECURSIVE` `GROUP BY` batch rollup + `first_activation` dedup + unprocessed-events Salary gate. | §5.2.3, §6.3, §7.2 |
| **PG `F-05..16`** | **P1/P2** | Missing `pg_temp` search_path; `REVOKE CREATE` gap; RR/SER conflict invisibility; XID burn on replays; no sync 6dp/net-delta check; direct `ledger_accounts INSERT`; missing composite reversal FKs; spoofable `tx_xid`; `CHAR(64)`; redundant index; `posted_at - 5m` watermark; `credit = 0` crash. | Fixed ALL in §6.3 SQL: `search_path` + `REVOKE CREATE`; fast-path `SELECT` + `40001` snapshot guard; sync unbounded-`NUMERIC` `trunc(x,6)` + net-delta credit-before-debit; `ensure_member_wallet(...)`; `owner_type='system' => allow_overdraft=true`; composite currency FKs (`<> id`); `BEFORE INSERT` `tx_xid` trigger; `TEXT` `request_hash`; dropped `idx_ledger_entries_acct_seq`; `tx_xid < pg_snapshot_xmin(pg_current_snapshot())` + `idx_ledger_tx_ccy_xid`; `credit = 0` ROI skip + replay-first check. | §5.2.5–6, §6.3, §7.1 |
| **BSC `W3-P0-1..3`** | **P0** | Shared receiver address collision/front-running; unspecified `18`-dp BSC USDT math/BscScan reliance; VPS hot payout key risk; drifting deposit enum. | **BIP-44 `xpub` static EOA per user (`deposit_addresses`)**; exact USDT `0x55d3...7955`, `chain_id=56`, `18`-dp `NUMERIC(78,0)` `BigInt`, burn/contract rejection, `>=2` direct JSON-RPC 2.0 `'finalized'` quorum (`0.45s` blocks); **`onchain_transfer_events`** + **`bsc_scanner_cursors`**; **Phase 1 Safe Multisig `2-of-3`/`3-of-5`** (`UNIQUE(chain_id, payout_tx_hash, payout_log_index)`, raw-wei TOTP digest); canonical 8-state enum (`created\|opened\|tx_submitted\|confirmed\|credited\|failed\|expired\|rejected`). | §1, §5.2.7, §6.2, §7.2 |
| **SEC `72434b39`** | **P0/P1** | Legacy duplicate emails broke `UNIQUE(email)`; masked oracle & upline takeover on `/legacy-setup`; unsalted OTP/codes; missing tables; loose constraints; impersonation mutation risk; plaintext refresh grace; missing `COOKIE_SECURE` assert. | Dropped global `UNIQUE(email)`, added contact CHECK/flags/lockout/`must_reset_password` CHECK; hardened `/legacy-setup` (strict `member_code`, zero oracle, duplicate quarantine, Turnstile); added `otp_challenges`, `member_payout_addresses`, `admin_recovery_codes`; fixed `topups`/`usdt_deposit_intents`/`income_transfers`/frozen `withdrawal_requests` triggers; `7-step` `#code=` handoff → non-renewable `__Host-vnt_m_imp` default-deny read-only; no plaintext grace (`409`); `__Host-vnt_d` device cookie vs strict admin IP; `COOKIE_SECURE=true` startup assert. | §4.2–4.3, §5.2.1–2, §6.2, §11.4 |
| **SRE `09922fdc`** | **P0/P1** | Caddy `sortRoutes` bypasses, missing `www.` redirect/URI redaction, noisy `health_uri`; 7 Compose boot crashes (invalid Redis health ACL category prefix, CLI password, unmounted `00-roles.sql`, missing `pgbackrest`/wal script, `api` `/readyz` worker deadlock, `redis-cache` revocation/locks, unbalanced 8 GB caps); unverified `restore-drill.sh`. | Wrapped both Caddy blocks in **`route { ... }`**, `www.` redirect, `format filter`, `header_up -X-Middleware-Subrequest`, CI `caddy adapt --pretty`, removed `health_uri`; fixed all 7 Compose crashes (`chown 999:999 0400`, `+ping`, `REDISCLI_AUTH`, explicit `maxmemory`, direct PG admin revocation, `redis-queue` locks, removed worker heartbeat from `api` `/readyz`, `00-roles.sh`, `migrator` ops profile, **`6,016 MiB`** sum, `pg_isready && SELECT 1`, `start_period: 30s`, Caddy `NET_BIND_SERVICE` + `/run`, sized `web` tmpfs); Day-1 hourly `age` (`RPO<=1h`) + **`postgres.Dockerfile`** (`pgBackRest`, `RPO<=5m`); `DOCKER-USER` conntrack; isolated throwaway `restore-drill.sh`; FinOps table. | §2, §5.2.1, §8.3, §9.1–9.5 |

### 12.2 Prior `v1.0 → v2.0` Foundation Summary (Retained)

Resolved original `v1.0` defects: double-entry append-only baseline (`P0-1`), 32-way `sys_*` sharding (`P0-2`), UUIDv7 + `ROUND_DOWN` + `accrual_remainder` (`P0-3`), dropped placement closure (`P0-4`), routable `(admin)/console/*` + cookie isolation (`P0-5`), `bookworm`/`slim` CI-built Compose stack (`P0-6`), removed `packages/ui` + 3-queue BullMQ + `SKIP LOCKED` outbox (`P1-1`), Merkle `audit_checkpoints` + SSR theme cookie (`P1-2`), and Ajaraa domain alignment (`P1-3`).

---

*Maintained as the authoritative `v3.0 (Deep-Reviewed Production Gold Master)` architecture baseline for Vantora Asset Management. Any deviation from append-only double-entry accounting, the global lock hierarchy, `ops.{$APP_DOMAIN}` isolation, zero-VPS-key BSC custody, `.local-migration/` PII exclusion, or verified one-time legacy password setup requires explicit architectural sign-off and a new document revision.*
