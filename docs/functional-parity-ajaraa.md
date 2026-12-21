# Vantora Asset Management — Ajaraa Functional Parity Specification

> **Document Status:** **`v2.0` (Decisions-Locked & Deep-Review Harmonized)** — Supersedes `v1.0` Baseline  
> **Audit Source:** Verified read-only browser inspection of `ajaraa.com` Member Portal (`/Dashboard`) and Admin Portal (`/xp4r9kc2k7q8`).  
> **Privacy Guarantee:** **100% PII-free.** Contains zero real member names, emails, phone numbers, member IDs, wallet addresses, transaction hashes, IP addresses, or uploaded documents. Legacy and new identifiers appear solely as structural placeholders (`<uid>`, `MFX<digits>`, `VNT<digits>`, `0x...`, `YYYY-MM-DD`).  
> **Companion Documents:**  
> - [design-system.md](./design-system.md) (`v1.2`) — Authoritative Vantora Obsidian & Champagne Gold design system, semantic tokens, typography, and 11 component blueprints.  
> - [architecture.md](./architecture.md) (`v3.0`) — Full-stack system topology, append-only PostgreSQL 16 double-entry ledger, BullMQ commission engine, isolated `ops.yourdomain.com` Admin Console, BIP-44 `xpub` deposits, Safe Multisig payouts, and Linux deployment blueprint.  
> - [AGENTS.md](../AGENTS.md) — Permanent workspace engineering, token-only, logo, responsive, and financial-integrity guardrails.

---

## 1. Parity Principle & Design Separation

**Objective:** Replicate **100% of Ajaraa's verified business workflows, data entities, calculation contracts, operational queues, and reporting capabilities** inside **Vantora Asset Management**, while rendering **100% of Member and Admin UI** through Vantora's institutional Obsidian & Champagne Gold design system ([design-system.md](./design-system.md) `v1.2`) and hardening every legacy security and accounting gap ([architecture.md](./architecture.md) `v3.0`).

### Non-Negotiable Rules
1. **Functional parity, zero visual cloning:** Do not reproduce Ajaraa's visual layout, CSS, spacing, sidebar icons, coral theme option, or third-party branding. Vantora implements Obsidian dark mode (default) and Warm Alabaster light mode (`[data-theme="light"]`) exclusively.
2. **Double-entry integrity behind identical workflows:** Where Ajaraa writes single-row balance/transaction mutations (e.g., legacy `brtransaction_binary`), Vantora preserves the exact user-facing business flow while recording balanced immutable `NUMERIC(20,6)` double-entry journals (`SUM(debit) == SUM(credit)`) exclusively through `SECURITY DEFINER post_ledger_tx(...)` with `request_hash` (`409` on payload mismatch), 32-way sharded `sys_*` accounts, `ROUND_DOWN` member truncation with `accrual_remainder NUMERIC(28,18)`, and deterministic idempotency keys per [architecture.md](./architecture.md) `v3.0` (`ledger-wallets` & PostgreSQL DDL).
3. **Admin-configurable DB commission engine (locked):** All backend-only business rules not directly visible on the legacy frontend are **locked to Admin-configurable DB tables & UI settings** (`plans`, `system_settings`, `salary_slabs`, `level_commission_rates`), pre-seeded with verified Ajaraa defaults and editable strictly via **Maker-Checker** dual control (Section 8.2).
4. **Hardened security parity:** Parity never reproduces legacy security defects. Vantora strictly enforces:
   - Isolated **`ops.yourdomain.com`** Admin subdomain (`(admin)/console/*`) with IP/VPN allowlisting, host-only `__Host-` cookies, mandatory TOTP 2FA, and `X-Middleware-Subrequest` stripping (CVE-2025-29927).
   - **Zero username-only reset** and **zero masked email/phone PII enumeration oracle** on legacy one-time password setup (Section 7.2).
   - **Unique BIP-44 `xpub`-derived static BEP20 deposit addresses per user** (zero VPS private keys; eliminates shared-address tx-hash theft) + **Safe Multisig (`MultiSend`)** Phase 1 payouts (Section 3.5 & 3.7).
   - Dedicated **Transaction Password** setup/change/reset UI with step-up Email OTP and **5-attempt lockout** (Section 3.6).
   - **Default-deny read-only impersonation** (`Login as User`) via 7-step `#code=` cross-subdomain handoff into `__Host-vnt_m_imp` (Section 3.8).
   - Magic-byte validated, envelope-encrypted private object storage with raster `sharp` re-encoding and `CSP: sandbox` PDF streaming proxy (Section 3.5).
   - Strictly HTML-escaped plain-text support chat (`<= 2,000` chars) and formula-injection-hardened streaming Excel/CSV + pure JS `PDFKit` exports (Section 3.8 & 4).

---

## 2. Observed Live Platform Scale & Migration Baseline

Snapshot recorded during the read-only audit of `/xp4r9kc2k7q8/dashboard` (no charts on the legacy overview; KPI summary strip only):

| Metric | Observed Live Value | Migration / Sizing & Locked Decision Note |
| :--- | ---: | :--- |
| **Total Users** | `5,331` | Migrated legacy IDs preserve **`MFX<digits>`** intact; **new Vantora signups use `VNT<digits>`** (Locked Decision #4) |
| **Active Users** | `2,049` | `38.4%` of total users |
| **Inactive Users** | `3,282` | `61.6%` of total users (`2,049 + 3,282 = 5,331`) |
| **Blocked Users** | `6` | Account flag subset (`status = 'Blocked'`); reconcile exact Active/Inactive partitioning in ETL discrepancy report |
| **Today Joining** | `8` | Snapshot-day registrations |
| **Approved Business Volume** | `$1,177,700.00` | Cumulative approved topup/business total |
| **Pending Manual Fund Requests** | `1` | Open queue item on `/xp4r9kc2k7q8/fund_requests` |
| **Pending Topup Requests** | `0` | Open queue item on `/xp4r9kc2k7q8/topups` |
| **Pending Withdrawals** | `8` | Open queue item on `/xp4r9kc2k7q8/withdrawals` |
| **Pending Automated USDT Fund Requests** | `0` | Checked on `/xp4r9kc2k7q8/usdt_fund_request_report` |
| **Level Income Ledger Rows** | `0` | Table renders headers cleanly; no historical payouts observed |
| **Observed Member KYC Route** | `404 Error` | `/Dashboard/kyc` does not exist on Ajaraa; **Member-side KYC upload UI is NOT built** in Vantora (Admin `view_profile` review kept for parity — Locked Decision #4) |

### Legacy Data Source: Admin Web Panel Only — Coverage & 3 Structural Gaps

**Locked Decision #1:** Migration operates on **Admin Web Panel access only** (no direct MySQL or SSH access).

- **What official Admin `Export Excel` reports cover:**
  - Member directory sheets (`registration_report`, `active_members`, `inactive_members`, `today_joining`): `User ID`, `Name`, `Sponsor`, `Mobile`, `Email`, `Joining`, `Total Topup`, and `Status`.
  - Financial & ledger report exports (`topups`, `fund_request_history`, `usdt_fund_request_report`, `direct_fund_credit`, `admin_create_withdrawal`, `withdrawals`, `withdrawal_history`, `roi_income`, `level_income`, `salary_income`, `roi_compounding_report`).
- **The 3 Structural Gaps vs. a Direct MySQL DB Dump** *(plus non-exportable auth secrets)*:
  1. **Binary placement links:** `placement_id` and `position_leg` (`LEFT` | `RIGHT`) are **omitted** from bulk Admin Excel member exports.
  2. **P2P-adjusted exact wallet balances:** Opening balances for both Fund Wallet and Withdrawal Balance / Working Wallet reflecting historical P2P transfers (alongside internal ledger references such as `brtransaction_binary`, `ADMIN_DIRECT` internal serials, `credited_brtransaction_srno`, `donate_through`, and exact `Blocked` membership partitioning) are **not exported** as a point-in-time balance snapshot in bulk member lists.
  3. **Per-user `btc_add` BEP20 withdrawal bindings:** Stored individually on each member's `view_profile` page and **absent** from bulk list exports.
  - *(Auth secrets excluded by design: legacy login password hashes and transaction password hashes are never exposed in Admin UI and are intentionally never migrated; all migrated accounts undergo mandatory fresh setup per Section 7.2.)*
- **Operational Handling & Cutover Recommendation:**
  - Our **local-dev ETL pipeline** (`.local-migration/`, strictly gitignored) ingests the official Admin `Export Excel` reports and emits a zero-PII **automated discrepancy report** quantifying every missing `placement_id`/`position_leg`, wallet balance reconciliation delta, and absent `btc_add` binding.
  - **Missing BEP20 bindings** are resolved directly by prompting every migrated member to **re-bind their USDT BEP20 address via Email OTP during one-time password setup** (Section 7.2).
  - **Strong Recommendation Before Live Financial Cutover:** Request a **one-time read-only legacy MySQL DB dump** (plus uploaded slip/KYC archive) prior to final production cutover so all 3 structural gaps close with exact `0.000000` zero-drift verification.

---

## 3. Core Business Logic & MLM Model

### 3.1 Hybrid Binary Placement Tree + Sponsor Unilevel Tracking

Harmonized strictly with [architecture.md](./architecture.md) `v3.0` (`network` module) — **two clean structures + one async monthly rollup (zero unbounded placement closure and zero `placement_path` `ltree`):**

1. **Pure Binary Adjacency (`network_nodes`):** Tracks `placement_id` and `position_leg` (`'left' | 'right' | 'none'`) with partial `UNIQUE (placement_id, position_leg) WHERE position_leg IN ('left', 'right')` and self-loop `CHECK` constraints (`sponsor_id <> user_id`, `placement_id <> user_id`). **No `placement_path` `ltree`** is maintained (eliminates deep skewed spillover `ltree` path-length/rewrite bloat). Binary subtree membership checks and ancestor/descendant traversals use bounded recursive CTEs on `placement_id`.
2. **Bounded Sponsor Unilevel Closure (`sponsor_closure`):** Strictly sponsor-only closure table capped at **`CHECK (depth BETWEEN 0 AND 20)`**. Powers `O(1)` Level Income override slicing (`depth 1..max_level_income_depth`, `<= 20`) and bounded sponsor downline queries without table explosion.
3. **Single-Writer Async Leg Volume Rollup (`leg_volume_events` → `member_leg_volume_monthly`):** Activated topups append idempotent `leg_volume_events` (`topup_id` dedup key) drained by a **single-writer async worker** into `member_leg_volume_monthly` (`PK(user_id, period_month)`). Eliminates root-node row lock contention during concurrent activations and powers Monthly Business + `30:70` Salary slab qualification in `O(1)`.

#### Public Onboarding (`/register?code=<uid>`)
- **Legacy path:** `/signup?code=<uid>` (Vantora also aliases `?ref=<uid>`).
- **New Member ID format (Locked Decision #4):** **`VNT<digits>`** for all new Vantora signups (migrated legacy `MFX<digits>` preserved intact).
- **Required fields:**
  - `sponsor_username` (pre-filled from `?code=<uid>` / `?ref=<uid>`)
  - `place` (`LEFT` | `RIGHT` binary placement leg selector)
  - `first_name`
  - `mobile_no`
  - `email`
  - `password` (legacy minimum: `6` chars; Vantora enforces strong password policy + Argon2id hashing under concurrency semaphore)
  - `confirm_password`
- **Login (`/login`, legacy `/signin`):** `User ID` (`VNT...` or `MFX...`) / email + `Password` (no CAPTCHA observed on legacy). Vantora adds multi-key IP + account rate limiting, brute-force backoff, generic non-enumerating errors, and mandatory intercept redirecting un-reset legacy accounts (`must_reset_password = true`) to `/legacy-setup`.
- **Referral sharing (Dashboard):** Single referral link `/register?code=<uid>` with quick-share actions: `Copy`, `Open`, `WhatsApp`, `Telegram`, `Facebook`, and `Email`.

#### Binary Placement Tree View (`/network/tree`, legacy `/Dashboard/tree_view`)
- Strict binary branching: **`LEFT` / `RIGHT` children only** (partial unique index `(placement_id, position_leg) WHERE position_leg IN ('left', 'right')`).
- Interactive SVG genealogy graph (styled strictly in Vantora semantic tokens — zero raw hex).
- `Visible Levels` selector: **`2`, `3`, `4`, `5`, or `6`** levels.
- Click-to-expand / click-to-collapse subtree nodes.
- Downline-scoped `Search User ID` — server verifies target node sits strictly inside the caller's binary subtree using a **recursive CTE upward walk on `placement_id`** (never `placement_path` `ltree` — zero cross-tree member leakage).

#### Sponsor Unilevel Tracking
- Every member tracks `sponsor_id` independently of binary placement (`placement_id`).
- **Direct Team** (`/network/direct`, legacy `/Dashboard/direct_team`): direct referrals where `sponsor_id = caller.id`.
- **Total Team** (`/network/downline`, legacy `/Dashboard/total_downline`): sponsor-tree descendants with calculated Sponsor `Level` sourced from **`sponsor_closure` (`depth 0..20`)** for levels `1..20` (and bounded recursive CTE read on `sponsor_id` if inspecting beyond depth 20).

#### Binary Partition Invariant (Mandatory Reconciliation Check)
On every member Dashboard Business Snapshot and in automated reconciliation jobs:
```text
Left Team + Right Team = Active IDs + Inactive IDs
```
Any drift between subtree team count totals and active/inactive status counts triggers a reconciliation alert.

---

### 3.2 Dual-Wallet Architecture

Vantora maps Ajaraa's two member wallets plus internal withdrawal escrow into isolated double-entry `ledger_accounts` (`owner_type = 'member'`, `account_class = 'liability'`, `normal_balance = 'credit'`, `allow_overdraft = false`, `NUMERIC(20,6)`) — harmonized directly with [architecture.md](./architecture.md) `v3.0` (`ledger-wallets`):

| Legacy Wallet Label | Canonical `WalletAccountType` | Credits (Inflows) | Debits (Outflows) |
| :--- | :--- | :--- | :--- |
| **Fund Wallet** | `member_fund` | Approved manual fund requests, credited BIP-44 `xpub` USDT BEP20 deposits, Admin Direct Fund Credits (`ADMIN_DIRECT`), incoming Fund Wallet P2P transfers | Member Activation/Topup purchases (self or cross-member), first-topup activation fee, outgoing Fund Wallet P2P transfers |
| **Withdrawal Balance / Working Wallet** | `member_working` | Credited ROI Income, Level Income, Salary Income, incoming Income/Working P2P transfers, reversal credits from rejected/cancelled withdrawals | Withdrawal escrow holds (`DR member_working -> CR member_locked_escrow`), outgoing Income/Working P2P transfers, Admin-created withdrawals, ROI compounding allocations |
| *(Internal Escrow Hold)* | `member_locked_escrow` | Pending withdrawal hold on request submit | Settlement payout (`CR sys_gateway_clearing_shard` + `CR sys_fee_revenue_shard`) or reject/cancel release (`CR member_working`) |

- Header persists compact live balance chips for both **Fund Wallet** and **Withdrawal Balance** (`tabular-nums`, `2 dp` summary with exact `6 dp` tooltip/detail view per [design-system.md](./design-system.md) `v1.2`).
- **System Counter-Legs (32-way sharded, `allow_overdraft = true`):** `sys_gateway_clearing`, `sys_yield_reserve`, `sys_commission_pool`, `sys_fee_revenue`, `sys_rounding_dust`, and `sys_migration_opening` — zero write convoy, watermarked asynchronous GL snapshots.

---

### 3.3 Income Streams (3) & ROI Compounding

All three income ledgers share the status enum **`Completed` | `LAPS`** (DB: `'completed' | 'laps'`) and provide `?export=excel` and `?export=pdf` plus status filtering.

> **Locked Decision #2 — Admin-Configurable DB Rules:** Every commission rate, schedule parameter, level table, slab ladder, fee, cap, and compounding policy below resides in **Admin-configurable PostgreSQL tables & UI settings** (`/console/commissions/rules`), pre-seeded with verified Ajaraa defaults and editable strictly via **Maker-Checker** dual control (`checker_admin_id <> maker_admin_id`).

#### A. ROI Income
- **Member columns:** `Date ↓`, `Type`, `Amount`, `Remark`, `Status`.
- **Admin columns:** `Date ↓`, `Name`, `User ID`, `Amount`, `Remark`, `Status` (supports `?filter[username]=<uid>`).
- **Pre-seeded Ajaraa default:** **`7%` monthly ROI** on closing day **11th of each month at `00:00 UTC` (`05:30 IST`)**.
- **Observed remark pattern:** `ROI YYYY-MM-DD CLOSING 11 FIRST ROI YYYY-MM-DD...`
- **Observed sample payouts:** `$7.00`, `$42.00`, `$140.00` (`7%` on `$100`, `$600`, `$2,000` multiples).
- **DB Config & Precision:** Stored in `plans.yield_rate_bps` (`NUMERIC(12,6)`) + `system_settings` + immutable `subscriptions.plan_snapshot`. Credits truncate via **`ROUND_DOWN`** to `6 dp` with residual fraction carried in `subscriptions.accrual_remainder` (`NUMERIC(28,18)`). Tenure/maturity, `Zero` vs `Investment` eligibility, holiday rules, and `LAPS` triggers are Maker-Checker configurable.

#### B. Level Income
- **Member columns:** `Date ↓`, `From User ID`, `From User Name`, `Level`, `Amount`, `Remark`, `Status`.
- **Admin columns:** `Date ↓`, `To Name`, `To User ID`, `From User ID`, `From Name`, `Level`, `Amount`, `Remark`, `Status` (supports `?filter[to_username]=<uid>`).
- **Observed live rows:** `0` rows in legacy production DB at audit time.
- **DB Config (Locked Decision #2):** Configured in `level_commission_rates` DB table with **depth strictly `<= 20`** (bounded to `sponsor_closure` `CHECK (depth BETWEEN 0 AND 20)`). Exact % per level, trigger event (topup vs. ROI override), active direct-count/volume qualification, dynamic compression, and `LAPS` behavior are editable in Admin UI via Maker-Checker.

#### C. Salary Income
- **Member columns:** `Date ↓`, `Amount`, `Remark`, `Status`.
- **Admin columns:** `Date ↓`, `To Name`, `To User ID`, `Amount`, `Remark`, `Status` (supports `?filter[to_username]=<uid>`).
- **Schedule:** Month-end leg volume snapshot paid on the **7th of each month at `00:00 UTC` (`05:30 IST`)**, read in `O(1)` from **`member_leg_volume_monthly`** (populated by single-writer async `leg_volume_events`).
- **Confirmed qualification rule:** **`30:70` / `70:30` binary leg-balance qualification** (either leg may hold the strong `70%` side while the opposite leg holds at least the weak `30%` side).
- **Pre-seeded `salary_slabs` DB table (Maker-Checker editable):**

| Slab Name / Total Volume | Weak Leg Minimum (`30%`) | Strong Leg Minimum (`70%`) | Monthly Payout | Effective Rate | Verified Remark Pattern |
| :--- | ---: | ---: | ---: | ---: | :--- |
| **`2000 USDT` Slab** | `>= $600.00` | `>= $1,400.00` | `$40.00` | `2%` | `SALARY INCOME 2000 USDT 70:30 AS OF YYYY-MM-DD` |
| **`5000 USDT` Slab** | `>= $1,500.00` | `>= $3,500.00` | `$100.00` | `2%` | `SALARY INCOME 5000 USDT 30:70 AS OF YYYY-MM-DD` |
| *Additional slabs & cycle rules* | *Admin-configured* | *Admin-configured* | *Admin-configured* | *Configurable* | Stored in `salary_slabs` + `system_settings` (Maker-Checker) |

#### D. ROI Compounding
- **Placement in Member Portal:** **Embedded widget inside `/withdrawals`** (matching Ajaraa `/Dashboard/withdrawal` — **no standalone member sidebar route**).
- **Behavior:** Allows a member to transfer the current month's credited ROI into compounding allocation instead of withdrawing it.
- **Strict Eligibility Gating (server-enforced + UI visibility):**
  1. Available **strictly for `5 days` after the member's ROI credit date** (`ROI Credit Date` → `Window Ends`).
  2. **Hidden and rejected server-side if ANY non-rejected/non-cancelled withdrawal exists in the same calendar month.**
  3. **Race serialization:** Both compounding submit and withdrawal submit lock the member's `member_working` account row `FOR UPDATE` before checking the opposing table.
- **Member Widget Fields:** `ROI Credit Date`, `Window Ends`, `Available ROI`, `Status`.
- **Admin Report (`/console/commissions/compounding`, legacy `/xp4r9kc2k7q8/roi_compounding_report`):**
  - Filter: `type=month` (`YYYY-MM`) + `Apply Month`.
  - Columns: `Transfer Date ↓`, `Period Month`, `Period End`, `User ID`, `Name`, `Original Topup`, `ROI Available`, `Compounded Amount`, `Status` (observed enum: **`COMPLETED`**), `Remark` (`ROI transferred to compounding for period YYYY-MM`).
  - Exports: `?export=excel` and `?export=pdf`.
- **DB Config (Locked Decision #2):** Compounding destination mode (reinvested subscription slot vs. sub-ledger), yield formula (simple vs. compound-on-compound), lock-in period, and principal return policy are configured in `system_settings` / `plans` via Maker-Checker.
- **Impersonation guard:** Explicitly **blocked** (`403`) during read-only Admin impersonation.

---

### 3.4 Activation / Topups

- **Plan types (`topup_type`):** **`Investment`** | **`Zero`** (both stored in configurable `plans` table; Maker-Checker controls whether `Zero` accrues ROI, qualifies binary/salary volume, or serves as an admin/activation slot).
- **Amount rules:** Minimum **`$100.00`**, strict multiples of **`$100.00`** (`step = 100`, `Zero` configurable at `$0` or activation-only rule).
- **Configurable earning cap:** `plans.capping_multiplier` (Maker-Checker editable) enforced atomically inside 1-tx-per-subscription `SELECT subscriptions FOR UPDATE` + DB `CHECK (total_earned <= max_earning_cap)`.
- **Member flow (`/packages/activate`, legacy `/Dashboard/topup`):**
  - Debits caller's **`member_fund`** wallet.
  - Member can activate/top up **ANY valid target User ID** (self or cross-member).
  - Server validates configurable **first-topup activation fee** (`plans.activation_fee_amount`, Maker-Checker editable; credited to `sys_fee_revenue` shard).
  - **Concurrency guard:** Partial `UNIQUE (beneficiary_user_id) WHERE status = 'pending'` blocks duplicate pending topup requests.
  - **Impersonation guard:** Self and cross-member topups are explicitly **blocked** (`403`) during read-only Admin impersonation.
- **Admin flow (`/console/packages/topups`, legacy `/xp4r9kc2k7q8/topups`):**
  - **Form `Add Direct Topup`:** `username`, `plan_type` (`Investment` | `Zero`), `amount` (`min = 100`, `step = 100`).
  - **Table 1 — Recent Admin Direct Topups:** `Date`, `Name`, `User ID`, `Email`, `Plan Type`, `Amount`, `By Admin`, `Remark`.
  - **Table 2 — Pending Topup Requests:** `Date ↓`, `Name`, `User ID`, `Payment Type` (legacy field: `donate_through`), `Amount`, `Address / Remark`, `Action`.
  - Exports: `?export=excel` and `?export=pdf`.
- **Member History (`/packages/history`, legacy `/Dashboard/topup_history`):** `Date ↓`, `User ID`, `User Name`, `Amount`.

---

### 3.5 Deposit Rails (2 Member Rails + 1 Admin Direct Rail)

#### Rail 1 — Manual Fund Request
- **Amount rules:** Minimum **`$100.00`**, step **`$10.00`**.
- **Required fields:** `amount`, `transaction_id`, `payment_slip`.
- **Locked Upload Policy (consistent across docs):**
  - Accepted formats: **`JPG`, `JPEG`, `PNG`, `WEBP`, `PDF`**.
  - Max file size: **`5 MB` application limit** (**`15 MB` HTTP proxy headroom** strictly on upload routes to accommodate multipart framing overhead).
  - Validation & storage: Magic-byte signature check, randomized UUID object key inside envelope-encrypted non-webroot S3/R2/B2 storage (MinIO in local dev; `AES-256-GCM` + `key_version`).
  - **Raster images (`JPG/JPEG/PNG/WEBP`)** are re-encoded server-side via **`sharp`** (stripping EXIF and active payloads).
  - **PDF slips** are **never** passed to `sharp` and are streamed strictly through the authenticated Admin proxy with **`Content-Security-Policy: sandbox`**, `Content-Disposition: attachment`, `X-Content-Type-Options: nosniff`, and `Cache-Control: private, no-store`.
- **Member History (`/deposits/manual/history`):** `Date ↓`, `Amount`, `Transaction ID`, `Slip Image`, `Remark`, `Status` (`Pending` | `Approved` | `Rejected`).
- **Admin Queue (`/console/deposits/manual`):** `Date ↓`, `Name`, `User ID`, `Mobile`, `Amount`, `Transaction ID`, `Slip`, `Action` (`Open Slip`, `Approve`, `Reject` + remark; Maker-Checker enforced above configured threshold).
- **Admin History (`/console/deposits/manual/history`):** `Request Date ↓`, `Action Date`, `Name`, `User ID`, `Mobile`, `Amount`, `Transaction ID`, `Slip`, `Status` (`Pending` | `Approved` | `Rejected`), `Remark`.

#### Rail 2 — Automated USDT BEP20 (BNB Smart Chain) Fund Request
- **Network / Token & Precision:** BSC BEP20 USDT **only**, **`18` decimals** stored as exact raw wei **`NUMERIC(78,0)`** alongside normalized `NUMERIC(20,6)` ledger USDT credit amounts (zero IEEE-754 float drift).
- **Amount rules:** Minimum **`$10.00`**, step **`$10.00`**.
- **Vantora P0 Security Upgrade — Per-User BIP-44 `xpub` Deposit Addresses:**
  - Every member receives a **unique static BEP20 deposit address derived via BIP-44 from an extended public key (`xpub`)** — **zero private keys reside on the VPS**.
  - Completely eliminates **shared-address `tx_hash` theft / front-running** across concurrent member deposits.
  - Watcher requires BSC **`finalized`** block tag (**`~0.45s`** BSC block cadence) before advancing from `tx_submitted` → `confirmed` → `credited`.
  - Partial `UNIQUE (network, tx_hash) WHERE tx_hash IS NOT NULL` prevents replaying any on-chain transfer.
- **Wallet Picker options:** `MetaMask`, `Trust Wallet`, `Coinbase Wallet`, `OKX Wallet`, `Browser Wallet` + QR code + deep-link `Open Wallet`.
- **Auto-expiry:** **`10 minutes`** from creation if unsubmitted/unconfirmed.
- **Canonical 8-State USDT Deposit Enum (harmonized verbatim with [architecture.md](./architecture.md) `v3.0` & [design-system.md](./design-system.md) `v1.2`):**
  1. **`created`** (`Created`)
  2. **`opened`** (`Opened`)
  3. **`tx_submitted`** (`Transaction Submitted`)
  4. **`confirmed`** (`Confirmed`)
  5. **`credited`** (`Credited`)
  6. **`failed`** (`Failed`)
  7. **`expired`** (`Expired`)
  8. **`rejected`** (`Rejected`)
  - **Nullable `mismatch_detail`:** Captures underpaid/overpaid/wrong-token/wrong-chain diagnostics without altering or fracturing the canonical 8-state enum.
- **Member Report (`/deposits/usdt/history`):** KPI summary cards (`Total Requests`, `Total Requested`, `Credited`, `Failures`), table with canonical 8-state enum (+ `mismatch_detail` tooltip when non-null), Export Excel/PDF.
- **Admin Report (`/console/deposits/usdt`):** Columns `Requested ↓`, `Name`, `User ID`, `Amount USD`, `Wallet`, `Token Hint`, `Transaction Hash`, `Confirmed`, `Ledger Entry` (legacy ref: `credited_brtransaction_srno`), `Status` (8-state enum), `Note` / `Mismatch Detail`; Export Excel/PDF.
- **Treasury / Receiver Registry (`/console/deposits/receiver-addresses`, legacy `/xp4r9kc2k7q8/admin_addresses`):** Dual-control registry (`ticker`, `address` `0x...`, `xpub` derivation metadata, sweep treasury destination, historical legacy receiver addresses for audit).

#### Admin Direct Fund Credit (Internal Adjustment Rail)
- **Route:** `/console/wallets/direct-credit` (legacy `/xp4r9kc2k7q8/direct_fund_credit`).
- **Form:** `username`, `amount`, `remark`.
- **Accounting:** Legacy `ADMIN_DIRECT` tag mapped to balanced double-entry journal (`tx_type = 'admin_direct_credit'`, `DR sys_migration_opening` / adjustment clearing shard → `CR member_fund`) with idempotency key, `request_hash`, and Maker-Checker dual control.
- **Table:** `Credited On ↓`, `Member Name`, `User ID`, `Mobile`, `Amount`, `Transaction ID`, `Credited By`, `Remark`; Export Excel/PDF.

---

### 3.6 Dual P2P Transfer Systems

| Attribute | System A: Fund Wallet P2P | System B: Income / Working Wallet P2P |
| :--- | :--- | :--- |
| **Source Wallet** | `Fund Wallet` (`member_fund`) | `Withdrawal Balance / Working Wallet` (`member_working`) |
| **Destination Wallet** | Recipient's `member_fund` | Recipient's `member_working` *(parity default preserving separate income P2P ledger)* |
| **Min / Max / Step** | Min **`$10.00`**, Step **`$10.00`** | Min **`$0.01`**, Max **`$10,000,000.00`**, Step **`$0.01`** |
| **Recipient Lookup** | Valid target User ID | Valid target User ID with **live masked receiver name check (`R*** S***`)**, strictly **rate-limited (`15/min` per user/IP)** to block directory scraping |
| **Step-Up Auth & Lockout** | **`transaction_password`** (Argon2id semaphore-guarded; **dedicated step-up Email OTP setup/change/reset UI** in `/settings/security`; **5-attempt lockout** + audit alert) | **Email OTP** (CSPRNG, **HMAC-SHA256 peppered**, strictly bound to **`(user_id, purpose, payload_hash)`**, `10-min` TTL, `60s` resend cooldown, `5`-attempt lockout) |
| **Velocity / Cooldown** | Server-side balance & atomic `member_fund FOR UPDATE` lock + daily limits | **`5-minute` cooldown** before another transfer to the same recipient User ID (enforced inside sender `member_working FOR UPDATE` lock) |
| **Impersonation Guard** | **Blocked (`403`)** during read-only impersonation | **Blocked (`403`)** during read-only impersonation |
| **Ledger Metadata** | `Status`, Export Excel/PDF | **`Balance After Transfer`**, **`Reference`**, `Status`, Export Excel/PDF |
| **Canonical Routes** | `/wallets/transfer-fund`, `/wallets/transfer-fund/sent`, `/wallets/transfer-fund/received` | `/wallets/transfer-income`, `/wallets/transfer-income/sent`, `/wallets/transfer-income/received` |

---

### 3.7 Withdrawals, Payout Address Binding & Safe Multisig Phase 1 Custody

#### Wallet Binding (`/settings/wallets`, legacy `/Dashboard/bank_details`)
- **Asset:** **USDT BEP20 (`0x` + 40 hexadecimal characters) ONLY** (strict regex `^0x[a-fA-F0-9]{40}$`). Legacy DB column name: **`btc_add`** (misnomer — Vantora names the field `payout_address` with `network = 'bsc_bep20'`).
- **Verification:** Binding or updating the BEP20 address requires an **Email OTP** (HMAC-SHA256 peppered, bound strictly to `(user_id, purpose = 'payout_address_bind', payload_hash)`).
- **Migration Re-Bind Note:** Because Admin `Export Excel` omits `btc_add` (Section 2 Gap #3), migrated members re-bind their BEP20 address via Email OTP during one-time password setup or prior to their first withdrawal.
- **Hardening:** Encrypted at rest (`AES-256-GCM` + `key_version`), configurable post-change cooldown (`withdrawal_cooldown_until`), immutable destination trigger on created withdrawal requests, audit trail. **Blocked during read-only impersonation.**

#### Member Withdrawal Flow (`/withdrawals`, legacy `/Dashboard/withdrawal`)
- **Source:** Working Wallet (`member_working`) → bound USDT BEP20 address (escrowed atomically in `member_locked_escrow`).
- **Rules:** Minimum **`$10.00`**, step **`$1.00`**.
- **Pre-seeded fee (Locked Decision #2):** **`0%` default withdrawal fee (`Charges = 0.00`)**, configurable via `system_settings` + Maker-Checker. `Type = Working`, `Remark = Income withdrawal`.
- **Status enum (UI parity):** `Pending` | `Completed` | `Rejected` (mapped cleanly over internal DB settlement states `requested`, `maker_approved`, `final_approved`, `dispatching`, `settled`, `manual_reconciliation`, `rejected`, `cancelled`).
- **Member History (`/withdrawals/history`):** `Date ↓`, `Wallet`, `Payout Amount`, `Charges`, `Paid Amount`, `Transaction Hash` (linked to BscScan), `Status`; Export Excel/PDF.
- **Embedded widget:** Hosts the **ROI Compounding Widget** (Section 3.3.D) — no standalone sidebar route.
- **Impersonation guard:** Explicitly **blocked (`403`)** during read-only impersonation.

#### Phase 1 Payout Custody Upgrade — Safe Multisig (`MultiSend`)
- **Zero hot-wallet private keys on the VPS:** Approved withdrawal batches are compiled into **Safe Multisig (`MultiSend`)** payloads signed off-box by authorized multisig signers.
- **Maker-Checker + Hash-Bound Step-Up:** `checker_admin_id <> maker_admin_id`, Checker fresh TOTP bound to `SHA-256(withdrawal_id|destination_enc|net_amount|currency)`, partial `UNIQUE (rail, payout_tx_hash)` prevents double-settlement tx-hash reuse, and BSC `finalized` confirmation finalizes escrow release. Ambiguous timeouts move to `manual_reconciliation` (never blind auto-retry).

#### Admin Withdrawal Operations
1. **Create Withdrawal (`/console/withdrawals/create`, legacy `/xp4r9kc2k7q8/admin_create_withdrawal`):**
   - Step 1: Enter `user` + click **`Look Balance`** (live `member_working` balance).
   - Step 2: Create pending or queued withdrawal on behalf of the member (Maker-Checker enforced).
   - Table (`Admin created withdrawals`): `Request No`, `Created On ↓`, `Member Name`, `User ID`, `Amount`, `Wallet`, `Type`, `Status` (`Pending` | `Completed` | `Rejected`), `Remark`; Export Excel/PDF.
2. **Pending Withdrawals Queue (`/console/withdrawals/pending`, legacy `/xp4r9kc2k7q8/withdrawals`):**
   - Columns: `Date ↓`, `Name`, `User ID`, `Amount`, `Charges`, `Paid Amount`, `Wallet`, `Type`, `Transaction Hash`, `Action` (`Approve`, `Reject`, Maker-Checker + Safe Multisig batch export).
   - Exports: `?export=excel` and `?export=pdf`.
3. **All Withdrawals History (`/console/withdrawals/history`, legacy `/xp4r9kc2k7q8/withdrawal_history`):**
   - Columns: `Sr No`, `Requested ↓`, `Confirmed`, `Name`, `User ID`, `Amount`, `Charges`, `Paid Amount`, `Wallet`, `Type` (`Working`), `Coin`, `Transaction Hash` (BscScan link), `Status` (`Pending` | `Completed` | `Rejected`), `Remark` (`Income withdrawal`).
   - Exports: `?export=excel` and `?export=pdf`.

---

### 3.8 Support, Broadcasts, Dashboard Popups, Admin CRM & Monthly Business

#### 1-to-1 Support Chat & Admin Broadcasts
- **Member (`/support`, legacy `/Dashboard/support`):** 1-to-1 thread with Admin (`plain text`, strictly HTML-escaped, max **`2,000` chars**, read receipts) + **read-only Admin Broadcasts** feed. **Message sending blocked (`403`) during read-only impersonation.**
- **Admin Inbox (`/console/support`, legacy `/xp4r9kc2k7q8/support_inbox`):** Search input `q`, private member thread list, plus **`Broadcast to All Users`** form (`broadcast_title` optional, `broadcast_message` required).
- **Admin Thread Drilldown (`/console/support/[userCode]`, legacy `/xp4r9kc2k7q8/support_chat?user=<uid>`):** Direct 1-to-1 chat thread for the target member.

#### Dashboard Popup Manager (`/console/content/popup`, legacy `/xp4r9kc2k7q8/dashboard_popup`)
- Image upload (`popup_image`): **`JPG`, `PNG`, `WebP`**, max **`2 MB`**, server-side `sharp` re-encode strictly to **`600×450px`** (stripping EXIF and active payloads).
- Visibility toggle: **`On / Show`** vs **`Off / Hide`**.
- Member Portal displays active popup modal on `/dashboard`; **member-dismissible** (`Esc`, click-outside, close button, accessible focus trap per [design-system.md](./design-system.md) `v1.2`).

#### Admin Member Detail CRM (`/console/members/[userCode]`, legacy `/xp4r9kc2k7q8/view_profile?user=<uid>`)
- **Action Bar:**
  - `Block User` / Unblock
  - `Open All Fields` / `Save Changes` (inline `Edit`)
  - `Reset Password` (triggers verified Path A/B setup flow — never exposes plaintext passwords)
  - **`Login as User` — Hardened Default-Deny Read-Only Impersonation** *(see exact contract below)*
  - `Support Chat` (links to `/console/support/[userCode]`)
  - Pre-filtered income shortcuts: ROI (`/console/commissions/roi?filter[username]=<uid>`), Level (`/console/commissions/level?filter[to_username]=<uid>`), Salary (`/console/commissions/salary?filter[to_username]=<uid>`).
- **Profile Fields:** `Member Name`, `User ID`, `Sponsor ID`, `Gender`, `Email`, `Mobile No.`, `Address Line 1`, `Address Line 2`, `Country`, `State`, `District`, `City`, `PIN Code`, `Joining Date`, `Activation Date`, `Rank` (observed default: `New Member`), `Status` (`Inactive` | `Active` | `Blocked`), `Total Topup`, `Profile State`.
- **Bank / Crypto Wallet Fields:** `Account Name`, `Account No.`, `Bank`, `IFSC`, `UPI ID`, `BTC Wallet`, `TRX Wallet`, `XRP Wallet`, `BNB Wallet`.
- **Admin-Only KYC Review Card (Locked Decision #4 — Member KYC upload UI NOT built):**
  - Per-document Approve / Reject (approving locks that document until rejected): `PAN`, `Aadhar Front`, `Aadhar Back`.
  - Retained strictly on Admin `/console/members/[userCode]` for legacy parity (migrated docs if present in archive; `/Dashboard/kyc` verified `404` on Ajaraa and Member `/kyc` upload route intentionally excluded).

#### Hardened Impersonation Contract (`Login as User` — 7-Step `#code=` Cross-Subdomain Handoff)
- **Strict Default-Deny Read-Only Policy:** During impersonation, API middleware allows **ONLY `GET`, `HEAD`, `OPTIONS`, and `POST /api/v1/impersonation/end`**. Every other mutating endpoint returns **`403 Forbidden`** — explicitly blocking:
  - Cross-member and self topups (`/packages/activate`)
  - Transaction Password setup, change, or reset (`/settings/security`)
  - Login password, email, phone, and TOTP 2FA mutations
  - Support chat sends/edits (`/support`)
  - Withdrawals and BEP20 payout address edits (`/withdrawals`, `/settings/wallets`)
  - Fund Wallet & Income Wallet P2P transfers (`/wallets/transfer-fund`, `/wallets/transfer-income`)
  - ROI Compounding submissions
- **7-Step Cross-Subdomain Handoff (`ops.yourdomain.com` → Member Portal):**
  1. Admin holding `members:impersonate` RBAC + fresh step-up TOTP submits `target_user_id` + mandatory reason/ticket reference on `ops.yourdomain.com`.
  2. API inserts `admin_impersonation_sessions` (`expires_at <= started_at + 15 minutes`), appends `impersonation.start` to `audit_logs`, and stores a single-use CSPRNG handoff code (`>= 256` bits entropy, `30–60s` TTL, **HMAC-SHA256 hashed only**) in `redis-cache`.
  3. Admin browser opens Member portal at `https://<portal>/impersonation/start#code=<opaque>` — placing the code strictly in the **URL fragment `#code=`** (never query string `?code=`), so it never enters Caddy/Pino logs, proxy histories, or `Referer` headers.
  4. Member-origin client reads `window.location.hash`, immediately strips the fragment via `history.replaceState(...)`, and `POST`s the code in JSON body to the Member-origin exchange endpoint (fail-closed CSRF enforced).
  5. API atomically consumes and deletes the hashed code (single-use Lua `GETDEL`), verifies TTL and active admin revocation (`revoked_before` / `sid`), and rejects any replay or expired code.
  6. API mints a **non-renewable** (`max 15 min`, **no refresh token**) host-only **`__Host-vnt_m_imp`** cookie (`HttpOnly`, `Secure`, `SameSite=Lax`, `Path=/`, no `Domain`), isolated from standard member `__Host-vnt_m_at`.
  7. Member UI renders a persistent high-contrast read-only impersonation banner with **`End Session`** action. Clicking it (or reaching TTL) calls **`POST /api/v1/impersonation/end`**, clears `__Host-vnt_m_imp`, marks `ended_at` on `admin_impersonation_sessions`, and logs `impersonation.end` in `audit_logs`.

#### Monthly Business Report & Drilldown
- **Report (`/network/monthly-business`, legacy `/Dashboard/monthly_business`):** Powered in `O(1)` by single-writer async **`leg_volume_events` → `member_leg_volume_monthly`**. Filters `Side` (`Both sides` | `Left` | `Right`), `Month`, `Year`. Columns: `Month & Year`, `Left Business`, `Right Business`, `Details`.
- **Drilldown (`/network/monthly-business/[period]`, legacy `/Dashboard/monthly_business_details`):** Columns `Side`, `User ID`, `Name`, `Activation / Purchase Date`, `Amount`.

---

## 4. Universal Data-Grid & Export Standard

Every tabular report across Member and Admin Portals enforces this parity contract (rendered with Vantora's horizontal-only hairline TanStack Table v8 kit — **zero vertical borders, zero zebra striping, `12px 600` sentence-case headers, `tabular-nums` right-aligned numeric columns**):

1. **Per-column filters** (text / select / date-range / status enum matching column type).
2. **Sortable columns** (server-side sorting, default `Date ↓` as indicated in route tables).
3. **Configurable page sizes:** **`25` / `50` / `100` / `250`** rows per page.
4. **`Reset Filters`** action clearing all active column filters, sort overrides, and returning to page 1.
5. **Hardened Exports (`?export=excel` & `?export=pdf`):**
   - **Formula-injection neutralization (Excel & CSV):** Escape every cell value starting with **`=`**, **`+`**, **`-`**, **`@`**, **`\t`**, **`\r`**, **`\n`**, **leading whitespace followed by any formula trigger**, or **full-width Unicode triggers (`＝`, `＋`, `－`, `＠`)** (prefixing `'` so spreadsheet clients never evaluate injected formulas).
   - **Hardened streaming libraries only:** Streaming CSV / hardened XLSX writer (**explicitly forbids vulnerable `exceljs <= 4.4.0` CVEs**) and **pure JS `PDFKit`** for PDF exports (**zero Playwright / headless Chromium** in API or worker containers).
   - Large exports execute asynchronously via BullMQ `background-io` `export_jobs`, stored envelope-encrypted in S3/R2/B2 with **`24h` auto-expiry** and RBAC/ownership-checked streaming download.

---

## 5. Complete Canonical Route-to-Route Mapping Tables

> **Phase Definitions** (matching [architecture.md](./architecture.md) `v3.0`):  
> - **Phase 1 — Core Foundation:** Auth, schema, double-entry ledger, pure binary adjacency + bounded `sponsor_closure`, BIP-44 `xpub` derivation, security baselines.  
> - **Phase 2 — Member Portal:** `(auth)` & `(member)` route groups (100% Member functional parity; Member KYC upload excluded per Locked Decision #4).  
> - **Phase 3 — Isolated Admin Console:** **`(admin)/console/*` served strictly on `ops.yourdomain.com`** (Locked Decision #3 — zero private-underscore folders, zero single-domain env-prefix primary hosting).  
> - **Phase 4 — Hardening & Launch:** Local-dev Excel ETL + discrepancy report (plus recommended pre-cutover DB dump), E2E QA, reconciliation, Safe Multisig rehearsal, Linux VPS cutover.

### 5.1 Public Auth, Legacy Setup & Excluded Routes

| # | Legacy Ajaraa Path | Vantora Next.js Route (`portal`) | Key Fields / Behavior | Phase |
| :---: | :--- | :--- | :--- | :---: |
| P1 | `/signin` | `/login` | `User ID` (`VNT...` / `MFX...`) or email + `Password` (Argon2id, rate-limited, redirects `must_reset_password = true` to `/legacy-setup`) | Phase 1 / 2 |
| P2 | `/signup?code=<uid>` | `/register?code=<uid>` *(aliases `?ref=<uid>`)* | Generates **`VNT<digits>`**; `sponsor_username`, `place` (`LEFT`\|`RIGHT`), `first_name`, `mobile_no`, `email`, `password`, `confirm_password` | Phase 1 / 2 |
| P3 | *(New — Migration Safety)* | `/legacy-setup` *(alias `/activate-account`)* | Mandatory one-time password setup keyed strictly on `member_code` (`MFX<digits>`): generic `200` + equalized timing, zero masked PII oracle; Path A Email-first OTP (duplicate-contact accounts quarantined!) or Path B `24h` HMAC-SHA256 Admin Activation Code (`5`-attempt lockout) + BEP20 re-bind prompt | Phase 1 / 2 |
| P4 | *(New — Impersonation Handoff)* | `/impersonation/start` | Client-side fragment reader (`#code=`), `history.replaceState` strip, exchanges single-use code for non-renewable `__Host-vnt_m_imp` read-only cookie | Phase 3 |
| — | `/Dashboard/kyc` | *(Verified `404 Error` on Ajaraa)* — **NOT BUILT** | **Locked Decision #4:** Member-side KYC upload UI explicitly excluded; Admin `view_profile` per-doc KYC review kept for legacy parity | Excluded |

### 5.2 Member Portal Routes (27 Screens + Session Endpoints)

*(Legacy Header Chips: `Fund Wallet`, `Withdrawal Balance`, `Profile`, `Logout`.)*

| # | Sidebar Group | Legacy Ajaraa Path | Vantora Canonical Route (`(member)`) | Key Columns / Controls / Notes | Phase |
| :---: | :--- | :--- | :--- | :--- | :---: |
| 1 | Overview | `/Dashboard` | `/dashboard` | Welcome, `Current Rank`, `Status`, `Joined Date`; Quick Actions (`Top Up`, `Fund Request`, `Transfer Fund`, `Withdrawal`, `Support Chat`); Referral link `/register?code=<uid>` + Copy/Open/WhatsApp/Telegram/Facebook/Email; 9 KPI cards (`Total Purchase`, `Direct Team`, `Left Team`, `Right Team`, `ROI Income`, `Level Income`, `Salary Income`, `Fund Wallet`, `Withdrawal Balance`); Profile Snapshot; Business Snapshot (`Direct Business`, `Left Business`, `Right Business`, `Active IDs`, `Inactive IDs`, `Total Withdrawal`) + dismissible Dashboard Popup | Phase 2 |
| 2 | Overview | `/Dashboard/view_profile` | `/settings/profile` | Read-only: `Name`, `User ID`, `Joining Date`, `Activation Date`, `Email`, `Mobile No.`, `Sponsor ID`, `Sponsor Name`, `USDT BEP20` | Phase 2 |
| 3 | Add Wallet | `/Dashboard/bank_details` | `/settings/wallets` | USDT BEP20 (`0x` + 40 hex only; legacy `btc_add`), HMAC-SHA256 payload-bound Email OTP, cooldown notice, migration re-bind prompt (**blocked during impersonation**) | Phase 2 |
| 4 | Add Wallet | `/Dashboard/change_password` | `/settings/security` | `current_password`, `new_password`, `confirm_password` + **Transaction Password** setup/change/reset (Email OTP + **`5`-attempt lockout**), optional Member TOTP 2FA & active sessions (**blocked during impersonation**) | Phase 2 |
| 5 | Network | `/Dashboard/direct_team` | `/network/direct` | `Reg. Date ↓`, `User ID`, `User Name`, `Package`, `Active Date` | Phase 2 |
| 6 | Network | `/Dashboard/total_downline` | `/network/downline` | `Reg. Date ↓`, `User ID`, `User Name`, `Sponsor ID`, `Sponsor Name`, `Package`, `Level` (`sponsor_closure` `depth 0..20` + bounded recursive read beyond depth 20) | Phase 2 |
| 7 | Network | `/Dashboard/tree_view` | `/network/tree` | **Pure binary adjacency** (`placement_id`, `position_leg`; zero `placement_path` `ltree`), SVG tree, `Visible Levels` (`2/3/4/5/6`), expand/collapse, recursive-CTE downline-scoped `Search User ID` | Phase 2 |
| 8 | Network | `/Dashboard/monthly_business` | `/network/monthly-business` | Powered by async **`leg_volume_events` → `member_leg_volume_monthly`**; filters `Side` (`Both sides`/`Left`/`Right`), `Month`, `Year`; cols: `Month & Year`, `Left Business`, `Right Business`, `Details` | Phase 2 |
| 9 | Network *(Drilldown)* | `/Dashboard/monthly_business_details` | `/network/monthly-business/[period]` | Drilldown: `Side`, `User ID`, `Name`, `Activation / Purchase Date`, `Amount` | Phase 2 |
| 10 | Activation | `/Dashboard/topup` | `/packages/activate` | Fund Wallet → any valid User ID; `Investment` / `Zero`, `min $100`, `step $100`; configurable first-topup activation fee; pending-topup unique lock (**blocked during impersonation**) | Phase 2 |
| 11 | Activation | `/Dashboard/topup_history` | `/packages/history` | `Date ↓`, `User ID`, `User Name`, `Amount` | Phase 2 |
| 12 | Wallet | `/Dashboard/fund_request` | `/deposits/manual` | `min $100`, `step $10`, `transaction_id`, `payment_slip` (`JPG/JPEG/PNG/WEBP/PDF`, **`5 MB` app / `15 MB` proxy headroom**; `sharp` raster re-encode; `CSP: sandbox` PDF proxy) | Phase 2 |
| 13 | Wallet | `/Dashboard/fund_request_history` | `/deposits/manual/history` | `Date ↓`, `Amount`, `Transaction ID`, `Slip Image`, `Remark`, `Status` | Phase 2 |
| 14 | Wallet | `/Dashboard/usdt_fund_request` | `/deposits/usdt` | BSC BEP20 USDT, **unique BIP-44 `xpub`-derived static address per user** (zero VPS keys), **`18` decimals (`NUMERIC(78,0)` raw wei)**, BSC `finalized` tag (`0.45s` blocks), `min $10`, `step $10`, wallet picker + QR + deep link, `10-min` auto-expiry | Phase 2 |
| 15 | Wallet | `/Dashboard/usdt_fund_request_report` | `/deposits/usdt/history` | KPIs: `Total Requests`, `Total Requested`, `Credited`, `Failures`; canonical 8-state enum (`created`/`opened`/`tx_submitted`/`confirmed`/`credited`/`failed`/`expired`/`rejected`) + nullable `mismatch_detail`; Export Excel/PDF | Phase 2 |
| 16 | Wallet | `/Dashboard/transfer_fund` | `/wallets/transfer-fund` | Fund Wallet P2P (`min $10`, `step $10`, `transaction_password` w/ `5`-attempt lockout; **blocked during impersonation**) | Phase 2 |
| 17 | Wallet | `/Dashboard/transfer_fund_history` | `/wallets/transfer-fund/sent` | Outgoing Fund P2P ledger with `Status`; Export Excel/PDF | Phase 2 |
| 18 | Wallet | `/Dashboard/received_fund_history` | `/wallets/transfer-fund/received` | Incoming Fund P2P ledger; Export Excel/PDF | Phase 2 |
| 19 | Income Transfer | `/Dashboard/income_transfer` | `/wallets/transfer-income` | Working Wallet P2P (`min $0.01`, `max $10,000,000`, `step $0.01`, **masked receiver check `R*** S***` + `15/min` rate limit**, HMAC-SHA256 payload-bound Email OTP, `5-min` same-UID cooldown; **blocked during impersonation**) | Phase 2 |
| 20 | Income Transfer | `/Dashboard/income_sent_history` | `/wallets/transfer-income/sent` | `Balance After Transfer`, `Reference`, `Status`; Export Excel/PDF | Phase 2 |
| 21 | Income Transfer | `/Dashboard/income_received_history` | `/wallets/transfer-income/received` | Incoming Income P2P ledger; Export Excel/PDF | Phase 2 |
| 22 | Support | `/Dashboard/support` | `/support` | 1-to-1 escaped plain-text chat (max `2,000` chars) + read receipts + read-only Admin Broadcasts feed (**chat sends blocked during impersonation**) | Phase 2 |
| 23 | Income | `/Dashboard/roi_income` | `/earnings/roi` | `Date ↓`, `Type`, `Amount`, `Remark`, `Status` (`Completed`/`LAPS` filter); Export Excel/PDF | Phase 2 |
| 24 | Income | `/Dashboard/level_income` | `/earnings/level` | `Date ↓`, `From User ID`, `From User Name`, `Level`, `Amount`, `Remark`, `Status` (`Completed`/`LAPS` filter); Export Excel/PDF | Phase 2 |
| 25 | Income | `/Dashboard/salary_income` | `/earnings/salary` | `Date ↓`, `Amount`, `Remark`, `Status` (`Completed`/`LAPS` filter); Export Excel/PDF | Phase 2 |
| 26 | Payout | `/Dashboard/withdrawal` | `/withdrawals` | Working Balance → bound USDT BEP20 (`min $10`, `step $1`, default `0%` fee) + **embedded ROI Compounding Widget** (`ROI Credit Date`, `Window Ends`, `Available ROI`, `Status`; strictly 5 days post-ROI credit & hidden if any withdrawal in same calendar month — **no standalone compounding route; blocked during impersonation**) | Phase 2 |
| 27 | Payout | `/Dashboard/withdrawal_history` | `/withdrawals/history` | `Date ↓`, `Wallet`, `Payout Amount`, `Charges`, `Paid Amount`, `Transaction Hash`, `Status`; Export Excel/PDF | Phase 2 |
| — | Session | `/Dashboard/logout` | `POST /api/v1/auth/logout` | Revokes refresh token family in PostgreSQL + Redis & clears `__Host-vnt_m_at` / `__Host-vnt_m_rt` | Phase 1 / 2 |
| — | Impersonation Exit | *(New — Hardened)* | `POST /api/v1/impersonation/end` | Only mutating route allowed on `__Host-vnt_m_imp`; clears cookie, closes session, logs `impersonation.end` | Phase 3 |

### 5.3 Isolated Admin Console Routes (`ops.yourdomain.com` → `(admin)/console/*`)

> **Locked Decision #3 — Dedicated Subdomain Isolation:** Never deploy at Ajaraa's legacy `/xp4r9kc2k7q8`, default `/admin`, or single-domain env-prefixed routes. Vantora serves **`(admin)/console/*` strictly on `ops.yourdomain.com`**. The Member Portal host rejects `/console*`, `/admin*`, and `/api/v1/admin/*` case-insensitively with HTTP `404`. `ops.yourdomain.com` enforces Caddy IP/VPN allowlisting across **both UI and `/api/v1/admin/*`**, strips `X-Middleware-Subrequest` (CVE-2025-29927), uses host-only `__Host-vnt_a_at` (`SameSite=Strict`), mandatory TOTP 2FA, Redis `revoked_before`/`sid` revocation, and granular RBAC.  
> **Admin Top Bar:** Operator indicator, Server Time, Theme (`Dark` / `Light` — **Ajaraa `Coral` dropped**), Public Site link, Dashboard, Logout.

| # | Sidebar Group | Legacy Ajaraa Path | Vantora Route on `ops.yourdomain.com` | Key Columns / Controls / Notes | Phase |
| :---: | :--- | :--- | :--- | :--- | :---: |
| A0 | Auth | `/xp4r9kc2k7q8` | `/console/login` | Isolated Admin sign-in + mandatory TOTP 2FA challenge | Phase 1 / 3 |
| 1 | Overview | `/xp4r9kc2k7q8/dashboard` | `/console/overview` | KPI strip: `Total Users`, `Active Users`, `Inactive Users`, `Blocked Users`, `Pending Funds`, `Pending Topups`, `Pending Withdrawals`, `Approved Business`, `Today Joining` *(optional institutional charts in Vantora tokens)* | Phase 3 |
| 2 | Overview | `/xp4r9kc2k7q8/registration_report` | `/console/members` | `User ID` (`VNT...` / `MFX...`), `Name`, `Sponsor`, `Mobile`, `Email`, `Joining ↓`, `Total Topup`, `Status`, `Action` (`View Profile`) | Phase 3 |
| 3 | Overview | `/xp4r9kc2k7q8/today_joining` | `/console/members/today` | Same 9-column member list pre-filtered to today's registrations (UTC / configured closing tz) | Phase 3 |
| 4 | Members | `/xp4r9kc2k7q8/active_members` | `/console/members/active` | Same 9-column member list pre-filtered to `Status = Active` | Phase 3 |
| 5 | Members | `/xp4r9kc2k7q8/inactive_members` | `/console/members/inactive` | Same 9-column member list pre-filtered to `Status = Inactive` | Phase 3 |
| 6 | Finance | `/xp4r9kc2k7q8/fund_requests` | `/console/deposits/manual` | Pending manual deposits: `Date ↓`, `Name`, `User ID`, `Mobile`, `Amount`, `Transaction ID`, `Slip` (`sharp` raster / `CSP: sandbox` PDF proxy), `Action` (`Open Slip`, `Approve`, `Reject`; Maker-Checker) | Phase 3 |
| 7 | Finance | `/xp4r9kc2k7q8/fund_request_history` | `/console/deposits/manual/history` | `Request Date ↓`, `Action Date`, `Name`, `User ID`, `Mobile`, `Amount`, `Transaction ID`, `Slip`, `Status` (`Pending`/`Approved`/`Rejected`), `Remark` | Phase 3 |
| 8 | Finance | `/xp4r9kc2k7q8/usdt_fund_request_report` | `/console/deposits/usdt` | `Requested ↓`, `Name`, `User ID`, `Amount USD`, `Wallet`, `Token Hint`, `Transaction Hash`, `Confirmed`, `Ledger Entry` (legacy `credited_brtransaction_srno`), `Status` (canonical 8-state enum), `Note` / `Mismatch Detail`; Export Excel/PDF | Phase 3 |
| 9 | Finance | `/xp4r9kc2k7q8/admin_addresses` | `/console/deposits/receiver-addresses` | Dual-control treasury sweep addresses, BIP-44 `xpub` derivation metadata, and historical legacy `0x...` receiver audit registry | Phase 3 |
| 10 | Finance | `/xp4r9kc2k7q8/direct_fund_credit` | `/console/wallets/direct-credit` | Form: `username`, `amount`, `remark` (legacy `ADMIN_DIRECT`); table: `Credited On ↓`, `Member Name`, `User ID`, `Mobile`, `Amount`, `Transaction ID`, `Credited By`, `Remark`; Maker-Checker; Export Excel/PDF | Phase 3 |
| 11 | Finance | `/xp4r9kc2k7q8/topups` | `/console/packages/topups` | Form `Add Direct Topup` (`username`, `plan_type` [`Investment`/`Zero`], `amount` `min=100, step=100`); Table 1 Recent Admin Direct Topups; Table 2 Pending Topup Requests (`donate_through` ref); Export Excel/PDF | Phase 3 |
| 12 | Finance | `/xp4r9kc2k7q8/admin_create_withdrawal` | `/console/withdrawals/create` | Step 1 `user` + `Look Balance`; table: `Request No`, `Created On ↓`, `Member Name`, `User ID`, `Amount`, `Wallet`, `Type`, `Status`, `Remark`; Export Excel/PDF | Phase 3 |
| 13 | Finance | `/xp4r9kc2k7q8/withdrawals` | `/console/withdrawals/pending` | `Date ↓`, `Name`, `User ID`, `Amount`, `Charges`, `Paid Amount`, `Wallet`, `Type`, `Transaction Hash`, `Action` (`Approve`, `Reject`, Maker-Checker + **Safe Multisig `MultiSend`** batch); Export Excel/PDF | Phase 3 |
| 14 | Finance | `/xp4r9kc2k7q8/withdrawal_history` | `/console/withdrawals/history` | `Sr No`, `Requested ↓`, `Confirmed`, `Name`, `User ID`, `Amount`, `Charges`, `Paid Amount`, `Wallet`, `Type` (`Working`), `Coin`, `Transaction Hash` (BscScan link), `Status`, `Remark`; Export Excel/PDF | Phase 3 |
| 15 | Income | `/xp4r9kc2k7q8/roi_income` | `/console/commissions/roi` | Supports `?filter[username]=<uid>`; `Date ↓`, `Name`, `User ID`, `Amount`, `Remark`, `Status` (`Completed`/`LAPS`); Export Excel/PDF | Phase 3 |
| 16 | Income | `/xp4r9kc2k7q8/level_income` | `/console/commissions/level` | Supports `?filter[to_username]=<uid>`; `Date ↓`, `To Name`, `To User ID`, `From User ID`, `From Name`, `Level`, `Amount`, `Remark`, `Status` (`Completed`/`LAPS`); Export Excel/PDF | Phase 3 |
| 17 | Income | `/xp4r9kc2k7q8/salary_income` | `/console/commissions/salary` | Supports `?filter[to_username]=<uid>`; `Date ↓`, `To Name`, `To User ID`, `Amount`, `Remark`, `Status` (`Completed`/`LAPS`); Export Excel/PDF | Phase 3 |
| 18 | Income | `/xp4r9kc2k7q8/roi_compounding_report` | `/console/commissions/compounding` | `type=month` + `Apply Month`; `Transfer Date ↓`, `Period Month`, `Period End`, `User ID`, `Name`, `Original Topup`, `ROI Available`, `Compounded Amount`, `Status` (`COMPLETED`), `Remark`; Export Excel/PDF | Phase 3 |
| 19 | Support | `/xp4r9kc2k7q8/support_inbox` | `/console/support` | Search `q`, private threads list, `Broadcast to All Users` (`broadcast_title` optional, `broadcast_message` required) | Phase 3 |
| 20 | Support | `/xp4r9kc2k7q8/dashboard_popup` | `/console/content/popup` | `popup_image` (`JPG/PNG/WebP`, max `2 MB`, `sharp` `600×450px`), `On / Show` vs `Off / Hide` toggle | Phase 3 |
| 21 | Security | `/xp4r9kc2k7q8/change_password` | `/console/settings/security` | `current_password`, `new_password`, `confirm_password` + TOTP 2FA & active Admin session management | Phase 3 |
| 22 | CRM *(Drilldown)* | `/xp4r9kc2k7q8/view_profile?user=<uid>` | `/console/members/[userCode]` | Inline edit, `Block User`, `Reset Password`, `Issue Activation Code`, **read-only `Login as User` (7-step `#code=` → `__Host-vnt_m_imp`)**, `Support Chat`, pre-filtered income links, Profile + Bank/UPI/Crypto + **Admin-only per-doc KYC Review (`PAN`, `Aadhar Front`, `Aadhar Back`)** | Phase 3 |
| 23 | Support *(Drilldown)* | `/xp4r9kc2k7q8/support_chat?user=<uid>` | `/console/support/[userCode]` | Direct 1-to-1 escaped Member↔Admin chat thread with read receipts | Phase 3 |
| — | Session | `/xp4r9kc2k7q8/logout` | `POST /api/v1/admin/auth/logout` | Revokes Admin session family + sets Redis `sid_revoked` + clears `__Host-vnt_a_at` / `__Host-vnt_a_rt` | Phase 1 / 3 |

*(Additive Vantora-only Admin Console modules from [architecture.md](./architecture.md) `v3.0` — **not** legacy Ajaraa routes: `/console/commissions/runs` dry-run/trigger/history, `/console/commissions/rules` Maker-Checker DB config editor for ROI/Level/Salary/plans/fees/caps, `/console/ledger` immutable journal explorer, `/console/exports` async job downloads, `/console/settings/roles` RBAC matrix, and `/console/audit` append-only audit log + Merkle checkpoints & reconciliation dashboard.)*

---

## 6. Legacy Parity vs. Vantora Security & Integrity Upgrades

| Area | Observed Legacy Ajaraa Behavior | Vantora `v2.0` Production Baseline |
| :--- | :--- | :--- |
| **Admin Hosting & URL** | Static path `/xp4r9kc2k7q8` on shared host | Isolated **`ops.yourdomain.com`** (`(admin)/console/*`), IP/VPN allowlist on UI + API, portal `404` case-insensitively, CVE-2025-29927 header strip |
| **Admin Authentication** | Password-only (no 2FA observed) | Separate `admin_users` table, `__Host-vnt_a_at` (`SameSite=Strict`), **mandatory TOTP 2FA** w/ replay guard, Redis `revoked_before`/`sid`, RBAC |
| **Member 2FA & Tx Password** | No 2FA or Transaction Password setup/reset UI | Email-OTP step-up setup/change/reset UI, Argon2id semaphore, **`5`-attempt lockout**, optional TOTP 2FA & session revocation |
| **Genealogy Scalability** | Legacy binary + sponsor queries | **Pure binary adjacency** (`placement_id`, `position_leg`; zero `placement_path` `ltree`) + bounded **`sponsor_closure` (`depth 0..20`)** + async **`leg_volume_events` → `member_leg_volume_monthly`** |
| **USDT BEP20 Auto-Deposits** | Shared receiver wallet (`admin_addresses`) | **Unique BIP-44 `xpub`-derived static BEP20 address per user** (zero VPS keys; stops tx-hash theft), **`18` decimals (`NUMERIC(78,0)` raw wei)**, BSC **`finalized`** tag (`0.45s` blocks), canonical 8-state enum + `mismatch_detail` |
| **Withdrawal Custody & Approval** | Single-step Approve/Reject | Escrow hold + immutable destination + **Maker-Checker** + hash-bound TOTP step-up + **Safe Multisig (`MultiSend`)** Phase 1 payouts (zero VPS hot keys) |
| **Financial Ledger** | Legacy single-table `brtransaction_binary` | Immutable double-entry `ledger_transactions` + `ledger_entries` (`NUMERIC(20,6)`, 32-shard `sys_*`, `SECURITY DEFINER post_ledger_tx`, `tx_xid`, `request_hash`, zero-sum deferred trigger) |
| **Legacy Password Reset** | Risk of unverified resets / shared contact takeover | Strictly keyed on **`member_code` (`MFX...`)**, generic `200` + equalized timing, **zero masked email/phone oracle**, duplicate-contact quarantine into Path B (`24h` HMAC-SHA256 Activation Code, `5`-attempt lockout), multi-key Email-first OTP limits |
| **P2P Lookup & Email OTP** | Full receiver name / basic OTP | **Masked receiver check (`R*** S***`)** + **`15/min` rate limit**; Email OTP **HMAC-SHA256 peppered** & bound to `(user_id, purpose, payload_hash)` |
| **File Uploads (Slips / Popup)** | Payment slip (`5 MB`), popup (`2 MB`) | Manual slips: `JPG/JPEG/PNG/WEBP/PDF` max **`5 MB` app / `15 MB` proxy headroom**, magic-byte check, encrypted S3/R2/B2, **`sharp`** raster-only re-encode, **`CSP: sandbox`** PDF proxy; Popup: `JPG/PNG/WebP` max **`2 MB`**, `sharp` `600×450px` |
| **Admin Impersonation** | Unrestricted `Login as User` | **Default-deny read-only** (`GET/HEAD/OPTIONS` + `POST /api/v1/impersonation/end` only), **7-step `#code=`** handoff, non-renewable **`__Host-vnt_m_imp`** cookie, persistent banner, `audit_logs` start/end |
| **Exports (`Excel` / `PDF`)** | Direct query exports | Hardened streaming export escaping `= + - @ \t \r \n`, leading whitespace, and full-width Unicode (`＝＋－＠`) + **pure JS `PDFKit`** (no `exceljs <= 4.4.0` CVEs, no Playwright) |
| **Admin Theme** | `Dark` / `Light` / `Coral` | Vantora Obsidian Dark (default) + Warm Alabaster Light parity only (`Coral` dropped) |

---

## 7. Legacy Data Migration & Mandatory Password Reset Specification

### 7.1 Entities to Migrate (Admin Web Panel `Export Excel` Only — Gap-Aware ETL)

Because **Locked Decision #1** provides **Admin Web Panel access only** (no direct MySQL/SSH access), the local-dev ETL tracks explicit source coverage per entity and emits an automated **discrepancy report** prior to cutover:

| Migration Domain | Target Vantora Table(s) | Admin `Export Excel` Coverage & Gap Mitigation |
| :--- | :--- | :--- |
| **1. Member Accounts** | `users` | **Covered:** `legacy_user_code` (`MFX<digits>`), `full_name`, `email`, `mobile_no`, `status` (`active` / `inactive` / `blocked`), `joined_at`. New signups use `VNT<digits>`. Hard-set `must_reset_password = true`, `password_hash = NULL`, `transaction_password_hash = NULL`. Quarantine accounts with shared/duplicated emails or phones from Path A (Section 7.2). |
| **2. Network Genealogy** | `network_nodes`, `sponsor_closure`, `leg_volume_events`, `member_leg_volume_monthly` | **Partial (Gap #1):** `sponsor_id` is present in exports; **binary `placement_id` and `position_leg` (`LEFT` \| `RIGHT`) are OMITTED** from bulk member Excel sheets. ETL flags missing binary links in the discrepancy report (one-time DB dump strongly recommended before cutover!). Rebuilds **pure binary adjacency (`placement_id`, `position_leg`) — zero `placement_path` `ltree`**, bounded **`sponsor_closure` (`depth 0..20`)**, and monthly rollups via **`leg_volume_events` → `member_leg_volume_monthly`**. |
| **3. Topups / Subscriptions** | `plans`, `topups`, `subscriptions` | **Covered:** Map `Investment` and `Zero` plan types, `principal_amount`, `starts_at`, `status`, admin attribution (`By Admin` / `donate_through`), and `plan_snapshot`. |
| **4. Manual Fund Requests** | `manual_fund_requests` | **Covered (files gap):** Preserve `amount`, `external_ref` (`transaction_id`), `status`, `remark`, timestamps; slip files migrated only if archive is provided (envelope-encrypted + magic-byte checked; `sharp` raster / `CSP: sandbox` PDF). |
| **5. USDT BEP20 Fund Requests** | `usdt_deposit_intents` | **Covered:** Preserve `amount`, wallet provider, token hint, `tx_hash`, confirmation timestamps, mapped canonical 8-state enum (`created`/`opened`/`tx_submitted`/`confirmed`/`credited`/`failed`/`expired`/`rejected` + nullable `mismatch_detail`), raw wei `NUMERIC(78,0)` where known, and legacy `credited_brtransaction_srno`. |
| **6. Direct Fund Credits** | `ledger_transactions` (`metadata.source = 'ADMIN_DIRECT'`) | **Covered:** Map `ADMIN_DIRECT` credits with operator reference, `remark`, `amount`, and timestamp. |
| **7. Withdrawals & Payout Addresses** | `withdrawal_requests`, `member_payout_addresses` | **Partial (Gap #3):** Withdrawal history (`Sr No`, `gross_amount`, `fee_amount` [`0.00`], `net_amount`, `tx_hash`, `type`, `status`, `remark`) is covered; **per-user `btc_add` BEP20 binding is omitted from bulk exports**. Re-hold open escrow (`8` baseline pending). Mitigated by **member BEP20 re-bind via Email OTP during one-time password setup** (plus recommended DB dump). |
| **8. Income & Compounding Ledgers** | `income_records`, `roi_compounding_requests`, `ledger_transactions` | **Covered:** Historical **ROI Income**, **Level Income** (`0` rows expected), **Salary Income**, and **ROI Compounding** (`YYYY-MM`, `Original Topup`, `ROI Available`, `Compounded Amount`, `Status = COMPLETED`, `Remark`) with deterministic idempotency keys (`legacy:<table_name>:<legacy_pk>`). |
| **9. Opening Wallet Balances** | `ledger_accounts`, `ledger_transactions` (`tx_type = 'migration_opening_balance'`) | **Partial (Gap #2):** Bulk member exports **omit P2P-adjusted exact Fund Wallet & Working Wallet opening balances**. ETL reconstructs balances from exported inflows/outflows/P2P sheets, posts balanced double-entry journals offset against 32-way sharded **`sys_migration_opening`**, and flags ANY variance or unexplained delta in the discrepancy report (recommending a one-time DB dump before live financial cutover). |
| **10. Support Messages & Broadcasts** | `support_messages`, `admin_broadcasts` | **Gap without DB dump:** Exported only where available; otherwise re-initialized cleanly at cutover. |
| **11. Admin Receiver Addresses** | `admin_receiver_addresses` | **Covered (audit registry):** Historical legacy `0x...` addresses migrated for audit only; live Vantora deposits use per-user BIP-44 `xpub` addresses. |
| **12. Dashboard Popup & Admin KYC** | `dashboard_popups`, `kyc_submissions` | Popup config migrated (`JPG/PNG/WebP`, `<= 2 MB`, `600×450px`). Member KYC upload UI is **NOT built**; Admin `view_profile` KYC doc metadata migrated only if present in source archive. |

#### Post-ETL Discrepancy Report & Zero-Drift Cutover Gates
1. **Structural Gap Discrepancy Report (zero PII):** Enumerates exact counts of (a) members missing `placement_id`/`position_leg`, (b) P2P-adjusted wallet balance discrepancies vs. reconstructed ledger, (c) members missing `btc_add` BEP20 bindings, and (d) accounts sharing duplicated email/phone quarantined to Path B.
2. **Pre-Cutover Recommendation:** Supply a **one-time read-only legacy MySQL DB dump** (plus slip/KYC archive) prior to live financial cutover to eliminate Gaps #1–#3 completely.
3. **Member counts:** `COUNT(users)` matches freeze snapshot (baseline: `5,331` total; `2,049` Active; `3,282` Inactive; `6` Blocked — exact delta explained strictly by registrations between audit and freeze).
4. **Approved business total:** `SUM(subscriptions.principal_amount)` matches freeze snapshot (baseline: `$1,177,700.00`).
5. **Binary partition invariant:** `Left Team + Right Team == Active IDs + Inactive IDs` holds for **100%** of resolved tree nodes (pure binary adjacency; zero cycles; zero duplicate `(placement_id, position_leg)` slots).
6. **Open queue parity:** Pending manual deposits (`1` baseline), pending topups (`0`), pending withdrawals (`8`), pending USDT intents (`0`) match freeze snapshot `1:1`.
7. **Double-entry integrity:** Zero unbalanced/orphan `ledger_transactions`; `100%` of `allow_overdraft = false` accounts satisfy `cached_balance == SUM(normal-direction signed entries)` with **`0.000000`** tolerance.

---

### 7.2 Mandatory One-Time Password Reset Flow (`must_reset_password = true`)

All migrated member accounts (`MFX<digits>`) start with **`password_hash = NULL`**, **`transaction_password_hash = NULL`**, and **`must_reset_password = true`**. Legacy passwords are never copied or cracked.

> **CRITICAL SECURITY RULE — NO UNVERIFIED RESET & NO PII ENUMERATION ORACLE:**  
> - **NEVER** reset a password solely from submitting a `User ID` / `username` without out-of-band ownership proof.  
> - **NEVER** echo masked email or masked phone hints before authentication (eliminates PII enumeration / social-engineering oracle!).  
> - **ALWAYS** quarantine accounts sharing duplicated emails or phone numbers from unassisted Path A (prevents **MLM upline takeover**, where an upline registered multiple downline accounts under their own email/phone!).

#### Path A — Primary Self-Service Flow (Keyed Strictly on `member_code` · Email-First OTP)
1. Member visits **`/legacy-setup`** (alias `/activate-account`) and submits **strictly their `member_code` (`MFX<digits>`)**.
2. API **always returns an identical generic `200` response with equalized response timing** — whether the account exists, is already active, lacks contact data, or was quarantined for duplicate contact details. **Zero masked email/phone hints are ever returned.**
3. Server silently checks eligibility internally:
   - If `must_reset_password = true AND password_hash IS NULL` **AND** email is valid **AND** email/phone is **unique** (not shared across `>= 2` legacy accounts): dispatches a **CSPRNG 6–8 digit Email-first OTP**, stored **HMAC-SHA256 peppered** and bound to `(user_id, purpose = 'migration_reset', payload_hash)`.
   - **Multi-key Email-first OTP rate limits:** Enforced simultaneously per `member_code`, per normalized email hash, per client IP, and global burst bucket (`10-min` TTL, `60s` resend cooldown, max `5` verification attempts, automatic lockout on abuse).
   - If the account shares a **duplicated email or phone** with any other migrated account (or has missing/malformed contact data), server **suppresses OTP dispatch silently** and requires **Path B** (mitigates MLM upline takeover!).
4. Upon valid OTP verification, server issues a **single-use `10–15 min` setup token** bound strictly to `(user_id, purpose = 'migration_reset')`.
5. Member sets a strong new **Argon2id** login password → atomically flips `must_reset_password = false`, burns token, revokes prior sessions, logs `member.migration_password_reset` in `audit_logs`, and guides member to:
   - **Re-bind their USDT BEP20 payout address via Email OTP** (closing Admin `Export Excel` Gap #3), and
   - **Set a fresh Transaction Password** (Argon2id + Email OTP + `5`-attempt lockout) inside `/settings/security` before any Fund Wallet P2P transfer.

#### Path B — Fallback & Duplicate-Contact Quarantine Flow (24h Admin Activation Code)
Mandatory for migrated accounts with **missing, malformed, unreachable, OR duplicated/shared email or phone**:
1. Member contacts official support and completes **off-band identity verification** logged against a support ticket reference.
2. Authorized Admin operator (`activation_code:issue` RBAC permission + fresh TOTP step-up) generates an **Admin-Issued Single-Use Activation Code**:
   - **CSPRNG (`>= 256` bits entropy)**.
   - Stored **HMAC-SHA256 hashed only** (never plaintext in DB or logs).
   - Strict **`24-hour` expiry**, bound strictly to the single target `user_id`, **`5`-attempt lockout** against brute-force guessing.
   - Generating a new code automatically **invalidates** any prior unused code for that user.
   - Mandatory **`audit_logs`** entry capturing `admin_id`, `ip_address`, `target_user_id`, `reason`, `ticket_ref`, and `expires_at` (code value redacted).
3. Member enters the code on `/legacy-setup`, sets a fresh Argon2id password, atomically burns the code (`used_at` set), flips `must_reset_password = false`, and completes **BEP20 re-bind + Transaction Password setup** via Email OTP.

---

### 7.3 Strict Local Migration Hygiene (`.gitignore` & PII Policy)

- Keep **`.local-migration/`**, `*.dump`, `*.age`, `*.sql.gz`, and `*.csv` in repository root `.gitignore` **before** staging any export, dump, slip, or KYC file.
- **Zero live customer PII in Git:** Never commit, push, paste into PRs/issues, or place legacy data inside tracked paths (`docs/`, `packages/db/seeds/`, `apps/`, etc.).
- Keep `.local-migration/` encrypted at rest (`chmod 700` Linux / restricted ACLs Windows).
- Commit only **aggregate zero-PII checksums, row counts, and discrepancy reports**.
- Securely delete temporary plaintext exports from `.local-migration/` immediately after post-cutover verification and encrypted WORM backup confirmation.

---

## 8. Locked Platform Decisions & Admin-Configurable Commission Rules

### 8.1 The 4 Locked Owner Decisions (Final — Zero Open Ambiguities)

| # | Decision Domain | Locked Choice | Harmonization & Operational Safeguard |
| :---: | :--- | :--- | :--- |
| **1** | **Legacy Data Source** | **Admin Web Panel only** (no direct MySQL/SSH access) | Local-dev ETL ingests official Admin `Export Excel` sheets, documents the **3 structural gaps** (`placement_id`/`LEFT`/`RIGHT`, P2P-adjusted exact wallet balances, per-user `btc_add`), emits an automated discrepancy report, and prompts member **BEP20 re-bind via Email OTP** during one-time password setup. **One-time read-only DB dump strongly recommended before live financial cutover.** |
| **2** | **Backend-Only Commission Rules** | **Admin-configurable DB tables & UI settings** (Maker-Checker editable) | Zero hardcoded assumptions. Pre-seeded with verified Ajaraa defaults (Section 8.2) across `plans`, `system_settings`, `salary_slabs`, and `level_commission_rates`, editable strictly via `/console/commissions/rules` with Maker-Checker dual control. |
| **3** | **Admin Console Hosting** | **Isolated `ops.yourdomain.com` subdomain** (`(admin)/console/*`) | Portal host returns HTTP `404` on `/admin*`, `/console*`, and `/api/v1/admin/*` case-insensitively. Caddy enforces IP/VPN allowlisting across both UI and Admin API + strips `X-Middleware-Subrequest` (CVE-2025-29927). Single-domain env-prefix hosting removed as primary. |
| **4** | **New Member IDs & Member KYC** | New signups: **`VNT...`** (`MFX...` preserved intact) · **Member KYC upload UI NOT built** | `/register` issues `VNT<digits>`; migrated `MFX<digits>` preserved untouched. Member `/kyc` upload route explicitly excluded (matching Ajaraa `404`); Admin `/console/members/[userCode]` per-document KYC review (`PAN` / `Aadhar Front` / `Aadhar Back`) retained strictly for legacy parity. |

### 8.2 Pre-Seeded Commission & Policy Defaults (DB-Driven · Maker-Checker Editable)

| # | Rule Area | DB Table / Config Key | Pre-Seeded Ajaraa Default | Maker-Checker Editable Parameters |
| :---: | :--- | :--- | :--- | :--- |
| **1** | **Monthly ROI** | `plans.yield_rate_bps`, `system_settings` | **`7%` monthly ROI**, closing day **`11`** at **`00:00 UTC` (`05:30 IST`)**, `ROUND_DOWN` `6 dp` + `accrual_remainder NUMERIC(28,18)` | Rate per plan, tenure/maturity, holiday rules, `LAPS` triggers, principal return |
| **2** | **ROI Compounding** | `system_settings`, `roi_compounding_requests` | **`5-day` window** post-ROI credit; **blocked if any withdrawal exists in same calendar month** (`member_working FOR UPDATE` lock) | Destination mode, simple vs. compound-on-compound yield, lock-in period, early-exit rule |
| **3** | **Salary Income** | `salary_slabs`, `member_leg_volume_monthly` | **`2%` monthly**, **`30:70` / `70:30`** ratio, paid **`7th`** `00:00 UTC`; **`$2,000 → $40/mo`** & **`$5,000 → $100/mo`** | Full slab ladder below `$2,000` / above `$5,000`, carry-forward vs. reset, repeat duration, rank link |
| **4** | **Level Income** | `level_commission_rates`, `sponsor_closure` | **`0` legacy rows**; depth capped strictly at **`<= 20`** | Active depth (`1..20`), % per level, trigger event, direct/volume unlock, compression vs. `LAPS` |
| **5** | **Topups & Plans** | `plans` (`activation_fee_amount`, `rules_json`) | **`Investment`** \| **`Zero`**; `min $100`, `step $100`; pending-topup unique lock | First-topup activation fee amount/type, whether `Zero` counts for ROI/Level/Binary BV, member vs. admin visibility |
| **6** | **Earning Cap** | `plans.capping_multiplier`, `subscriptions` | Enforced atomically via `FOR UPDATE` + DB `CHECK (total_earned <= max_earning_cap)` | Cap multiplier (`2×` / `3×` / `5×` / uncapped) & included income streams |
| **7** | **Withdrawal Fee & Limits** | `system_settings` (`treasury_limits`, `maker_checker_thresholds`) | **`0%` default fee** (`Charges = 0.00`); `min $10`, `step $1`; **Safe Multisig (`MultiSend`)** Phase 1 payouts | Fee %/flat, payout days/cutoffs, daily/weekly caps, Maker-Checker USD threshold |

### 8.3 Revision Changelog (`v1.0` → `v2.0`)

| Area | `v1.0` Baseline | `v2.0` (Decisions-Locked & Deep-Review Harmonized) |
| :--- | :--- | :--- |
| **Owner Decisions** | 7 open unconfirmed rules | All 4 owner decisions locked; backend-only rules mapped to pre-seeded Maker-Checker DB config (§8.1–8.2) |
| **Admin Hosting** | Single-domain env-prefixed private folder | Strictly isolated **`ops.yourdomain.com`** (`(admin)/console/*`) matching `architecture.md` `v3.0` |
| **Genealogy Model** | Multi-tree closure + placement `ltree` | Pure binary adjacency (`placement_id`, `position_leg`; zero `placement_path` `ltree`) + bounded `sponsor_closure` (`0..20`) + async `leg_volume_events` → `member_leg_volume_monthly` |
| **Legacy Reset Security** | Masked email/phone hint before auth | Strictly `member_code` keyed, generic `200` + equalized timing, zero masked PII oracle, duplicate-contact quarantine into Path B (`24h` HMAC-SHA256 Activation Code, `5`-attempt lockout), multi-key Email-first OTP limits |
| **USDT Auto-Deposits** | Shared receiver wallet, unspecified decimals/finality | Canonical 8-state enum (`created`/`opened`/`tx_submitted`/`confirmed`/`credited`/`failed`/`expired`/`rejected` + nullable `mismatch_detail`), unique BIP-44 `xpub` per-user static BEP20 address, `18` decimals (`NUMERIC(78,0)` raw wei), BSC `finalized` tag (`0.45s` blocks), Safe Multisig (`MultiSend`) Phase 1 payouts |
| **Upload Policy** | Slip `5 MB` without proxy/PDF policy split | Manual slips: `JPG/JPEG/PNG/WEBP/PDF`, **`5 MB` app / `15 MB` proxy headroom**, `sharp` raster-only, `CSP: sandbox` PDF proxy; Popup: `JPG/PNG/WebP`, `2 MB`, `600×450px` |
| **Impersonation** | Brief banner/claim summary | Default-deny read-only (`GET/HEAD/OPTIONS` + `POST /api/v1/impersonation/end` only), 7-step `#code=` cross-subdomain handoff, non-renewable `__Host-vnt_m_imp` cookie |
| **P2P & Exports** | Unmasked lookup, basic OTP, generic ExcelJS | Masked lookup (`R*** S***`, `15/min`), HMAC-SHA256 payload-bound Email OTP, Tx Password `5`-attempt lockout, formula escaping (incl. leading whitespace & full-width `＝＋－＠`), hardened streaming export + pure JS `PDFKit` (no `exceljs <= 4.4.0`, no Playwright) |
| **Member IDs & KYC** | Open prefix & open Member KYC toggle | New signups **`VNT...`** (`MFX...` preserved); Member KYC upload UI explicitly **NOT built** (Admin `view_profile` review kept) |

---

*Authoritative `v2.0` Functional Parity Specification — harmonized with [architecture.md](./architecture.md) `v3.0` and [design-system.md](./design-system.md) `v1.2`. Any deviation from the 4 locked owner decisions, double-entry ledger isolation, `ops.yourdomain.com` Admin separation, BIP-44 `xpub` deposit custody, Safe Multisig payouts, default-deny read-only impersonation, or zero-oracle legacy setup requires explicit owner sign-off and a new document revision.*
