# Vantora Asset Management — Permanent Workspace Rules (`d:\MLM`)

Every session working in `d:\MLM` must follow these rules without exception. Full token tables, WCAG proofs, and all 11 component blueprints live in [docs/design-system.md](./docs/design-system.md).

## 1. Brand Identity & Logo Defect Guardrails
- **Brand:** Vantora Asset Management | **Tagline:** `Capital With A Global Perspective`
- **Master asset:** `VANTORA_Logo_8K_Original_Unchanged.png` (read-only reference; never mutate).
- **CRITICAL DEFECT — NEVER RENDER RASTER TAGLINE:** The master PNG contains a confirmed AI-art glyph defect reading `PERSPECT'VE` (`I` stem cut off at 8px vs 29–32px).
  - For horizontal sidebar/header lockups, crop out the tagline band (`2.25:1` ratio) and render `CAPITAL WITH A GLOBAL PERSPECTIVE` strictly in **live HTML/SVG typography**.
  - For favicons, app icons, and collapsed sidebar marks, place the isolated V-mark on a **centered transparent square canvas** (e.g., `512×512` PNG/WebP or vector SVG). Never naive square-crop the raw raster around the V-mark (clips into `VANTORA`).
  - Use unpremultiplied-alpha lossless WebP/PNG exports (`noiseFloor = 6`, never naive RGB thresholding) on dark obsidian surfaces (never opaque `#000000`); `mix-blend-mode: lighten` is solely an interim dark-only fallback.
  - For light mode (`[data-theme="light"]`), supply dedicated burnished-bronze exports (`#7c5b22`–`#9b7642`) via CSS-toggled dual-theme `<BrandLockup />` — never blind-invert with `filter: invert(1)`. Never copy `VANTORA_Logo_8K_Original_Unchanged.png` into `apps/web/public/` or serve it in production bundles.

## 2. Permanent Design System & Token Discipline
- **Single source of truth:** Define all tokens in `apps/web/src/app/globals.css` (canonical tokens + `@theme inline` directly in `globals.css` or local `./tokens.css` imported by `globals.css`, aligned with `docs/architecture.md` v3.0 & [docs/design-system.md](./docs/design-system.md) v1.2) for `:root` / `[data-theme="dark"]` default + `[data-theme="light"]` warm alabaster & burnished bronze parity.
- **Zero raw colors in JS/TS:** ESLint bans raw `#hex`, `rgb()`, `hsl()`, `oklch()`, and `oklab()` literals strictly in `apps/web/src/**/*.{ts,tsx,js,jsx}` (never `globals.css`). Use semantic CSS vars or mapped Tailwind utilities; do not chain `/opacity` onto pre-alpha `rgba(...)` border tokens.
- **Gold discipline (`H: 35°–38°` champagne gold only):**
  - Core ramp: `--gold-50: #fcf6ea` · `100: #f7e8ce` · `200: #efd3a6` · `300: #e2be88` (primary dark brand text, AAA) · `400: #cfa86e` (interactive gold, AAA) · `500: #b89360` (dominant brushed gold) · `600: #9b7642` (min AA CTA stop, `4.83:1` vs `#090806`).
  - **Never** use `--gold-700` (`#795923`) or darker for text or CTA fills behind dark ink (`3.11:1` fail). Never place white text on `--gold-400`/`--gold-500` in dark mode; use `--text-on-brand: #090806`.
  - No greenish brass, orange amber, neon crypto palettes, or generic bright SaaS blue.
- **Neutral graphite obsidian surfaces (dark default):** `--bg-canvas: #070708`, `--bg-sidebar: #0a0a0c`, `--bg-surface-1: #101012`, `--bg-surface-2: #161619`, `--bg-surface-elevated: #1c1c20`, `--bg-input: #0c0c0e`, `--bg-card-selected: #181510`.
- **Light mode parity (`[data-theme="light"]`):** Warm alabaster `#f7f5f0` / `#f1eee7` / `#ffffff`, burnished bronze primary `#896426` (`#70501b` hover), brand text `#7c5b22`, ink `#141210` / `#4a453e` / `#6d665c`. Never blind-invert dark images.
- **Typography & numeric precision:**
  - Load `Inter` (`400/500/600/700`) and `JetBrains Mono` (`400/500/600`) via `next/font/google`. Optional display serif is restricted strictly to marketing/auth lockups — **never** inside dashboard tables, nav, cards, or controls.
  - Apply **`font-variant-numeric: tabular-nums`** on every balance, currency amount, percentage, ratio, timestamp, rank count, and numeric table cell.
  - Table headers: `12px / 600`, **sentence case** (never ALL-CAPS). Sidebar eyebrows: `10–10.5px / 600 / +0.06em / uppercase`.
- **Flat hairline & zero box-soup:**
  - Strict `4px` spacing grid and nested radii (`4/6/8/12/16/9999px`).
  - `1px solid` hairlines only (`2px` reserved exclusively for `:focus-visible` ring).
  - Cards/rows/inputs carry `box-shadow: none`; shadows are strictly for floating modals/popovers/command bars.
  - Group related rows in **one** `8px`-radius hairline container separated by internal horizontal `1px` dividers — never nest card inside card.
- **Horizontal-only data tables:** Zero vertical borders, zero zebra striping, `padding: 12px 16px 12px 0`, right-aligned numeric columns, inline `font-weight: 600` emphasis over badge soup.
- **Icons:** `lucide-react` outline stroke only (`1.5px` at `14–16px`, `1.75px` at `18–20px` mode cards, `12–14px` inline info/refresh/chevron). No emojis or mixed icon packs in production UI.
- **Shell & controls:** Top chrome `40px`, sub-pane bar `44px`, sidebar `240–260px` (`28–30px` rows, `30px` circular avatar footer), settings 2-col (`224px` rail + `624px` focused column; tables/dashboards expand to `1440px`), toggle `44×24px` (`16px` thumb, `translateX(20px)`), segmented pill `28–30px`, donut ring `30–32px` SVG (`3.5–4px` stroke, `stroke-linecap: butt`, 12 o'clock start).
- **Archive references:** Structural layout baselines live in `docs/references/reference-ui-general-and-table.jpg` and `docs/references/reference-ui-models-and-controls.jpg`. Never copy screenshot text/names/content into product UI.

## 3. Third-Party Reference Separation Rule
- **Never visually clone third-party reference applications** (such as Ajaraa or any external MLM/dashboard UI).
- Replicate **only** verified business workflows, calculation rules, and domain logic, then render **100% of Member and Admin UI** through the Vantora Design System.

## 4. Next.js, TypeScript & Tailwind v4 Architecture
- **Stack:** Next.js `16+` (`>= 16.5.2`, App Router, `proxy.ts`, React `>= 19.2.4`) + TypeScript (`strict: true`, avoid `any`) + Tailwind CSS v4 (`>= 4.3.5`) with `@custom-variant dark (&:where([data-theme="dark"], [data-theme="dark"] *));`, `--elevation-*` mapped to `--shadow-*` in `@theme inline`, and `--default-transition-duration: 150ms`.
- **Components:** Default to Server Components; add `'use client'` only at interactive leaf components.
- **Fonts & Theme:** Load `Inter` + `JetBrains Mono` via `next/font/google` in `apps/web/src/app/layout.tsx` attaching `${inter.variable} ${jetbrainsMono.variable}` to `<html>`. Persist theme via **SSR `vantora_theme` cookie** (`dark` | `light`, optional `system` synced via `Sec-CH-Prefers-Color-Scheme` or cookie update) emitting `<html lang="en" data-theme={theme}>` with **zero inline `<script>`** (strict nonce CSP safe).
- **Reuse primitives:** Build shared design-system primitives strictly under `apps/web/src/components/ui/` (aligned with `docs/architecture.md` v3.0 & `docs/design-system.md` v1.2 — e.g., `BrandLockup`, `SettingsGroup`, `ModeCard`, `SegmentedToggle`, `ToggleSwitch`, `DonutProgressRing`, `DataTable` [`TanStack Table v8` + `Virtual` + `nuqs`], `BinaryTreeView` [`d3-hierarchy` SVG], `StatusChip`, `StatusStepper`, `FileDropzone`, `MonospaceField`).
- **Locked product scope:** Isolate Admin Console strictly on **`ops.*`** subdomain (host-only cookies, IP/VPN allowlist, rejected on member host). Member IDs: **`VNT...`** for new members, **`MFX...`** for migrated legacy members. **No Member-side KYC upload UI** — Admin CRM KYC review panel only. Uploads: Manual Deposit Slips `JPG/JPEG/PNG/WEBP/PDF <= 5 MB`; Dashboard Popups `JPG/PNG/WEBP <= 2 MB · 600×450px`. Deposit stepper maps 1:1 to DB enum (`created`, `opened`, `tx_submitted`, `confirmed`, `credited`, `expired`, `failed`, `rejected` + `mismatch_detail` banner).

## 5. Responsive, Motion & Accessibility Contract
- **Breakpoints:** Desktop `>= 1280px` (persistent sidebar), Tablet `768–1279px` (collapsed rail / slide-over drawer), Mobile `< 768px` (full-screen sheet, stacked vertical settings rows, `1fr` cards, `44px` min tap targets, horizontal scroll or card fallback for tables, zero page-level horizontal overflow).
- **Motion:** `150ms cubic-bezier(0.2, 0, 0, 1)` on color/border/opacity/toggle transform only. **Zero card bounce, jump, or hover scale.** Always honor `@media (prefers-reduced-motion: reduce)`.
- **A11y:** Keyboard-operable controls (`Tab`, `Enter`, `Space`, `Esc`), visible `:focus-visible` gold ring (`0 0 0 2px var(--bg-canvas), 0 0 0 4px var(--border-accent-strong)`), explicit `aria-label` on icon-only buttons, semantic ARIA roles (`switch`, `radiogroup`/`radio`, `dialog`), tooltips accessible on hover + focus + tap, and never convey financial direction or status by color alone (`+`/`−` signs + text labels).

## 6. Financial, MLM & Security Hygiene
- **Server-authoritative ledger:** All balances, deposits, withdrawals, ROI runs, referral/binary/rank commissions, and eligibility checks must be computed and validated server-side inside atomic database transactions with immutable ledger entries and idempotency keys. Never trust client-submitted amounts, rates, or ranks.
- **Exact arithmetic:** Use integer minor units or fixed-precision decimal math (`Decimal`/`NUMERIC`) for all money and percentage calculations — never binary IEEE-754 floating-point math.
- **Auth & RBAC:** Enforce explicit server-side session and role checks separating Member and Admin API routes/actions. Never expose admin data or cross-user records to unauthorized callers.
- **Privacy & secrets:** Never commit `.env` files, keys, or credentials. Keep PII (emails, phones, KYC docs, internal IDs) out of public HTML, public API payloads, logs, and client error traces.

## 7. Verification & Definition of Done
Before marking any UI or feature task complete:
1. Run typecheck, lint, and production build cleanly (report exact command results; never fabricate passes).
2. Audit changed `apps/web/src/**/*.{ts,tsx,js,jsx}` for raw `#hex`/`rgb()`/`hsl()`/`oklch()`/`oklab()` colors, chained `/opacity` on `rgba(...)` borders, missing `tabular-nums`, ALL-CAPS table headers, vertical table borders, nested box-soup, or raw `PERSPECT'VE` logo renders.
3. Verify visual rendering in **dark mode (default)**, **light mode (`[data-theme="light"]`)**, and **mobile (`< 768px`)** with zero horizontal overflow and clean focus rings.
4. Report exact verified outcomes, gaps, and blockers honestly.
