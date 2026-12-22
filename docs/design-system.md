# Vantora Asset Management — Design System & UI/UX Reference Manual

> **Status:** Permanent Source of Truth (v2.0 — Client-Approved Institutional Fintech Architecture)
> **Framework Baseline:** Next.js `>= 16.5.2` (App Router, `proxy.ts`, React `>= 19.2.4`) · Tailwind CSS `>= 4.3.5` · aligned with `docs/architecture.md` v3.0
> **Applies to:** All Member, Admin (`ops.*`), Auth, Marketing, Email, and Documentation interfaces built in `d:\MLM`
> **Workspace Enforcement:** Summarized and enforced automatically via [AGENTS.md](../AGENTS.md)
> **Source Assets:**
> - Brand Master: [VANTORA_Logo_8K_Original_Unchanged.png](../VANTORA_Logo_8K_Original_Unchanged.png)
> - **Client-Approved Dashboard Skeleton (v2.0):** [reference-client-dashboard-full.jpg](./references/reference-client-dashboard-full.jpg)
> - **Client-Approved Expanded Accordion Sidebar (v2.0):** [reference-client-sidebar-expanded.png](./references/reference-client-sidebar-expanded.png)
> - Archived Secondary Reference 1 (Settings Cards, Toggles, Editorial): [reference-ui-general-and-table.jpg](./references/reference-ui-general-and-table.jpg)
> - Archived Secondary Reference 2 (Dropdowns, Recessed Input, Donut Rings): [reference-ui-models-and-controls.jpg](./references/reference-ui-models-and-controls.jpg)

---

## 1. Design Philosophy & Institutional Character

Vantora Asset Management pairs a **client-approved modern institutional fintech dashboard architecture** (spacious `16px`-rounded outer section cards, `12px`-rounded recessed inner panels, `56px` sticky utility navbar, collapsible accordion sidebar with hollow-circle sub-items, live ticker strip, dual account panels, 7/5 analytics split, tabbed activity widget, rounded Recent Activity table, and multi-column footer) with **Vantora's Obsidian & Champagne Gold brand system** (dark obsidian default + warm alabaster & burnished bronze light-mode parity).

**Core Principles:**
1. **Spacious institutional hierarchy.** Elevated `16px` (`rounded-2xl`) section cards frame calm `12px` (`rounded-xl`) recessed inner panels (`bg-surface-2`) separated by `1px` hairlines and generous breathing room — max 2 container tiers, zero heavy drop shadows, zero uncontrolled box-soup.
2. **Gold is earned, not painted.** Brushed champagne gold (`H: 35°–38°`) signals brand identity, active navigation accents, primary CTAs, and key focal links — **never** third-party Flexy green, giant flat loud backgrounds, or neon highlights.
3. **Modern fintech typography.** `Plus Jakarta Sans` (primary UI/display) + `Inter` (fallback) + `JetBrains Mono` (IDs, hashes, codes), with mandatory `tabular-nums` on every financial figure.
4. **Honest visual restraint.** Horizontal-only table dividers, zero vertical borders, zero zebra striping, crisp hairline status chips (max 1 per row), and zero card jump/scale animations.
5. **Dark-first with full light parity.** Dark obsidian is the default experience; light mode provides a warm alabaster & burnished bronze twin with ultra-subtle `--elevation-card` depth and equivalent WCAG contrast.

### Reference Asset Governance
- **`reference-client-dashboard-full.jpg` & `reference-client-sidebar-expanded.png` (v2.0 Primary):** Establish the client-approved structural layout, typography rhythm, card rounding, `56px` utility navbar, `252px`/`68px` accordion sidebar with vertical hairline guide + `14px` hollow circle (`○`) sub-items, and 8-band dashboard composition.
- **`reference-ui-general-and-table.jpg` & `reference-ui-models-and-controls.jpg` (Archived Secondary):** Retained for settings rows, 2-column selectable mode cards, donut rings, and recessed form controls.
- **STRICT ZERO-LEAK RULE:** **Never** copy Flexy Markets green (`#084a3d` / emerald brand fills), logos, names (`Flexy Markets`, `RTX5`, `DV.net`, `support@flexymarkets.com`, etc.), or Ajaraa UI/copy into production Vantora code. Replicate **only** verified Ajaraa business workflows/calculations rendered **100%** through Vantora's Obsidian & Champagne Gold Design System.

---

## 2. Brand Identity, Logo Anatomy & Production Guardrails

### 2.1 Official Brand Metadata
| Attribute | Value |
|---|---|
| **Official Brand Name** | Vantora Asset Management |
| **Short Name / Wordmark** | `VANTORA` |
| **Descriptor Line** | `ASSET MANAGEMENT` |
| **Official Tagline** | `Capital With A Global Perspective` (rendered uppercase tracked as `CAPITAL WITH A GLOBAL PERSPECTIVE` in lockups) |
| **Primary Palette Axis** | Champagne Gold (`H: 35°–38°`) on Neutral Graphite Obsidian |

### 2.2 Master Logo Anatomy (`VANTORA_Logo_8K_Original_Unchanged.png`)
The master raster asset sits on a pure `#000000` square canvas and consists of four stacked tiers:
1. **V-Mark Monogram:** Beveled brushed-gold `V` intersected by a sweeping diagonal ribbon rising upper-right into two tapered crests.
2. **Primary Wordmark:** Classical high-contrast serif `VANTORA` using open crossbar-less `Λ` glyphs for the `A` characters.
3. **Descriptor Rule:** Widely tracked sans-serif `ASSET MANAGEMENT` flanked left and right by symmetrical gold hairline rules.
4. **Tagline Band:** Widely tracked small uppercase tagline line at the base.

### 2.3 Critical Confirmed Logo Defect Guardrail (`PERSPECT'VE`)

> **CRITICAL — MANDATORY PRODUCTION RULE**
> Pixel audit of `VANTORA_Logo_8K_Original_Unchanged.png` confirms an AI-art glyph defect in the bottom tagline: **`PERSPECT'VE`**, where the stem of the letter **`I`** is truncated at **8px** height instead of the **29–32px** height of surrounding glyphs, visually reading as an apostrophe.
>
> **NEVER render the master raster's tagline band in production UI, marketing headers, emails, PDFs, favicons, or Open Graph cards.**

### 2.4 Approved Production Export & Cropping Strategy
| Usage Slot | Approved Preparation | Prohibited Shortcut |
|---|---|---|
| **Horizontal Sidebar / Header Lockup** | Crop out the defective bottom tagline band completely (maintain `2.25:1` ratio enclosing V-mark + `VANTORA` + `ASSET MANAGEMENT`), export transparent PNG/WebP or SVG, and render `CAPITAL WITH A GLOBAL PERSPECTIVE` in **live HTML/SVG typography** when a tagline is desired. | Rendering the raw PNG with `PERSPECT'VE` visible, even at small sizes. |
| **Favicon, App Icon, Collapsed Sidebar (`<= 48px`)** | Isolate the **V-mark monogram** onto a **centered transparent square canvas** (e.g., `512×512` PNG/WebP, plus clean vector SVG / `32×32` & `180×180` icons). | Naive square-cropping the raw raster tightly around the V-mark — doing so clips vertically into the `VANTORA` wordmark. |
| **Dark Surface Integration (`#070708` / `#0a0a0c`)** | Always prefer a **true alpha-transparent PNG/WebP or SVG export** so zero background rectangle appears. | Dropping an opaque `#000000` raster onto `#0a0a0c` sidebar or `#101012` card, which exposes a visible black rectangle seam. |
| **Interim Seam Fallback** | Only while awaiting a final transparent export during early prototyping, apply `mix-blend-mode: lighten` on dark-only containers so `#000000` drops out optically. | Shipping `mix-blend-mode: lighten` on light-mode surfaces or as a permanent replacement for proper transparent assets. |

#### Reproducible Master-Asset Crop Spec (`VANTORA_Logo_8K_Original_Unchanged.png` → `apps/web/public/brand/`)
Measured directly from the read-only `8192×8192` RGB master PNG (`color_type=2`, never mutate the source file):
- **Band 1 — V-Mark Monogram:** `x=2925..5493` (`2569px`), `y=2652..4044` (`1393px`)
- **Band 2 — `VANTORA` Wordmark:** `x=1186..7107` (`5922px`), `y=4279..4877` (`599px`)
- **Band 3 — `ASSET MANAGEMENT` + Rules:** `x=1009..7222` (`6214px`), `y=5057..5229` (`173px`)
- **Clean Gap (`y=5250..5450`):** max RGB channel value `6` (near-pure `#000000`, zero glyph pixels)
- **Band 4 — Defective `PERSPECT'VE` Tagline (EXCLUDE):** `x=1474..6738` (`5265px`), `y=5467..5599` (`133px`)

| Output File (`apps/web/public/brand/`) | Exact Crop / Canvas Procedure (`sharp` & PIL Bounds) | Purpose |
|---|---|---|
| `vantora-lockup-cropped-transparent.webp` *(+ `.png` copy)* | `sharp.extract({ left: 910, top: 2550, width: 6410, height: 2848 })` — equivalent PIL box `(910, 2550, 7320, 5398)` (ratio `2.2507:1`, clears `5229` by `+169px`, stops `-69px` above defective `5467`). Run **luminance/max-channel alpha unpremultiplication** (`noiseFloor = 6`), then export downscaled `720×320` @2× as **lossless WebP** (`lossless: true, alphaQuality: 100`) plus a `.png` archival/fallback copy. | Primary dark-mode sidebar/header lockup |
| `vantora-vmark-transparent-512.png` *(+ `.webp` copy)* | Extract V-mark first via `sharp.extract({ left: 2860, top: 2588, width: 2698, height: 1520 })` — PIL box `(2860, 2588, 5558, 4108)` — **then** center onto a fresh transparent `2800×2800` square canvas, apply the same unpremultiplied alpha matte (`noiseFloor = 6`), and resize to `512×512` (never naive square-crop the raw raster — `±1450px` vertically from center hits `y=4798` inside `VANTORA`). | Collapsed sidebar, avatar crest, base icon |
| `favicon-32.png` / `apple-touch-icon-180.png` | Downscale from `vantora-vmark-transparent-512.png` (`apple-touch-icon` composited onto `#0a0a0c` obsidian square). | Browser tabs & home-screen icons |
| `vantora-lockup-light-bronze.webp` / `vantora-vmark-light-bronze-512.png` *(+ `.png`/`.webp` copies)* | Dedicated burnished-bronze tonal remap (`#7c5b22`–`#9b7642` ramp, unpremultiplied alpha, lossless WebP `lossless: true, alphaQuality: 100` + PNG) derived from the cropped masters — never CSS `filter: invert(1)`. | Light-mode (`[data-theme="light"]`) warm alabaster surfaces |

> **Alpha Matte Pipeline Rule (No Naive RGB Thresholding):** Do **not** cut out `#000000` with naive RGB hard-thresholding (`r+g+b < T`), which produces jagged dark-halo fringes around brushed-gold bevel edges. Compute `alpha = clamp((max(R, G, B) - noiseFloor) / (255 - noiseFloor), 0, 1)` with **`noiseFloor = 6`** (matching the clean gap measurement), **unpremultiply RGB** (`channel = min(255, round(raw / alpha))` where `alpha > 0`), and export WebP with **`lossless: true, alphaQuality: 100`** alongside PNG copies so edges remain razor-clean on both obsidian and alabaster surfaces.

> **Docker Build Hygiene (`.dockerignore`):** Add `VANTORA_Logo_8K_Original_Unchanged.png` (`~2.4 MB` raw master containing the defective tagline) to `.dockerignore` so production container images only package derived assets inside `apps/web/public/brand/`.

### 2.5 Logo Sizing Floors, Dual-Theme Lockup & Do/Don't Rules
- **Minimum V-mark height:** `24px` (`28–32px` recommended in collapsed sidebar rails).
- **Minimum horizontal lockup width:** `140px` (`168–200px` recommended in primary `240–260px` sidebar headers).
- **Minimum clear space:** Equal to `0.5×` the V-mark cap height on all four sides.
- **Do not** recolor the V-mark to neon yellow, orange amber, flat white, or greenish brass; **do not** stretch, skew, rotate, outline, or place heavy drop shadows behind the logo.
- **Light-mode logo rule:** On warm alabaster (`#f7f5f0` / `#ffffff`) surfaces, supply the dedicated burnished-bronze variant (`#7c5b22`–`#9b7642` tonal range) or place the champagne-gold transparent lockup inside an intentional obsidian crest tile.
- **Zero-Flash Dual-Theme `<BrandLockup />`:** Render both dark champagne-gold and light burnished-bronze `<img>` elements inside `apps/web/src/components/ui/brand-lockup.tsx` and toggle visibility purely via CSS rules scoped to `[data-theme="light"]` (never client JS theme checks, ensuring zero SSR hydration mismatch or theme-switch flash).

```tsx
// apps/web/src/components/ui/brand-lockup.tsx
// CSS-toggled dual-theme lockup: zero SSR flash, tagline rendered strictly as live text
export function BrandLockup({ width = 180, showTagline = true }: { width?: number; showTagline?: boolean }) {
  const height = Math.round(width / 2.25);
  return (
    <div className="flex flex-col items-start gap-1">
      <img
        src="/brand/vantora-lockup-cropped-transparent.webp"
        alt="Vantora Asset Management"
        width={width}
        height={height}
        className="brand-lockup-dark h-auto select-none"
        style={{ width, aspectRatio: "2.25 / 1" }}
      />
      <img
        src="/brand/vantora-lockup-light-bronze.webp"
        alt="Vantora Asset Management"
        width={width}
        height={height}
        className="brand-lockup-light h-auto select-none"
        style={{ width, aspectRatio: "2.25 / 1" }}
      />
      {showTagline ? (
        <span className="text-[10px] font-medium uppercase tracking-[0.22em] text-foreground-tertiary">
          Capital With A Global Perspective
        </span>
      ) : null}
    </div>
  );
}

/* globals.css dual-theme toggle rules (zero JS dependency):
.brand-lockup-light { display: none; }
[data-theme="light"] .brand-lockup-dark { display: none; }
[data-theme="light"] .brand-lockup-light { display: block; }
*/
```

---

## 3. Brand Color Science & Sampled Gold Spectrum

All gold tokens are locked strictly within hue **`H: 35°–38°`** (champagne gold) — deliberately balanced to read as **neither greenish brass** (`H > 42°`) **nor orange amber** (`H < 30°`).

| Token | Hex | Approx. Role & Provenance | Contrast vs `#070708` / `#1c1c20` | Contrast vs `#090806` (On-Brand Ink) | Allowed Usage |
|---|---|---|---|---|---|
| `--gold-50` | `#fcf6ea` | Pale ivory-champagne peak tint | — | `18.60:1` | Rare shimmer highlights, specular stops |
| `--gold-100` | `#f7e8ce` | Soft champagne highlight | — | `16.58:1` | Specular gradient edges, light hover tint |
| `--gold-200` | `#efd3a6` | V-mark sustained specular highlight (peak patch `#fae0b8`) | — | `13.86:1` | Rich gradient start, 1px sheen midpoint, icon highlight |
| `--gold-300` | `#e2be88` | Luminous champagne | `11.46:1` / `9.67:1` (**AAA**) | `11.40:1` | **Primary dark-mode brand text**, links, active headings |
| `--gold-400` | `#cfa86e` | Refined brushed interactive gold | `9.09:1` / `7.67:1` (**AAA**) | `9.04:1` | Interactive icons, focus borders, hover text, primary CTA middle stop |
| `--gold-500` | `#b89360` | **Dominant brushed gold** (sampled from V-mark & `VANTORA` wordmark) | `7.08:1` / `5.97:1` (**AA/AAA**) | `7.04:1` | Toggle ON track, primary brand solid, gradient end |
| `--gold-600` | `#9b7642` | Antique gold | `4.86:1` / `4.10:1` | `4.83:1` (**AA min**) | **Minimum AA dark-ink CTA gradient stop** (with `#090806`) |
| `--gold-700` | `#795923` | Deep bronze | — | `3.11:1` (**FAIL text**) | **Decorative / bevel / divider ONLY** — never text or CTA fill behind dark ink |
| `--gold-800` | `#573c0e` | Dark bevel shadow | — | — | Decorative logo/bevel depth only |
| `--gold-900` | `#33230a` | Deep obsidian bronze well | — | — | Decorative recessed emblem backdrop / subtle radial glow |

> **Chromatic Restraint Rule:** Do not introduce third-party Flexy green (`#084a3d` / emerald brand buttons/logos), neon cyan, electric purple, hot pink, bright crypto-lime, or generic SaaS cobalt blue (`#2563eb`). All status hues remain desaturated and institutional; `--status-success-*` is reserved strictly for semantic positive/completed/verified/gain states — never primary brand buttons, active nav fills, or logo emblems.

---

## 4. Production CSS Custom Properties & Tailwind v4 Bridge

Define this token layer in **`apps/web/src/app/globals.css`** (canonical tokens + `@theme inline` directly in `globals.css`, or in a local `./tokens.css` imported by `globals.css` — aligned with `docs/architecture.md` v3.0 so Member and Admin UI share one single app-local source of truth). Baseline stack: **Next.js `>= 16.5.2`** (`proxy.ts`, React `>= 19.2.4`) and **Tailwind CSS `>= 4.3.5`**.

> **ESLint Raw-Color Scope Rule:** Configure ESLint to forbid raw `#hex`, `rgb()`, `hsl()`, `oklch()`, and `oklab()` color literals strictly inside **`apps/web/src/**/*.{ts,tsx,js,jsx}`** — **never** `globals.css` (where canonical semantic tokens are declared).

```css
@import "tailwindcss";
@custom-variant dark (&:where([data-theme="dark"], [data-theme="dark"] *));

/* ==========================================================================
   Vantora Asset Management — Design Tokens v2.0
   Dark-First Default (:root & [data-theme="dark"]) + Light Mode Parity
   ========================================================================== */

:root,
[data-theme="dark"] {
  color-scheme: dark;

  /* 1. Brand Gold Spectrum (strictly H: 35°–38° champagne gold) */
  --gold-50: #fcf6ea;
  --gold-100: #f7e8ce;
  --gold-200: #efd3a6; /* V-mark sustained specular highlight; peak patch #fae0b8 */
  --gold-300: #e2be88; /* Primary dark-mode brand text (9.67:1–11.46:1 AAA) */
  --gold-400: #cfa86e; /* Refined brushed interactive gold (7.67:1–9.09:1 AAA) */
  --gold-500: #b89360; /* Dominant sampled brushed gold (5.97:1–7.08:1 AA/AAA) */
  --gold-600: #9b7642; /* Antique gold; min AA CTA gradient stop (4.83:1 vs #090806) */
  --gold-700: #795923; /* Deep bronze — decorative/bevel ONLY */
  --gold-800: #573c0e; /* Dark bevel shadow */
  --gold-900: #33230a; /* Deep obsidian bronze well */

  /* Semantic Brand Surface Parity (identical variable names in dark & light) */
  --brand-primary: var(--gold-500);       /* #b89360 — 5.97–7.08:1 on dark, 7.04:1 vs #090806 */
  --brand-primary-hover: var(--gold-400); /* #cfa86e — 7.67–9.09:1 on dark, 9.04:1 vs #090806 */
  --brand-interactive: var(--gold-400);   /* #cfa86e — interactive icons, links, accents */
  --brand-highlight: var(--gold-200);     /* #efd3a6 — specular highlight / sheen */

  /* 2. Neutral Graphite Obsidian Surfaces (zero muddy brown cast) */
  --bg-canvas: #070708;
  --bg-sidebar: #0a0a0c;
  --bg-surface-1: #101012;
  --bg-surface-2: #161619;
  --bg-surface-elevated: #1c1c20;
  --bg-input: #0c0c0e;
  --bg-hover: #1b1b20;
  --bg-active: #22211e;
  --bg-card-selected: #181510;
  --bg-scrim: rgba(0, 0, 0, 0.72);

  /* 3. Hairline Borders (always 1px solid; 2px reserved for focus ring only) */
  --border-subtle: rgba(255, 255, 255, 0.06);
  --border-default: rgba(255, 255, 255, 0.10);
  --border-strong: rgba(255, 255, 255, 0.18);
  --border-accent: rgba(207, 168, 110, 0.30);
  --border-accent-strong: rgba(207, 168, 110, 0.58); /* 3.38–3.61:1 non-text UI contrast */

  /* 4. Text Hierarchy (WCAG verified) */
  --text-primary: #f3f1ec;   /* 15.05:1–17.84:1 AAA */
  --text-secondary: #b6b1a8; /*  7.96:1–9.44:1 AAA  */
  --text-tertiary: #8d877d;  /*  4.77:1–5.65:1 AA   */
  --text-disabled: #5e5a54;  /* Non-interactive disabled only */
  --text-on-brand: #090806;  /*  4.83:1–13.86:1 on gold-600..gold-200 */
  --text-brand: #e2be88;     /*  9.67:1–11.46:1 AAA */

  /* 5. Financial Status Semantics (restrained institutional tones) */
  --status-success-text: #52c99c;
  --status-success-solid: #3fb68b;
  --status-success-ring: var(--status-success-solid); /* 6.69–7.93:1 on dark surfaces */
  --status-success-bg: #10231c;
  --status-success-border: rgba(63, 182, 139, 0.32);
  --status-success-ink: #071610;

  --status-warning-text: #f0a243;
  --status-warning-solid: #e09131;
  --status-warning-ring: var(--status-warning-solid); /* 6.68–7.92:1 on dark surfaces */
  --status-warning-bg: #281a0b;
  --status-warning-border: rgba(240, 162, 67, 0.34);
  --status-warning-ink: #170e04;

  --status-danger-text: #ea847c;
  --status-danger-solid: #b5443c;
  --status-danger-ring: var(--status-danger-text);    /* 6.54–7.76:1 crisp stroke arc */
  --status-danger-bg: #271413;
  --status-danger-border: rgba(234, 132, 124, 0.32);
  --status-danger-ink: #fdf3f2;

  --status-info-text: #8fb7dc;
  --status-info-solid: #709ec9;
  --status-info-ring: var(--status-info-solid);       /* 6.00–7.12:1 on dark surfaces */
  --status-info-bg: #121d27;
  --status-info-border: rgba(143, 183, 220, 0.30);
  --status-info-ink: #08131d;

  /* 6. Brand Gradients (reserved strictly for CTAs, V-mark & 1px sheen) */
  --brand-gradient: linear-gradient(135deg, #e2be88 0%, #cfa86e 48%, #b89360 100%);
  --brand-gradient-rich: linear-gradient(135deg, #efd3a6 0%, #cfa86e 40%, #b89360 72%, #9b7642 100%);
  --brand-gradient-sheen: linear-gradient(90deg, transparent 0%, rgba(239, 211, 166, 0.55) 50%, transparent 100%);

  /* 7. Controls, Rings & Focus */
  --toggle-track-off: #26262b;
  --toggle-track-on: var(--brand-primary);
  --toggle-thumb: #f3f1ec;
  --toggle-thumb-on: #090806;
  --ring-track: rgba(255, 255, 255, 0.08);
  --ring-brand: var(--gold-400);                      /* 7.67–9.09:1 on dark surfaces */
  --ring-warning: var(--status-warning-ring);
  --ring-danger: var(--status-danger-ring);
  --focus-ring: 0 0 0 2px var(--bg-canvas), 0 0 0 4px var(--border-accent-strong);

  /* 8. Elevation (dark cards flat; light cards ultra-subtle --elevation-card; shadows for floating layers) */
  --elevation-none: none;
  --elevation-card: none;
  --elevation-popover: 0 12px 32px rgba(0, 0, 0, 0.52), 0 0 0 1px var(--border-default);
  --elevation-modal: 0 24px 64px rgba(0, 0, 0, 0.68), 0 0 0 1px var(--border-default);
  --elevation-elevated: var(--elevation-popover);
  --elevation-card-active: inset 0 1px 0 rgba(239, 211, 166, 0.14); /* Optional 1px top sheen; zero lift */

  /* 9. Spacing (strict 4px base grid) */
  --space-0-5: 2px;
  --space-1: 4px;
  --space-1-5: 6px;
  --space-2: 8px;
  --space-2-5: 10px;
  --space-3: 12px;
  --space-4: 16px;
  --space-5: 20px;
  --space-6: 24px;
  --space-8: 32px;
  --space-10: 40px;
  --space-20: 80px;

  /* 10. Radii (v2.0 aligned 1:1 with Tailwind v4 rounded-* utilities) */
  --radius-xs: 4px;
  --radius-sm: 4px;
  --radius-md: 6px;
  --radius-lg: 8px;     /* Controls, pills, inputs (rounded-lg) */
  --radius-xl: 12px;    /* Recessed inner panels, ticker cards (rounded-xl) */
  --radius-2xl: 16px;   /* Outer elevated section cards (rounded-2xl) */
  --radius-full: 9999px;

  /* 11. Layout Dimensions (v2.0 Institutional Shell) */
  --topbar-height: 56px;
  --subbar-height: 44px;
  --sidebar-width: 252px;
  --sidebar-collapsed-width: 68px;
  --settings-nav-width: 224px;
  --settings-content-max: 624px;
  --dashboard-content-max: 1440px;

  /* 12. Motion */
  --ease-standard: cubic-bezier(0.2, 0, 0, 1);
  --duration-fast: 150ms;
  --duration-base: 200ms;

  /* 13. Z-Index Stack */
  --z-base: 0;
  --z-sticky: 20;
  --z-chrome: 30;
  --z-drawer: 40;
  --z-modal: 50;
  --z-popover: 60;
  --z-toast: 70;
}

/* ==========================================================================
   Light Theme Parity — Warm Alabaster & Burnished Bronze
   ========================================================================== */
[data-theme="light"] {
  color-scheme: light;

  /* Neutral Warm Alabaster Surfaces */
  --bg-canvas: #f7f5f0;
  --bg-sidebar: #f1eee7;
  --bg-surface-1: #ffffff;
  --bg-surface-2: #f9f8f5;
  --bg-surface-elevated: #ffffff;
  --bg-input: #f4f1ea;
  --bg-hover: #eae6dd;
  --bg-active: #ebe5d8;
  --bg-card-selected: #f6efe2;
  --bg-scrim: rgba(20, 18, 16, 0.36);

  /* Crisp Warm Hairlines */
  --border-subtle: rgba(20, 18, 16, 0.07);
  --border-default: rgba(20, 18, 16, 0.12);
  --border-strong: rgba(20, 18, 16, 0.22);
  --border-accent: rgba(137, 100, 38, 0.34);
  --border-accent-strong: rgba(137, 100, 38, 0.85); /* 3.31–3.94:1 across ALL 8 light surfaces */

  /* Ink Hierarchy (WCAG verified) */
  --text-primary: #141210;   /* 17.15:1–18.69:1 AAA */
  --text-secondary: #4a453e; /*  8.19:1–9.49:1 AAA  */
  --text-tertiary: #6d665c;  /*  4.89:1–5.67:1 AA   */
  --text-disabled: #9c9489;  /* Non-interactive disabled only */
  --text-on-brand: #fdfaf4;  /*  5.15:1 AA on #896426, 7.07:1 on #70501b */
  --text-brand: #7c5b22;     /*  4.96:1–6.22:1 AA   */

  /* Burnished Bronze Primary (WCAG AA on warm alabaster) */
  --brand-primary: #896426;
  --brand-primary-hover: #70501b;
  --brand-interactive: #7c5b22; /* 4.96–6.22:1 across all light surfaces */
  --brand-highlight: #9b7642;   /* 3.30–4.15:1 non-text highlight / sheen */
  --brand-gradient: linear-gradient(135deg, #896426 0%, #7c5b22 55%, #70501b 100%);
  --brand-gradient-rich: linear-gradient(135deg, #9b7642 0%, #896426 48%, #70501b 100%);
  --brand-gradient-sheen: linear-gradient(90deg, transparent 0%, rgba(137, 100, 38, 0.32) 50%, transparent 100%);

  /* Financial Status Semantics (light surface pairs) */
  --status-success-text: #166547;
  --status-success-solid: #1f7a57;
  --status-success-ring: var(--status-success-solid); /* 4.20–5.28:1 on light surfaces */
  --status-success-bg: #e8f5ef;
  --status-success-border: rgba(22, 101, 71, 0.28);
  --status-success-ink: #fdfaf4;

  --status-warning-text: #8a510c;
  --status-warning-solid: #b46d16;
  --status-warning-ring: var(--status-warning-solid); /* 3.26–4.09:1 on light surfaces */
  --status-warning-bg: #fcf2e3;
  --status-warning-border: rgba(138, 81, 12, 0.28);
  --status-warning-ink: #fdfaf4;

  --status-danger-text: #942c24;
  --status-danger-solid: #b5443c;
  --status-danger-ring: var(--status-danger-solid);   /* 4.34–5.44:1 on light surfaces */
  --status-danger-bg: #fceceb;
  --status-danger-border: rgba(148, 44, 36, 0.28);
  --status-danger-ink: #fdfaf4;

  --status-info-text: #1f5580;
  --status-info-solid: #2f6f9f;
  --status-info-ring: var(--status-info-solid);       /* 4.30–5.39:1 on light surfaces */
  --status-info-bg: #e9f2fa;
  --status-info-border: rgba(31, 85, 128, 0.28);
  --status-info-ink: #fdfaf4;

  /* Controls, Rings & Focus */
  --toggle-track-off: #d6d0c4;
  --toggle-track-on: var(--brand-primary);
  --toggle-thumb: #ffffff;
  --toggle-thumb-on: #fdfaf4;
  --ring-track: rgba(20, 18, 16, 0.10);
  --ring-brand: var(--brand-primary);                 /* 4.27–5.36:1 on light surfaces */
  --ring-warning: var(--status-warning-ring);
  --ring-danger: var(--status-danger-ring);
  --focus-ring: 0 0 0 2px var(--bg-canvas), 0 0 0 4px var(--border-accent-strong);

  /* Soft Light Elevation (ultra-subtle card depth + floating layers; mapped via @theme inline to --shadow-*) */
  --elevation-none: none;
  --elevation-card: 0 1px 2px rgba(20, 18, 16, 0.04), 0 1px 3px rgba(20, 18, 16, 0.03);
  --elevation-popover: 0 12px 28px rgba(20, 18, 16, 0.12), 0 0 0 1px var(--border-default);
  --elevation-modal: 0 24px 56px rgba(20, 18, 16, 0.18), 0 0 0 1px var(--border-default);
  --elevation-elevated: var(--elevation-popover);
  --elevation-card-active: inset 0 1px 0 rgba(137, 100, 38, 0.14); /* Optional 1px top sheen; zero lift */
}

/* ==========================================================================
   Tailwind v4 Semantic Token Bridge (complete — zero arbitrary hex/vars needed)
   ========================================================================== */
@theme inline {
  /* Surfaces */
  --color-canvas: var(--bg-canvas);
  --color-sidebar: var(--bg-sidebar);
  --color-surface-1: var(--bg-surface-1);
  --color-surface-2: var(--bg-surface-2);
  --color-surface-elevated: var(--bg-surface-elevated);
  --color-input: var(--bg-input);
  --color-hover: var(--bg-hover);
  --color-active: var(--bg-active);
  --color-card-selected: var(--bg-card-selected);
  --color-scrim: var(--bg-scrim);

  /* Hairline Borders */
  --color-border-subtle: var(--border-subtle);
  --color-border-default: var(--border-default);
  --color-border-strong: var(--border-strong);
  --color-border-accent: var(--border-accent);
  --color-border-accent-strong: var(--border-accent-strong);

  /* Text Hierarchy */
  --color-foreground: var(--text-primary);
  --color-foreground-secondary: var(--text-secondary);
  --color-foreground-tertiary: var(--text-tertiary);
  --color-foreground-disabled: var(--text-disabled);

  /* Brand Semantics */
  --color-brand: var(--text-brand);
  --color-brand-primary: var(--brand-primary);
  --color-brand-primary-hover: var(--brand-primary-hover);
  --color-brand-interactive: var(--brand-interactive);
  --color-brand-highlight: var(--brand-highlight);
  --color-on-brand: var(--text-on-brand);

  /* Gold Scale */
  --color-gold-50: var(--gold-50);
  --color-gold-100: var(--gold-100);
  --color-gold-200: var(--gold-200);
  --color-gold-300: var(--gold-300);
  --color-gold-400: var(--gold-400);
  --color-gold-500: var(--gold-500);
  --color-gold-600: var(--gold-600);
  --color-gold-700: var(--gold-700);
  --color-gold-800: var(--gold-800);
  --color-gold-900: var(--gold-900);

  /* Financial Status Semantics */
  --color-status-success-bg: var(--status-success-bg);
  --color-status-success-text: var(--status-success-text);
  --color-status-success-border: var(--status-success-border);
  --color-status-success-solid: var(--status-success-solid);
  --color-status-success-ring: var(--status-success-ring);
  --color-status-success-ink: var(--status-success-ink);

  --color-status-warning-bg: var(--status-warning-bg);
  --color-status-warning-text: var(--status-warning-text);
  --color-status-warning-border: var(--status-warning-border);
  --color-status-warning-solid: var(--status-warning-solid);
  --color-status-warning-ring: var(--status-warning-ring);
  --color-status-warning-ink: var(--status-warning-ink);

  --color-status-danger-bg: var(--status-danger-bg);
  --color-status-danger-text: var(--status-danger-text);
  --color-status-danger-border: var(--status-danger-border);
  --color-status-danger-solid: var(--status-danger-solid);
  --color-status-danger-ring: var(--status-danger-ring);
  --color-status-danger-ink: var(--status-danger-ink);

  --color-status-info-bg: var(--status-info-bg);
  --color-status-info-text: var(--status-info-text);
  --color-status-info-border: var(--status-info-border);
  --color-status-info-solid: var(--status-info-solid);
  --color-status-info-ring: var(--status-info-ring);
  --color-status-info-ink: var(--status-info-ink);

  /* Rings */
  --color-ring-track: var(--ring-track);
  --color-ring-brand: var(--ring-brand);
  --color-ring-warning: var(--ring-warning);
  --color-ring-danger: var(--ring-danger);

  /* Typography (v2.0: Plus Jakarta Sans primary + Inter fallback + JetBrains Mono) */
  --font-sans: var(--font-plus-jakarta-sans), var(--font-inter), "Plus Jakarta Sans", "Inter", ui-sans-serif, system-ui, sans-serif;
  --font-mono: var(--font-jetbrains-mono), "JetBrains Mono", ui-monospace, monospace;

  /* Radii (v2.0 aligned 1:1 with Tailwind v4 rounded-sm/md/lg/xl/2xl/full) */
  --radius-xs: 4px;
  --radius-sm: 4px;
  --radius-md: 6px;
  --radius-lg: 8px;
  --radius-xl: 12px;
  --radius-2xl: 16px;
  --radius-full: 9999px;

  /* Elevation (distinct --elevation-* sources eliminate self-referencing --shadow-* declarations) */
  --shadow-none: none;
  --shadow-card: var(--elevation-card);
  --shadow-popover: var(--elevation-popover);
  --shadow-modal: var(--elevation-modal);
  --shadow-elevated: var(--elevation-elevated);
  --shadow-card-active: var(--elevation-card-active);

  /* Motion (defaults transition-* utilities to 150ms; explicit duration vars use duration-(--duration-fast)) */
  --ease-standard: cubic-bezier(0.2, 0, 0, 1);
  --default-transition-duration: 150ms;
  --duration-fast: 150ms;
  --duration-base: 200ms;
}

/* CSS-toggled dual-theme brand lockups (zero SSR flash) */
.brand-lockup-light {
  display: none;
}
[data-theme="light"] .brand-lockup-dark {
  display: none;
}
[data-theme="light"] .brand-lockup-light {
  display: block;
}

/* Global numeric precision & motion safety */
.tabular-nums,
table td[data-numeric="true"],
table th[data-numeric="true"],
[data-metric] {
  font-variant-numeric: tabular-nums;
}

@media (prefers-reduced-motion: reduce) {
  *,
  *::before,
  *::after {
    animation-duration: 0.01ms !important;
    animation-iteration-count: 1 !important;
    transition-duration: 0.01ms !important;
    scroll-behavior: auto !important;
  }
}
```

#### Tailwind v4 Utility Quick Reference
| CSS Variable | Generated Tailwind v4 Utility Examples |
|---|---|
| `--bg-surface-1` / `--text-primary` / `--border-default` | `bg-surface-1`, `text-foreground`, `border-border-default` |
| `--brand-primary` / `--brand-primary-hover` / `--text-on-brand` | `bg-brand-primary`, `hover:bg-brand-primary-hover`, `text-on-brand` |
| `--brand-interactive` / `--brand-highlight` | `text-brand-interactive`, `text-brand-highlight` |
| `--status-*-bg` / `text` / `border` / `solid` / `ring` / `ink` | `bg-status-success-bg`, `text-status-danger-text`, `border-status-warning-border`, `bg-status-info-solid`, `stroke-status-success-ring`, `text-status-success-ink` |
| `--ring-track` / `--ring-brand` / `--ring-warning` / `--ring-danger` | `stroke-ring-track`, `stroke-ring-brand`, `stroke-ring-warning`, `stroke-ring-danger` |
| `--radius-xs` .. `--radius-full` | `rounded-xs` (`4px`), `rounded-sm` (`4px`), `rounded-md` (`6px`), `rounded-lg` (`8px`), `rounded-xl` (`12px`), `rounded-2xl` (`16px`), `rounded-full` |
| `--elevation-card` / `--elevation-popover` / `--elevation-modal` / `--elevation-elevated` / `--elevation-card-active` | Mapped via `@theme inline` to `--shadow-*` → `shadow-card`, `shadow-popover`, `shadow-modal`, `shadow-elevated`, `shadow-card-active` |
| `--ease-standard` / `--default-transition-duration` / `--duration-fast` (`150ms`) | `ease-standard`, default `150ms` on `transition-*`, or `duration-150` / `duration-(--duration-fast)` |

> **Pre-Alpha Border Opacity Warning:** Do **not** chain Tailwind slash opacity modifiers (e.g., `/50`, such as `border-border-accent-strong/50`) onto pre-alpha `rgba(...)` border tokens, because CSS `color-mix()` multiplies the alpha values together (`0.58 × 0.50 = 0.29`), silently dropping non-text UI contrast below the WCAG 1.4.11 `3:1` threshold. Always use the defined token step (`border-subtle` / `border-default` / `border-strong` / `border-accent` / `border-accent-strong`).

### Theme Switching Contract (Strict CSP & Zero-FOUC SSR Cookie)
- Standardize exclusively on the **SSR `vantora_theme` cookie** (`"dark"` | `"light"`, `Path=/; SameSite=Lax; Secure; Max-Age=31536000`) read on the server in `apps/web/src/app/layout.tsx` to emit `<html lang="en" data-theme={theme}>` with **zero inline `<script>`** — fully compatible with strict nonce-based CSP (`script-src 'nonce-...' 'strict-dynamic'`).
- `@custom-variant dark (&:where([data-theme="dark"], [data-theme="dark"] *));` binds Tailwind v4 `dark:*` utilities directly to the SSR `data-theme` attribute so `dark:*` never drifts to the OS `prefers-color-scheme` media query.
- **Never** inject an inline theme-bootstrap `<script>` or rely on client-only `localStorage` for initial paint.
- **Optional `system` preference:** Accept `"system"` in the user preference UI; resolve it server-side via the `Sec-CH-Prefers-Color-Scheme` client hint header (`Accept-CH` emitted by Caddy / Next.js `>= 16.5.2` `proxy.ts`) or sync via a lightweight Client Component listener that updates the `vantora_theme` cookie through a Server Action / API call and triggers `router.refresh()`.
- **Font variable wiring:** Always attach `${plusJakartaSans.variable} ${inter.variable} ${jetbrainsMono.variable}` onto `<html>` so `--font-sans` (`Plus Jakarta Sans` → `Inter` fallback) and `--font-mono` resolve cleanly inside Tailwind v4.
- Never invert dark PNG assets blindly with CSS `filter: invert(1)`.

```tsx
// apps/web/src/app/layout.tsx — Zero inline <script>, strict CSP-safe SSR theme
import { cookies, headers } from "next/headers";
import { Inter, JetBrains_Mono, Plus_Jakarta_Sans } from "next/font/google";
import "./globals.css";

const plusJakartaSans = Plus_Jakarta_Sans({ subsets: ["latin"], weight: ["400", "500", "600", "700"], variable: "--font-plus-jakarta-sans", display: "swap" });
const inter = Inter({ subsets: ["latin"], weight: ["400", "500", "600", "700"], variable: "--font-inter", display: "swap" });
const jetbrainsMono = JetBrains_Mono({ subsets: ["latin"], weight: ["400", "500", "600"], variable: "--font-jetbrains-mono", display: "swap" });

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const cookieStore = await cookies();
  const raw = cookieStore.get("vantora_theme")?.value;
  const headerHint = (await headers()).get("sec-ch-prefers-color-scheme");
  const theme = raw === "light" || raw === "dark" ? raw : headerHint === "light" ? "light" : "dark";

  return (
    <html lang="en" data-theme={theme} className={`${plusJakartaSans.variable} ${inter.variable} ${jetbrainsMono.variable}`}>
      <body className="bg-canvas font-sans text-foreground antialiased">{children}</body>
    </html>
  );
}
```

---

## 5. WCAG 2.1 Contrast Verification Matrix

All pairs below were mathematically verified against WCAG 2.1 relative luminance formulas.

### 5.1 Dark Mode (Default)
| Foreground Token | Background Token | Verified Ratio | WCAG Grade |
|---|---|---|---|
| `--text-primary` `#f3f1ec` | `#070708` / `#161619` / `#1c1c20` | `17.84:1` / `16.00:1` / `15.05:1` | **AAA** |
| `--text-secondary` `#b6b1a8` | `#070708` / `#161619` / `#1c1c20` | `9.44:1` / `8.46:1` / `7.96:1` | **AAA** |
| `--text-tertiary` `#8d877d` | `#070708` / `#161619` / `#1c1c20` | `5.65:1` / `5.07:1` / `4.77:1` | **AA** |
| `--text-brand` (`--gold-300`) `#e2be88` | `#070708` / `#101012` / `#1c1c20` | `11.46:1` / `10.82:1` / `9.67:1` | **AAA** |
| `--gold-400` `#cfa86e` | `#070708` / `#161619` / `#1c1c20` | `9.09:1` / `8.15:1` / `7.67:1` | **AAA** |
| `--gold-500` `#b89360` | `#070708` / `#161619` / `#1c1c20` | `7.08:1` / `6.35:1` / `5.97:1` | **AA–AAA** |
| `--text-on-brand` `#090806` | `--gold-600` `#9b7642` (min CTA stop) | `4.83:1` | **AA** |
| `--text-on-brand` `#090806` | `--gold-500` / `--gold-400` / `--gold-300` / `--gold-200` | `7.04:1` / `9.04:1` / `11.40:1` / `13.86:1` | **AAA** |
| `--status-success-text` `#52c99c` | `--status-success-bg` `#10231c` | `7.97:1` | **AAA** |
| `--status-success-ink` `#071610` | `--status-success-solid` `#3fb68b` | `7.32:1` | **AAA** |
| `--status-warning-text` `#f0a243` | `--status-warning-bg` `#281a0b` | `8.01:1` | **AAA** |
| `--status-warning-ink` `#170e04` | `--status-warning-solid` `#e09131` | `7.51:1` | **AAA** |
| `--status-danger-text` `#ea847c` | `--status-danger-bg` `#271413` | `6.77:1` | **AA** |
| `--status-danger-ink` `#fdf3f2` | `--status-danger-solid` `#b5443c` | `5.00:1` | **AA** |
| `--status-info-text` `#8fb7dc` | `--status-info-bg` `#121d27` | `8.10:1` | **AAA** |
| `--status-info-ink` `#08131d` | `--status-info-solid` `#709ec9` | `6.62:1` | **AA** |
| `--border-accent-strong` `rgba(207,168,110,0.58)` | `#070708` / `#0a0a0c` / `#101012` / `#161619` / `#181510` / `#1c1c20` / `#22211e` | `3.61:1` / `3.61:1` / `3.60:1` / `3.55:1` / `3.57:1` / `3.46:1` / `3.38:1` | **1.4.11 Non-Text PASS** |
| `--ring-brand` (`--gold-400`) `#cfa86e` | `#070708` / `#101012` / `#161619` / `#1c1c20` | `9.09:1` / `8.58:1` / `8.15:1` / `7.67:1` | **1.4.11 Non-Text PASS** |
| `--status-success-ring` `#3fb68b` / `--status-warning-ring` `#e09131` / `--status-danger-ring` `#ea847c` | `#070708`..`#1c1c20` | `6.69–7.93:1` / `6.68–7.92:1` / `6.54–7.76:1` | **1.4.11 Non-Text PASS** |

### 5.2 Light Mode (`[data-theme="light"]`)
| Foreground Token | Background Token | Verified Ratio | WCAG Grade |
|---|---|---|---|
| `--text-primary` `#141210` | `#f7f5f0` / `#ffffff` / `#f6efe2` | `17.15:1` / `18.69:1` / `16.34:1` | **AAA** |
| `--text-secondary` `#4a453e` | `#f1eee7` / `#ffffff` / `#f6efe2` | `8.19:1` / `9.49:1` / `8.30:1` | **AAA** |
| `--text-tertiary` `#6d665c` | `#f1eee7` / `#f7f5f0` / `#ffffff` | `4.89:1` / `5.20:1` / `5.67:1` | **AA** |
| `--text-brand` / `--brand-interactive` `#7c5b22` | `#f7f5f0` / `#ffffff` / `#f6efe2` / `#f1eee7` / `#eae6dd` / `#ebe5d8` | `5.71:1` / `6.22:1` / `5.44:1` / `5.37:1` / `4.99:1` / `4.96:1` | **AA** |
| `--text-on-brand` `#fdfaf4` | `--brand-primary` `#896426` / hover `#70501b` | `5.15:1` / `7.07:1` | **AA / AAA** |
| `--status-success-text` `#166547` | `--status-success-bg` `#e8f5ef` | `6.27:1` | **AA** |
| `--status-warning-text` `#8a510c` | `--status-warning-bg` `#fcf2e3` | `5.81:1` | **AA** |
| `--status-danger-text` `#942c24` | `--status-danger-bg` `#fceceb` | `6.93:1` | **AA** |
| `--status-info-text` `#1f5580` | `--status-info-bg` `#e9f2fa` | `6.95:1` | **AA** |
| `--border-accent-strong` `rgba(137,100,38,0.85)` | `#ffffff` / `#f9f8f5` / `#f7f5f0` / `#f4f1ea` / `#f6efe2` / `#f1eee7` / `#eae6dd` / `#ebe5d8` | `3.94:1` / `3.77:1` / `3.69:1` / `3.59:1` / `3.55:1` / `3.52:1` / `3.33:1` / `3.31:1` | **1.4.11 Non-Text PASS** |
| `--ring-brand` `#896426` / `--status-success-ring` `#1f7a57` / `--status-warning-ring` `#b46d16` / `--status-danger-ring` `#b5443c` | `#f1eee7` / `#f7f5f0` / `#ffffff` | `4.63–5.36:1` / `4.55–5.28:1` / `3.53–4.09:1` / `4.70–5.44:1` | **1.4.11 Non-Text PASS** |

> **Light-mode alpha audit note:** Prior `rgba(137, 100, 38, 0.78)` cleared `>= 3.0:1` on `#f6efe2` (`3.14:1`) and `#f1eee7` (`3.11:1`), but dropped to **`2.96:1`** on `--bg-hover` (`#eae6dd`) and **`2.95:1`** on `--bg-active` (`#ebe5d8`). Raising alpha to **`0.85`** guarantees `>= 3.31:1` across all 8 light surfaces.

### 5.3 Forbidden Pairings
- **Never** use `--gold-700` (`#795923`), `--gold-800`, or `--gold-900` for body text, icons needing readability, or CTA fills behind dark ink (`3.11:1` FAIL).
- **Never** put white text `#ffffff` on `--gold-400` or `--gold-500` in dark mode (fails contrast). Always use `--text-on-brand: #090806`.
- **Never** use `--text-disabled` (`#5e5a54`) for live helper captions, placeholders that carry required hints, or timestamps.

---

## 6. Typography & Numeric Precision

### 6.1 Font Families (loaded via `next/font/google`)
- **Primary UI & Display Sans (v2.0):** `Plus Jakarta Sans` (`weights: 400, 500, 600, 700`, `variable: "--font-plus-jakarta-sans"`, `display: "swap"`).
- **Fallback UI Sans:** `Inter` (`weights: 400, 500, 600, 700`, `variable: "--font-inter"`, `display: "swap"`).
- **Monospace Data:** `JetBrains Mono` (`weights: 400, 500, 600`, `variable: "--font-jetbrains-mono"`, `display: "swap"`) — strictly for transaction hashes, wallet addresses, ledger IDs, referral codes, API keys, and app/release versions.
- **Optional Display Serif (Restricted):** A classical high-contrast serif (e.g., `Cormorant Garamond` or `Cinzel`) may be used **exclusively** for marketing hero or authentication lockup headlines referencing `VANTORA`. **Never** use serif fonts inside dashboard navigation, cards, settings rows, forms, KPI widgets, or data tables.

### 6.2 Mandatory `tabular-nums` Rule
Apply `font-variant-numeric: tabular-nums` (`tabular-nums` Tailwind utility) on **EVERY**:
- Wallet balance, deposit, withdrawal, and currency amount
- ROI %, bonus %, commission rate, and progress ring percentage
- Pool ratio, binary volume, leg balance, and rank count
- Date, UTC timestamp, countdown timer, and pagination counter
- Any numeric cell or sortable metric in a table

### 6.3 Normalized 1× CSS Type Scale
| Role | Size | Weight | Line Height | Tracking | Transform / Notes |
|---|---|---|---|---|---|
| **Hero Promo Banner Title** | `22–26px` | `700` | `1.20` | `-0.025em` | Primary dashboard welcome/campaign banner heading (`Plus Jakarta Sans`) |
| **Hero Liquidity / KPI Figure** | `26–28px` | `700` | `1.15` | `-0.025em` | Primary portfolio balance / liquidity total (`tabular-nums`) |
| **Editorial / Page Display H1** | `24px` | `600` | `1.25` | `-0.025em` | Report / audit / overview hero title |
| **Section / Settings H1** | `20–22px` | `600` | `1.25` | `-0.02em` | Workspace page title (e.g., `General`, `Payouts & Limits`) |
| **Card Header Title** | `15–16px` | `600` | `1.30` | `-0.015em` | Outer `16px` section cards (e.g., `Cashflow Analytics`, `Portfolio Overview`) |
| **Section Title** | `13–14px` | `600` | `1.40` | `-0.01em` | Group heading above hairline containers |
| **Card / Row Title** | `13px` | `500–600` | `1.35` | `-0.005em` | Left-side label in settings rows and selectable cards |
| **Nav / Body Copy** | `13px` | `400` (`500` active) | `1.35–1.55` | `0` | `1.35` for nav & accordion items; `1.55` for editorial paragraphs |
| **Control Label** | `12.5–13px` | `500` | `1.20` | `0` | Segmented pills, dropdown triggers, outline buttons |
| **Helper / Subtitle** | `12px` | `400` | `1.45` | `0` | `--text-tertiary` descriptive copy under titles/rows |
| **Rounded Table Header Bar** | `11px` | `600` | `1.30` | `+0.05em` | `uppercase`, `--text-tertiary` on recessed `--bg-surface-2` header bar (v2.0 default) |
| **Compact Audit Table Header** | `12px` | `600` | `1.35` | `0` | Sentence case option for dense technical audit reports |
| **Sidebar Eyebrow / Footer Group** | `10–10.5px` | `600` | `1.30` | `+0.06em` | `uppercase`, `--text-tertiary` |
| **Monospace Metadata** | `12–13px` | `400–500` | `1.40` | `0` | `JetBrains Mono`, `tabular-nums` |

---

## 7. Spacing, Radii, Elevation & Zero Box-Soup Discipline

### 7.1 Spacing Scale (Strict `4px` Base Grid)
| Step | Value | Common Usage |
|---|---|---|
| `0.5` | `2px` | Vertical gap between sidebar rows, hairline nudges |
| `1` | `4px` | Label-to-helper gap, icon micro-padding |
| `1.5` | `6px` | Inline icon-to-label gap inside compact buttons/pills |
| `2` | `8px` | Control bar gaps, compact button padding-x |
| `2.5` | `10px` | Input horizontal padding, dropdown padding |
| `3` | `12px` | Selectable 2-column card grid gap, table cell vertical padding |
| `4` | `16px` | Grouped container horizontal padding, card inner padding |
| `5` | `20px` | Section bottom margin inside compact settings columns |
| `6` | `24px` | Section-to-section rhythm, dashboard outer vertical padding |
| `8` | `32px` | Focused column horizontal padding, major layout separation |
| `10` | `40px` | Top chrome bar height, modal footer breathing room |
| `20` | `80px` | Page bottom scroll cushion / marketing section rhythm |

### 7.2 Radii (v2.0 — Aligned 1:1 with Tailwind v4 Defaults)
Maintain nested visual harmony: **`innerRadius ≈ max(0, outerRadius - padding)`**.

| Token | Value | Tailwind Class | Components |
|---|---|---|---|
| `--radius-xs` / `--radius-sm` | `4px` | `rounded-xs` / `rounded-sm` | Tiny code chips, compact checkboxes, scrollbar thumbs |
| `--radius-md` | `6px` | `rounded-md` | Compact sub-chips, segmented active thumb, table action tags |
| `--radius-lg` | `8px` | `rounded-lg` | Buttons, inputs, dropdown triggers, search bar, settings grouped rows |
| `--radius-xl` | `12px` | `rounded-xl` | Recessed inner panels (`bg-surface-2`), ticker cards, KPI sub-tiles, promo footer card, modals |
| `--radius-2xl` | `16px` | `rounded-2xl` | Elevated outer dashboard section cards, hero banner, Recent Activity table card, footer card |
| `--radius-full` | `9999px` | `rounded-full` | Toggle switches, status pills, wallet pill, circular V-mark emblem, avatars, `14px` hollow circle indicators |

> **v1.2 → v2.0 Radius Migration Note:** v2.0 aligns `--radius-lg` (`8px`), `--radius-xl` (`12px`), and `--radius-2xl` (`16px`) directly with standard Tailwind v4 class expectations so `rounded-2xl` = `16px` outer cards, `rounded-xl` = `12px` recessed inner panels, and `rounded-lg` = `8px` controls.

### 7.3 Elevation & Two-Tier Container Ceiling (Zero Uncontrolled Box-Soup)
- **Dark mode (default):** Cards, panels, tables, and inputs carry **`--elevation-card: none`**; layering derives from neutral graphite obsidian surface steps (`#070708` → `#0a0a0c` → `#101012` → `#161619` → `#1c1c20`) plus `1px solid` hairlines.
- **Light mode (`[data-theme="light"]`):** Outer `16px` section cards apply ultra-subtle **`--elevation-card`** (`0 1px 2px rgba(20, 18, 16, 0.04), 0 1px 3px rgba(20, 18, 16, 0.03)`) over warm alabaster `#f7f5f0` with crisp `1px solid var(--border-subtle)` / `var(--border-default)` borders. **Zero heavy drop shadows, zero card jump/scale animations.**
- **Floating overlays:** Popovers, dropdown menus, command bars, and modals exclusively use `var(--elevation-popover)` / `var(--elevation-modal)` (`shadow-popover` / `shadow-modal`).
- **Two-Tier Ceiling:** Approved dashboard cards nest at most **2 visual tiers**: an elevated `16px` outer section card (`--bg-surface-1`) framing `12px` recessed inner panels (`--bg-surface-2`) **or** internal horizontal `1px solid var(--border-subtle)` dividers. **Never** nest bordered cards 3+ layers deep ("box soup") and **never** thicken card borders to `2px` (`2px` is reserved exclusively for `:focus-visible`).

---

## 8. Shell Architecture & Layout Proportions (v2.0)

### 8.1 Client-Approved Institutional Dashboard Shell (Member & `ops.*` Admin)
```text
┌────────────────────────────────────────────────────────────────────────────┐
│ [≡] (V)                    [Wallet $0.00] [◐] [🌐 EN] [?] [🔔] [⊞] (A)   │ 56px (--topbar-height)
├──────────────────┬─────────────────────────────────────────────────────────┤
│ [⊞ Dashboard]    │  max-width: 1440px | padding: 20px 24px | gap: 16–20px  │
│ [⇅ Portfolio  ^] │  ┌───────────────────────────────────────────────────┐  │
│   │ ○ Overview   │  │ 1. Hero Promo Banner (16px card, gold CTA + art)  │  │
│   │ ○ Accounts   │  └───────────────────────────────────────────────────┘  │
│   │ ○ Plans      │  [2. 5-Item Live Metrics Ticker Strip (12px cards)]     │
│   │ ○ Requests   │  ┌───────────────────────────────────────────────────┐  │
│ [▤ Wallet     v] │  │ 3. Dual Account Panel (12px) | Quick-Start (12px) │  │
│ [📊 Analytics v] │  └───────────────────────────────────────────────────┘  │
│ [✦ Benefits   v] │  [4. Slim Quick-Access Bar (16px card)]                 │
│ [? Support    v] │  ┌──────────────────────────┐ ┌──────────────────────┐  │
│ [⚙ Settings   v] │  │ 5a. Cashflow Chart (7/12)│ │ 5b. Portfolio (5/12) │  │
│ [↪ Logout]       │  └──────────────────────────┘ └──────────────────────┘  │
│                  │  ┌───────────────────────────────────────────────────┐  │
│ ┌──────────────┐ │  │ 6. Tabbed Activity Widget (3 KPIs + underline tab)│  │
│ │ Refer & Earn │ │  └───────────────────────────────────────────────────┘  │
│ └──────────────┘ │  ┌───────────────────────────────────────────────────┐  │
│ ──────────────── │  │ 7. Recent Activity Table (16px, uppercase 11px th)│  │
│       «          │  └───────────────────────────────────────────────────┘  │
└──────────────────┴─────────────────────────────────────────────────────────┘
  252px expanded      ┌───────────────────────────────────────────────────┐
  68px collapsed      │ 8. Institutional Multi-Column Footer Card (16px)  │
  (--bg-sidebar)      └───────────────────────────────────────────────────┘
```

### 8.2 Master-Detail / Settings 2-Column Shell
```text
┌───────────────────┬────────────────────────────────────────────────────────┐
│ [Search settings] │  General                                           [×] │
│                   │  Configure layout, payouts, and workspace defaults.    │
│ PREFERENCES       │                                                        │
│ > General         │  ┌───────────────────────┐  ┌───────────────────────┐  │
│   Appearance      │  │ Standard View         │  │ Advisory Desk         │  │
│   Notifications   │  └───────────────────────┘  └───────────────────────┘  │
│   Security & 2FA  │                                                        │
│                   │  Payout Preferences                                    │
│ ACCOUNT           │  ┌──────────────────────────────────────────────────┐  │
│   Limits & Verif. │  │ Auto-compound ROI                      [  ●── ]  │  │
│   Wallets         │  ├──────────────────────────────────────────────────┤  │
│   Tax Documents   │  │ Settlement currency            [USDT TRC20  ▾]  │  │
│                   │  └──────────────────────────────────────────────────┘  │
└───────────────────┴────────────────────────────────────────────────────────┘
       224px                 centered max-width: 624px
  (--bg-sidebar)              padding: 28px 32px 48px
```

---

## 9. Iconography Standards

- **Library:** `lucide-react` exclusively (consistent crisp outline geometry; zero mixed icon packs, zero emoji in production navigation or KPI headers, zero neon-filled glyphs).
- **Stroke & Size Matrix:**
  - `12–14px` at `1.5px` stroke: inline refresh, info `(i)`, chevron down/right, copy, external-link affordances.
  - `14–16px` at `1.5px` stroke: sidebar nav icons, topbar utility actions, table row actions, button leading icons.
  - `18–20px` at `1.75px` stroke: 2-column selectable mode/plan card icons and empty-state emblems.
- **Color:** Inherit contextual text token (`--text-tertiary` resting, `--text-primary` hover/active, `--gold-400` / `--text-brand` only for selected/accent icons).
- **Accessibility:** Mark decorative icons `aria-hidden="true"`. Icon-only buttons **must** carry an explicit `aria-label` and `28×28px` minimum desktop hit target (`40–44px` on touch/mobile).

---

## 10. Component & Dashboard Blueprints (v2.0)

### 10.1 Sticky Top Utility Navbar (`56px`) + Optional Sub-Pane Action Bar
- **Top Utility Navbar (`TopNavbar`):** `height: 56px` (`--topbar-height`), sticky top (`--z-chrome`), full width above sidebar and canvas, background `--bg-surface-1` (dark: `--bg-sidebar`), bottom `1px solid var(--border-subtle)`.
  - **Left cluster:** Sidebar toggle button (`Menu`/`PanelLeft`, `32×32px` hit target, `rounded-lg`) + circular obsidian-gold **V-mark emblem** (`32×32px` or `36×36px` `rounded-full` containing isolated transparent V-mark, zero `PERSPECT'VE` tagline raster, subtle gold hairline ring).
  - **Right cluster (`gap: 8px`):**
    1. **Wallet balance pill:** Recessed pill (`height: 34px`, `rounded-lg`/`rounded-full`, `bg-surface-2`, `1px solid var(--border-default)`, `Wallet` `15px` icon + `tabular-nums` amount + muted currency code `USD`).
    2. **Theme toggle:** Sun/Moon icon button (`34×34px`, switches `vantora_theme` cookie via Server Action / API + `router.refresh()`, zero inline `<script>`).
    3. **Network / Status / Locale pill:** Compact hairline pill (`rounded-full`, e.g., globe/region or network indicator `EN`).
    4. **Help (`?`) icon button** (`HelpCircle`, `34×34px`, explicit `aria-label`).
    5. **Notifications bell** (`Bell`, `34×34px`, optional subtle gold unread dot).
    6. **9-dot quick apps grid** (`LayoutGrid`, `34×34px`, popover launcher).
    7. **Profile avatar menu** (`34×34px` circular avatar triggering dropdown with masked ID, Settings, Security, Logout).
- **Sub-Pane Document / Action Bar (reports, statements, detail drawers):** Height `44px`, bottom `1px solid var(--border-subtle)`, left truncated document path or ID (`12.5px`, `tabular-nums`), right compact outline action buttons (`height: 28px`, `padding: 0 10px`, `rounded-md`, `1px solid var(--border-default)`, `12.5px 500`).

### 10.2 Collapsible Accordion Left Sidebar (`252px` Expanded / `68px` Icon Rail)
- **Width & Surface:** Expanded **`252px`** (`--sidebar-width`), collapsed **`68px`** icon rail (`--sidebar-collapsed-width`), smooth `150ms–200ms` width transition (`prefers-reduced-motion` respected), background `--bg-sidebar`, right `1px solid var(--border-subtle)`.
- **Primary Active Pill:** Top item (e.g., `Dashboard`) renders with soft tinted active pill (`rounded-lg`, `--bg-card-selected` + subtle `--border-accent` tint or `--bg-active`, icon & label `--text-brand` / `--text-primary` `font-weight: 600`).
- **Expandable Accordion Groups (per `reference-client-sidebar-expanded.png`):**
  - Parent row: `height: 38–40px`, `padding: 0 12px`, `rounded-lg`, `16px` Lucide icon + `13px 500` label + trailing `14px` `ChevronDown` (rotates `180°` when expanded). Expanded parent row adopts soft subtle surface fill (`--bg-surface-2` / `--bg-hover`).
  - Child list container: Left indented with a continuous **vertical `1px solid var(--border-default)` hairline guide line** running along the child stack.
  - Child sub-item rows: `height: 34–36px`, leading **`14px` hollow circle (`○`)** outline indicator (`1.5px` stroke, `--text-tertiary` resting; `--brand-interactive` stroke + subtle inner dot when active) + `13px` label (`--text-secondary` resting, `--text-primary font-medium` active).
  - Domain groups (Vantora naming only — zero Flexy text): e.g., `Portfolio & Accounts`, `Payments & Wallet`, `Network & Earnings`, `Benefits & Ranks`, `Support Hub`, `Settings`.
- **Logout Row:** Standard row (`LogOut` icon + `Logout`) pinned cleanly below nav groups.
- **Pinned Bottom Referral Promo Card:** Recessed `rounded-xl` (`12px`) card (`--bg-surface-2`, `1px solid var(--border-default)`, `padding: 12px`), leading rounded icon tile (`Users`, `--bg-card-selected`, `--text-brand`) + concise 2-line referral CTA (`Refer members, earn commission`). Hidden cleanly to icon tooltip when collapsed to `68px`.
- **Bottom Collapse Strip:** Hairline top divider (`1px solid var(--border-subtle)`), full-width toggle button (`height: 40px`) displaying `ChevronsLeft` (`«`) / `ChevronsRight` (`»`) with explicit `aria-label="Collapse sidebar"` / `"Expand sidebar"`.
- **Collapsed `68px` Rail Mode:** Icons centered (`40×40px` hit targets), tooltips on hover/focus, accordion groups open compact flyout popovers (`--elevation-popover`).

### 10.3 Master-Detail / Settings 2-Column Workspace Layout
- **Left Sub-Nav Rail:** Fixed `224px` (`--settings-nav-width`), top `32px` search input (`margin: 12px`), categorized `28–30px` items (`border-radius: 6px`, active `--bg-active`).
- **Right Focused Content Column:** Flexible canvas centering a `max-width: 624px` column with `padding: 28px 32px 48px`.
- **Expand Rule:** Data-dense dashboard, portfolio, downline, and ledger table routes **do not** constrain to `624px`; they expand smoothly up to `max-width: 1440px` with `padding: 24px 32px`.

### 10.4 Page Header Block
- Flex row aligning title stack left and optional close (`×`, `28×28px`) or compact action group right.
- **Title:** `H1` `20–22px` (`24px` on editorial/report pages), `font-weight: 600`, `line-height: 1.25`, `letter-spacing: -0.02em`, `--text-primary`.
- **Inline Refresh Icon:** Optional `14px` `RefreshCw` icon button (`24×24px` hit target, `--text-tertiary`, `--text-primary` on hover, rotates while loading).
- **Subtitle:** `12px` (settings) or `13px` (dashboard), `--text-tertiary`, `margin-top: 4px`, single crisp line explaining purpose or live UTC timestamp.

### 10.5 Section Header + Helper Caption / Inline Link
- **Title:** `13–14px`, `font-weight: 600`, `letter-spacing: -0.01em`, `--text-primary`.
- **Helper Caption:** `12px`, `line-height: 1.45`, `--text-tertiary`, `margin-top: 4px`, `margin-bottom: 10px`.
- **Inline Link:** `--text-brand` (`--gold-300` dark / `#7c5b22` light), underline offset `2px`, subtle underline on hover — never harsh electric blue.

### 10.6 Selectable 2-Column Mode / Plan Cards
- **Grid:** `display: grid; grid-template-columns: repeat(2, 1fr); gap: 12px;` (collapses to `1fr` on `< 640px`).
- **Geometry:** `min-height: 112px`, `padding: 16px`, `border-radius: 8px`, left-aligned stack (top `18–20px` Lucide icon → `13px 600` title → 2-line `12px` `--text-tertiary` description).
- **States:**
  - *Default:* `background: var(--bg-surface-1); border: 1px solid var(--border-default);`
  - *Hover:* `background: var(--bg-hover); border-color: var(--border-strong);`
  - *Selected:* `background: var(--bg-card-selected); border: 1px solid var(--border-accent-strong);` (icon adopts `--gold-400` dark / `#896426` light; optional subtle top `1px` `--brand-gradient-sheen` inset highlight — **zero card lift/jump/scale**).
  - *Focus-visible:* `box-shadow: var(--focus-ring);`
- **Semantics:** Render as `role="radiogroup"` with `role="radio"` and `aria-checked`, or native `<input type="radio" className="sr-only">` inside `<label>`.

### 10.7 Grouped Stacked Hairline Settings Container
- **Outer Wrapper:** `background: var(--bg-surface-1); border: 1px solid var(--border-default); border-radius: 8px; overflow: hidden;`
- **Rows:** `min-height: 56px`, `padding: 14px 16px`, `display: flex; align-items: center; justify-content: space-between; gap: 20px;`
- **Internal Dividers:** `border-top: 1px solid var(--border-subtle);` on adjacent rows (`& > * + *`). **Zero inner card borders.**
- **Left Column:** Title (`13px 500 --text-primary`) + optional concise description (`12px --text-tertiary`, `max-width: 44ch`) + optional inline `(i)` tooltip trigger.
- **Right Column:** Exactly one right-aligned control (`flex-shrink: 0`): segmented toggle, pill switch, dropdown trigger, inline input, monospace value, or progress ring.
- **Mobile (`< 768px`):** Stack vertically (`flex-direction: column; align-items: flex-start; gap: 10px;`) so labels and controls never squish.

### 10.8 Controls & Widgets (8 Exact Blueprints)

1. **Segmented Toggle (`8a`)**
   - Track: `height: 28–30px`, `padding: 2–3px`, `border-radius: 8px`, `background: var(--bg-input)`, `border: 1px solid var(--border-default)`.
   - Option Pill: `height: 24px`, `padding: 0 10px`, `border-radius: 6px`, `12.5px 500`, `--text-tertiary` inactive; active pill uses `background: var(--bg-surface-elevated)`, `color: var(--text-primary)`, subtle `border: 1px solid var(--border-strong)` (or brand tint only when strongly featured).
2. **Pill Toggle Switch (`8b`)**
   - Track: `width: 44px; height: 24px; border-radius: 9999px; padding: 4px;`
     - Off: `background: var(--toggle-track-off);`
     - On: `background: var(--toggle-track-on);` (`--gold-500` dark / `#896426` light)
   - Thumb: `width: 16px; height: 16px; border-radius: 9999px; transition: transform 150ms var(--ease-standard);`
     - Off: `transform: translateX(0); background: var(--toggle-thumb);`
     - On: `transform: translateX(20px); background: var(--toggle-thumb-on);`
   - Semantics: `role="switch"`, `aria-checked`, keyboard toggle via `Space`/`Enter`.
3. **Pill Dropdown Trigger (`8c`)**
   - `height: 28–30px`, `padding: 0 10px`, `border-radius: 8px`, `background: var(--bg-surface-2)`, `border: 1px solid var(--border-default)`, `12.5px 500`.
   - Content order: optional leading `14px` accent icon → primary label (`--text-primary`) → optional muted suffix (e.g., `TRC20` or `Extra` in `--text-tertiary`) → trailing `12px` `ChevronDown` (`--text-tertiary`).
4. **Recessed Inline Input (`8d`)**
   - `height: 34px`, `min-width: 220px`, `padding: 0 10px`, `border-radius: 6px`, `background: var(--bg-input)`, `border: 1px solid var(--border-default)`, `13px`, `--text-primary` (`--text-tertiary` placeholder).
   - Focus: `border-color: var(--border-accent-strong); box-shadow: var(--focus-ring);`
   - Sensitive secrets/API keys use `type="password"` with reveal toggle and masked display.
5. **Circular Donut Progress Ring (`8e`)**
   - Paired with a right-aligned `tabular-nums` percentage (`13px 600 --text-primary`, e.g., `97%`, `gap: 10px`).
   - Exact SVG geometry: `30–32px` canvas (`viewBox="0 0 32 32"`), radius `12` (`2*π*12 ≈ 75.398`), `stroke-width="3.5"` or `"4"`, `stroke-linecap="butt"`, rotated `-90deg` so progress starts strictly at **12 o'clock**.
   - Track stroke: `var(--ring-track)`. Progress arc maps strictly by `tone?: 'success' | 'brand' | 'warning' | 'danger'` (default `'success'`):
     - `'success'` → `var(--status-success-ring)`
     - `'brand'` → `var(--ring-brand)`
     - `'warning'` → `var(--ring-warning)`
     - `'danger'` → `var(--ring-danger)`
   ```tsx
   // Exact DonutProgressRing geometry (32px, 3.5px stroke, butt cap, 12 o'clock)
   type DonutTone = "success" | "brand" | "warning" | "danger";

   const RING_STROKE: Record<DonutTone, string> = {
     success: "var(--status-success-ring)",
     brand: "var(--ring-brand)",
     warning: "var(--ring-warning)",
     danger: "var(--ring-danger)",
   };

   export function DonutProgressRing({
     percent,
     tone = "success",
   }: {
     percent: number;
     tone?: DonutTone;
   }) {
     const r = 12;
     const c = 2 * Math.PI * r;
     const offset = c * (1 - Math.min(100, Math.max(0, percent)) / 100);
     return (
       <svg width={32} height={32} viewBox="0 0 32 32" className="-rotate-90" aria-hidden="true">
         <circle cx={16} cy={16} r={r} fill="none" stroke="var(--ring-track)" strokeWidth={3.5} />
         <circle
           cx={16} cy={16} r={r} fill="none"
           stroke={RING_STROKE[tone]}
           strokeWidth={3.5}
           strokeLinecap="butt"
           strokeDasharray={c}
           strokeDashoffset={offset}
         />
       </svg>
     );
   }
   ```
6. **Monospace Metadata Row (`8f`)**
   - Standard `56px` grouped row; left label (`App version`, `Settlement TX`, `Member ID`), right value in `JetBrains Mono`, `12.5–13px`, `tabular-nums`, `--text-secondary` (or `--text-primary` for copyable IDs) with optional `14px` copy button showing subtle `Check` confirmation for `1.5s`.
7. **Search Bar (`8g`)**
   - `height: 32px`, `border-radius: 8px`, `background: var(--bg-input)`, `border: 1px solid var(--border-default)`, leading `14px` `Search` icon (`--text-tertiary`), `12.5px` text, optional right-aligned `/` or `⌘K` keycap chip (`height: 18px`, `font-size: 10.5px`, `border-radius: 4px`, `1px solid var(--border-subtle)`).
8. **Info `(i)` Tooltip (`8h`)**
   - `14px` `Info` icon (`--text-tertiary`, `--text-primary` on hover/focus) adjacent to labels.
   - Popover: `max-width: 260px`, `padding: 8px 10px`, `border-radius: 6px`, `background: var(--bg-surface-elevated)`, `box-shadow: var(--elevation-popover)`, `12px --text-secondary`.
   - Must trigger on **hover, focus, and click/tap** so mobile users never lose critical context.

### 10.9 Rounded Recent Activity & Horizontal-Only Data Tables (v2.0)
- **Primary Dashboard Table (`RecentActivityTable`):**
  - Section heading row directly above card: rounded icon tile (`28×28px`, `rounded-lg`, `--bg-surface-2`) + title + count `(N)` (`15px 600 --text-primary`, count `tabular-nums`).
  - **Outer Table Card:** `rounded-2xl` (`16px`), `overflow: hidden`, `background: var(--bg-surface-1)`, `border: 1px solid var(--border-default)`, light-mode `box-shadow: var(--elevation-card)`.
  - **Recessed Uppercase Header Bar:** `background: var(--bg-surface-2)`, `padding: 12px 20px`, `11px`, `font-weight: 600`, `uppercase`, `letter-spacing: 0.05em`, `--text-tertiary`, bottom `1px solid var(--border-subtle)`.
  - **Horizontal-Only Restraint:** **ZERO vertical borders** (`border-left: 0; border-right: 0`), **ZERO zebra striping** (subtle `var(--bg-hover)` on row hover only), internal `1px solid var(--border-subtle)` horizontal dividers between rows.
  - **Body Cells:** `padding: 16px 20px`, vertical-align `middle`. Pattern: Transaction ID (`JetBrains Mono`, `font-weight: 600 tabular-nums`) + muted UTC timestamp sub-line; directional type indicator (soft circular arrow icon + `Deposit` / `Withdrawal`); method/gateway column (`BANK`, `USDT TRC20`); **right-aligned** amount (`font-weight: 600 tabular-nums`); **right-aligned** rounded status pill (`rounded-full`, `height: 24px`, `padding: 0 10px`, `11px 600`, hairline tint + small check/status icon, **max 1 status pill per row**).
- **Compact Audit / Editorial Variant:** dense multi-line audit tables may use sentence-case `12px 600` headers and `padding: 12px 16px 12px 0` while keeping zero vertical borders, zero zebra striping, and `tabular-nums`.
- **Editorial Header:** `H1` `24px 600 -0.025em`, metadata line (`12px --text-tertiary tabular-nums`), concise `13px / 1.55 --text-secondary` lead prose (`max-width: 72ch`).
- **Numeric Alignment:** Left-align text/IDs; **right-align** every currency, percentage, quantity, and count column with `tabular-nums`.
- **Responsive Table Behavior:** On `< 768px`, preserve readable column widths inside an `overflow-x: auto` container with sticky first identifier column, or provide an explicit structured card-list view for high-priority Member tables.

### 10.10 Floating Quick-Command / Search / Action Bar
- Positioned centered at bottom of workspace shell or invoked via `⌘K` / `Ctrl+K`.
- **Geometry:** `border-radius: 12px`, `min-height: 82px`, `padding: 12px 14px`, `background: var(--bg-surface-elevated)`, `box-shadow: var(--elevation-popover)`.
- **Internal Layout:** Multi-line command/search textarea top (`13px`, transparent bg, placeholder `--text-tertiary`), bottom toolbar row with left context dropdown pills (`28px`) and right circular primary CTA button (`32×32px`, `border-radius: 9999px`, `background: var(--brand-gradient)`, `color: var(--text-on-brand)`).

### 10.11 Responsive Adaptation & Micro-Interactions
| Breakpoint | Range | Shell & Layout Adaptation |
|---|---|---|
| **Desktop** | `>= 1280px` | Persistent `56px` utility navbar + `252px` collapsible accordion sidebar (`68px` icon rail collapsed) + optional `224px` settings sub-nav + fluid content (`max-width: 624px` settings / `1440px` dashboards & tables). |
| **Tablet** | `768px–1279px` | Primary sidebar collapses to icon rail or slide-over drawer (`--z-drawer`, scrim `--bg-scrim`); 2-column selectable cards remain 2-col where container `>= 520px`; tables scroll horizontally inside container. |
| **Mobile** | `< 768px` | Full-screen slide-over navigation sheet with `44px` minimum tap targets; settings rows stack vertically (`label + description` above control); selectable cards collapse to `1fr`; floating composer docks cleanly above safe-area inset (`env(safe-area-inset-bottom)`). |

- **Timing & Easing:** `150ms cubic-bezier(0.2, 0, 0, 1)` on color, border, opacity, and toggle thumb `transform` transitions (`200ms` max for drawer/modal opacity+slide).
- **Zero Jump / Bounce:** Never scale, bounce, or translate cards upward on hover. Hover communicates strictly via subtle surface tint and hairline contrast shift.
- **Focus Ring:** Every interactive element must show `:focus-visible { outline: none; box-shadow: var(--focus-ring); }` (never suppress focus indicators globally without a replacement).
- **Reduced Motion:** Automatically neutralize animations/transitions under `@media (prefers-reduced-motion: reduce)`.

### 10.12 Client-Approved 8-Band Dashboard Composition Blueprint (v2.0)
All outer section bands sit inside `max-width: 1440px`, `gap: 16–20px`, using `rounded-2xl` (`16px`) outer cards (`--bg-surface-1`, `1px solid var(--border-default)`, light `--elevation-card`) and `rounded-xl` (`12px`) recessed inner panels (`--bg-surface-2`). **Zero Flexy green or Flexy Markets copy** — render primary CTAs and focal accents strictly in Vantora Champagne Gold (`--brand-gradient` / `--brand-primary` + `--text-on-brand`).

1. **Hero Promo Banner Card (`HeroPromoBanner`):** Left eyebrow capsule + countdown pill (`tabular-nums`), `22–26px 700` display title, concise 2-line subtitle, primary champagne-gold CTA (`rounded-lg`), fine-print disclosure line; right framed obsidian-and-gold graphic/illustration slot (collapses cleanly under copy on `< 768px`).
2. **5-Item Live Metrics Ticker Strip (`MetricsTickerStrip`):** `grid-cols-5` desktop (horizontal scroll strip on tablet/mobile), `rounded-xl` (`12px`) compact cards showing icon/pair badge, symbol/metric code + category sublabel, right-aligned live `tabular-nums` value, signed delta pill (`+` `--status-success-*` / `−` `--status-danger-*` with arrow icon), and compact secondary metadata row underneath.
3. **Dual Account & Quick-Start Container (`AccountOverviewCard`):** Outer `rounded-2xl` (`16px`) card with header bar (icon tile, title, badge, subtitle left; visibility eye toggle, outline action pills, primary gold CTA right) framing a 2-column grid of `rounded-xl` (`12px`) recessed inner panels (`--bg-surface-2`): Left = Active Account Summary (member ID `VNT...`/`MFX...`, status pills, tier chip, 4-col `tabular-nums` KPI row, bottom pill actions); Right = Quick-Start / New Account CTA panel with 3 compact feature chips.
4. **Slim Quick-Access Bar (`QuickAccessBar`):** Single horizontal `rounded-2xl` (`16px`) strip: icon tile + title & 1-line subtitle left; compact pill buttons/links right (statements, guides, portal links, tools).
5. **7/5 Analytics Split (`lg:grid-cols-12`):**
   - **Left (`lg:col-span-7`) — `CashflowChartCard`:** `rounded-2xl` (`16px`) card with icon tile, title/subtitle, timeframe segmented control (`1M` `3M` `6M` `1Y`), summary pills (`In`, `Out`, `Net` with `tabular-nums`), and crisp SVG area/line chart (horizontal hairline gridlines only, gold primary series, muted secondary series, accessible tooltip).
   - **Right (`lg:col-span-5`) — `PortfolioOverviewCard`:** `rounded-2xl` (`16px`) card with icon tile, title, verification status chip (e.g., `Verified`), prominent `Total Liquidity` hero figure (`26–28px 700 tabular-nums`) + currency code, slim horizontal allocation progress bar + `%` labels, 2×2 recessed `rounded-xl` (`12px`) mini-KPI tiles (`--bg-surface-2`), and 3-button bottom action bar (`Deposit` primary gold + `Transfer` outline + `Withdraw` outline).
6. **Tabbed Activity Widget (`ActivityWidget`):** `rounded-2xl` (`16px`) card featuring header bar (icon tile, title, live status dot pill, subtitle left; filter dropdown + refresh icon button right), 3-column recessed `rounded-xl` (`12px`) KPI summary strip (`tabular-nums`), underline tab bar (`border-b border-border-subtle`, active tab `2px` gold bottom rule + count in `tabular-nums`), and structured list or centered `EmptyState`.
7. **Full-Width Rounded Recent Activity Table (`RecentActivityTable`):** Blueprint defined in **§10.9** (`rounded-2xl` card, recessed `11px 600 +0.05em uppercase` `--bg-surface-2` header bar, horizontal-only `1px` dividers, zero vertical borders, zero zebra striping, right-aligned `tabular-nums` amount, single rounded status pill per row).
8. **Institutional Multi-Column Footer Card (`DashboardFooter`):** Full-width `rounded-2xl` (`16px`) card with 4-column desktop grid (Col 1: circular obsidian-gold V-mark + `Vantora Asset Management` wordmark + concise description + official support email; Cols 2–4: `11px 600` uppercase group headers + links), hairline-separated risk/compliance disclosure strip, and bottom utility bar (`© 2026 Vantora Asset Management`, `Secured Connection` semantic dot indicator, `Back to top ↑` button).

---

## 11. Financial, MLM & Phase 1–2 Operational UI Patterns

### 11.1 Financial & Asset-Management Display Rules
- **Primary Action Hierarchy:** Max **1** gold gradient primary CTA per viewport section (`background: var(--brand-gradient); color: var(--text-on-brand); border-radius: 6px; height: 32–36px; font-weight: 600`). Secondary actions use neutral hairline outline (`1px solid var(--border-default)`). Destructive actions use `--status-danger-bg` / `--status-danger-border` / `--status-danger-text` with explicit confirmation modal.
- **KPI Summary Strips:** Flat single-row hairline container (`grid-template-columns: repeat(auto-fit, minmax(180px, 1fr))`), internal vertical `1px` dividers on desktop (horizontal on mobile), concise uppercase `10.5px` label, `20–24px 600 tabular-nums` value, single subtle delta line (`+4.2% vs prior 30d` in `--status-success-text`). Zero glossy sparkline wallpaper.
- **Display Currency Formatting (`2 dp` Summary / `6 dp` Exact):** Format KPI summaries and compact table columns to **`2 dp`** (e.g., **`$12,480.00`**, `+$142.58`), while hover/focus/tap tooltips AND expanded ledger statement / transaction detail views expose the **exact `6 dp` fixed-point string** from PostgreSQL `NUMERIC(20,6)` (e.g., `+$142.584912`) so sub-cent ROI accruals never appear lost or rounded away. Format via `@vantora/shared/decimal` string helpers — never `parseFloat()`.
- **Signed Financial Amounts:** Prefix credits with `+` (`--status-success-text`) and debits/withdrawals with `−` (`--status-danger-text` or `--text-primary` when neutral outflow context), never rely on color alone.
- **Truncated Identifiers:** Show first 6 + last 4 characters for wallet addresses/tx hashes (`0x4f9a…c812`) in `JetBrains Mono` with accessible full-value copy button.
- **Public Payload Privacy:** Mask emails/phones/member identifiers in screenshots, public tables, metadata, and error messages.

### 11.2 Phase 1–2 Operational Component Specifications
All operational patterns preserve the same flat `1px` hairline institutional aesthetic (zero box-soup, zero neon accents, zero card bounce):

| Pattern | Visual & Interaction Specification |
|---|---|
| **Loading Skeletons** | Flat rounded rectangles (`--radius-sm` / `--radius-xs`) on `--bg-surface-2` with a subtle linear sheen sweep (`1.4s ease-in-out infinite`, low-opacity `--border-default` tint — zero harsh flashing). Respect exact row/KPI height to prevent CLS; render static under `prefers-reduced-motion: reduce`. |
| **Empty States** | Single hairline container (`--bg-surface-1`, `padding: 40px 24px`, centered): `20px` Lucide icon (`--text-tertiary`), concise `13px 600` title (`--text-primary`), 1-sentence `12px` guidance (`--text-tertiary`), and max **1** neutral or primary CTA button. |
| **Inline Form Validation** | Field switches border to `--status-danger-border` (zero glowing halo) and emits a `12px` `--status-danger-text` message beneath the input prefixed with a `14px` `AlertCircle` icon. Bind `aria-invalid="true"` and `aria-describedby` to the message node. Reuse shared Zod error messages verbatim. |
| **Disabled State** | `opacity: 0.48; cursor: not-allowed; pointer-events: none` (or `aria-disabled="true"` when hover tooltip must remain reachable). Suppress hover surface shift. Whenever a financial gate disables an action (e.g., compliance hold, withdrawal cooldown, Maker-Checker self-approval), explain why inline or via accessible tooltip. |
| **Toast Notifications** | Bottom-right floating stack (`--z-toast`, max `360px` wide, `gap: 8px`, mobile full-width above safe area). `--bg-surface-elevated`, `border-radius: 8px`, `var(--elevation-popover)`, `3px` left accent bar matching status tone (`success` / `warning` / `danger` / `info`). Auto-dismiss after `5s` (`role="status"`; errors persist until dismissed with `role="alert"` and manual `×`). |
| **Confirmation Modal** | Centered dialog (`max-width: 440px`, `border-radius: 12px`, `var(--elevation-modal)`, `--bg-scrim` backdrop, `--z-modal`). For irreversible financial actions, show exact `6 dp` amount, fee, net total, masked destination, optional TOTP step-up field, `Cancel` outline button, and explicit action verb button (e.g., `Confirm Withdrawal`, `Reject & Release Escrow`). Trap focus, close on `Esc`, restore focus to trigger. |
| **Slide-Over Drawer** | Right-anchored panel (`width: 420–560px` desktop, full-screen `< 768px`, `--z-drawer`, `--bg-surface-1`, left `1px solid var(--border-default)`, `var(--elevation-modal)`). Used for ledger tx inspection, **Admin CRM KYC review panel** proxy (`ops.*`), and withdrawal Maker-Checker review without losing table filter scroll state. Trap focus + `Esc` to close. |
| **Enterprise Data Grid & Pagination Toolbar** | Built with **TanStack Table v8 + TanStack Virtual + `nuqs`**. Horizontal toolbar sitting directly above hairline data tables (`margin-bottom: 12px`, wraps cleanly on mobile): search input (`8g`), compact pill dropdown filters (`8c`), strict **`parseAsStringLiteral`** URL sort-column and sort-direction allowlists (reject arbitrary query values), **`Reset Filters`** neutral ghost/outline button, **`25 / 50 / 100 / 250`** rows-per-page hairline pill selector, **`Export XLSX / CSV / PDF`** outline dropdown button (**server-side hardened XLSX/CSV + `PDFKit` exports**, async with toast status), and right-aligned `tabular-nums` counter (`1–50 of 1,284`) with prev/next `28×28px` buttons. |
| **Binary Placement SVG Tree View** | Built with **`d3-hierarchy` (`tree()` layout math only) + custom flat-hairline SVG + TanStack Query v5**. Renders **`<= 63` nodes** covering **`2–6` levels** with `1px` hairline connectors (`--border-default`; `--border-accent-strong` on selected ancestry path). Compact node cards display member code (`VNT...` / `MFX...` in `JetBrains Mono`), left/right volume (`tabular-nums`), and rank status dot. Full **roving `tabindex`** keyboard navigation (`Arrow` keys traverse parent/child/siblings, `Enter` drills root). On `< 768px` mobile, switches to **2-column Leg Drilldown cards** instead of shrunken SVG zooming. |
| **File Upload Dropzone** | Single `border: 1px dashed var(--border-strong)` `8px`-radius zone on `--bg-input` (`--border-accent-strong` + `--bg-card-selected` on dragover). Centered `20px` `UploadCloud` icon, hairline progress bar, and uploaded file chip (`filename`, `tabular-nums` size, magic-byte validation state, remove `×`). Exact allowlists: **Manual Deposit Slips:** `JPG · JPEG · PNG · WEBP · PDF · max 5 MB`; **Dashboard Popup Artwork (`ops.*`):** `JPG · PNG · WEBP · max 2 MB · 600×450px` (server-side re-encoded via `sharp`, stripping EXIF/active payloads). **Member-side KYC upload UI is disabled per locked product scope** — compliance document review exists strictly inside the **Admin CRM KYC review panel** on `ops.*`, using short-lived authenticated proxy streams only (never static public URLs). |
| **Status Stepper (8-State USDT Deposit)** | Compact horizontal `20px`-node hairline rail on desktop (stacked vertical rail on `< 768px`). Completed node: `--status-success-solid` + `Check`; active node: `--brand-primary` outline + inner dot; pending node: `--border-default`; exception/failure node: `--status-danger-solid` (`×`) or `--status-warning-solid` (`!`). Mapped **1:1 to the canonical DB enum**: 5 happy-path steps (**`created`** → Created, **`opened`** → Awaiting Payment, **`tx_submitted`** → TX Submitted, **`confirmed`** → Confirmed, **`credited`** → Credited) + 3 terminal/exception states (**`expired`** → Expired, **`failed`** → Failed, **`rejected`** → Rejected). Render an inline **mismatch warning banner** (`--status-warning-bg` / `--status-warning-border` / `--status-warning-text`) whenever **`mismatch_detail`** is present, displaying `tx_hash` in `JetBrains Mono` + UTC timestamp. |
| **Maker-Checker Approval Bar** | Pinned footer/banner inside Admin withdrawal review drawer (`--bg-surface-2`, top `1px solid var(--border-accent)`, `padding: 12px 16px`). Displays Step 1 **Maker** status (`finance_ops`, UTC timestamp, review note) and Step 2 **Checker** action (`Approve & Queue Payout` / `Reject & Release Escrow`, plus TOTP step-up prompt above threshold). Dual control (`checker_admin_id !== maker_admin_id`) is enforced server-side; when the Maker views their own record, disable the Checker CTA (`opacity: 0.48`, `aria-disabled="true"`) with explicit caption: `"Dual control requires a different approving officer."` |

### 11.3 Exported Component Index (`apps/web/src/components/ui/`)
All shared UI primitives live strictly under **`apps/web/src/components/ui/`** (single app-local library; no separate UI workspace package):

| Export | Blueprint / Spec | Mode | Responsibility |
|---|---|---|---|
| `BrandLockup` | §2.5 | Server | CSS-toggled dual-theme horizontal lockup (dark gold / light bronze) + live tagline text |
| `BrandMark` | §2.4–§2.5 | Server | Isolated centered V-mark monogram (`>= 24px`) with dark/light CSS toggle |
| `AppShell` | §8.1 | Client/Server | Responsive `56px` utility navbar + `252px`/`68px` accordion sidebar shell |
| `TopNavbar` | §10.1 | Client | `56px` sticky navbar: toggle, circular V-mark, wallet pill, theme toggle, status/locale, `?`, bell, 9-dot grid, avatar menu |
| `SubPaneBar` | §10.1 | Server | `44px` document/action sub-bar with `28px` outline actions |
| `AccordionSidebar` | §10.2 | Client | `252px`/`68px` collapsible rail, tinted active pill, hairline guide + `14px` hollow circle sub-items, Logout, promo card, `«` strip |
| `HeroPromoBanner` | §10.12 (1) | Server/Client | `16px` rounded hero banner with countdown pill, gold primary CTA, disclosure, graphic slot |
| `MetricsTickerStrip` | §10.12 (2) | Client | 5-item live metrics ticker (`12px` rounded cards, `tabular-nums`, signed delta pills) |
| `AccountOverviewCard` | §10.12 (3) | Client | `16px` outer card framing 2-col `12px` recessed account summary + quick-start panels |
| `QuickAccessBar` | §10.12 (4) | Server | Slim `16px` horizontal strip with quick-launch pill buttons/links |
| `CashflowChartCard` | §10.12 (5a) | Client | `7/12` `16px` card with `1M/3M/6M/1Y` segmented control, In/Out/Net pills, crisp SVG chart |
| `PortfolioOverviewCard` | §10.12 (5b) | Server/Client | `5/12` `16px` card: `Total Liquidity`, split bar, 2×2 `12px` KPI grid, Deposit/Transfer/Withdraw CTAs |
| `ActivityWidget` | §10.12 (6) | Client | `16px` tabbed activity card with live dot, filter, 3-col KPI strip, underline tabs |
| `RecentActivityTable` | §10.9 / §10.12 (7) | Client | `16px` rounded table, recessed uppercase `11px 600` header bar, horizontal-only dividers |
| `DashboardFooter` | §10.12 (8) | Server/Client | `16px` 4-col institutional footer, risk disclosure strip, `Secured Connection`, `Back to top ↑` |
| `SettingsLayout` | §8.2 / §10.3 | Server | `224px` master-detail sub-nav rail + centered `624px` focused column |
| `PageHeader` | §10.4 | Server | `H1` (`20–24px`), optional refresh button, single-line subtitle, trailing actions |
| `SectionHeader` | §10.5 | Server | `13–14px` section heading, `12px` helper caption, optional `--text-brand` inline link |
| `SettingsGroup` | §10.7 | Server | Single `8px`-radius hairline wrapper with internal `1px` horizontal dividers |
| `SettingsRow` | §10.7 | Server | `56px` horizontal label/control row (stacks vertically `< 768px`) |
| `ModeCard` | §10.6 | Client | Selectable 2-col radio option card (`role="radio"`, selected hairline sheen, zero lift) |
| `SegmentedToggle` | §10.8 (8a) | Client | `28–30px` pill track with elevated active thumb |
| `ToggleSwitch` | §10.8 (8b) | Client | `44×24px` pill switch (`16px` thumb, `translateX(20px)`, `role="switch"`) |
| `PillDropdown` | §10.8 (8c) | Client | `28–30px` icon + label + muted suffix + chevron menu trigger |
| `Input` | §10.8 (8d) | Client | Recessed `34px` input with focus ring, secret reveal option, `aria-invalid` support |
| `MonospaceField` | §10.8 (8f) | Client | `JetBrains Mono` `tabular-nums` ID/hash/address row or field with truncate + copy button |
| `SearchBar` | §10.8 (8g) | Client | `32px` recessed search bar with leading `Search` icon and optional `⌘K` keycap |
| `InfoTooltip` | §10.8 (8h) | Client | Hover + focus + click/tap accessible `(i)` popover (`max-width: 260px`) |
| `DonutProgressRing` | §10.8 (8e) | Server | `32px` SVG donut (`3.5–4px` stroke, `butt` cap, 12 o'clock start, `tabular-nums` %) |
| `Button` | §11.1 | Server | Primary gold-gradient CTA (max 1/section), neutral outline, ghost, and danger variants |
| `StatusChip` | §10.9 | Server | `22px` hairline tint chip (`+` optional `6px` dot; max 1 per table row) |
| `KpiStrip` | §11.1 | Server | Flat single-row hairline summary strip with `2 dp` summary + `6 dp` exact tooltip |
| `DataTable` | §10.9 / §11.2 | Client | Horizontal-only hairline grid (`TanStack Table v8` + `TanStack Virtual`), `tabular-nums` |
| `DataTableToolbar` | §11.2 | Client | Filter bar, `nuqs` (`parseAsStringLiteral` sort allowlist), `Reset Filters`, `25/50/100/250`, export |
| `CommandBar` | §10.10 | Client | Floating `⌘K` / quick-command bar (`--elevation-popover`, circular gold send CTA) |
| `Skeleton` | §11.2 | Server | Exact-height CLS-safe flat placeholder with subtle sheen (`prefers-reduced-motion` static) |
| `EmptyState` | §11.2 | Server | Centered `20px` icon, `13px` title, 1-sentence guidance, max 1 CTA |
| `ToastProvider` | §11.2 | Client | Bottom-right `--z-toast` stack (`role="status"` / `role="alert"`, `3px` status bar) |
| `ConfirmModal` | §11.2 | Client | Focus-trapped `440px` modal showing exact `6 dp` totals and optional TOTP step-up |
| `SlideOverDrawer` | §11.2 | Client | Right-anchored `420–560px` panel (full-screen `< 768px`, focus-trapped) |
| `FileDropzone` | §11.2 | Client | Dashed upload zone (Deposit Slips `<= 5 MB`; `ops.*` Popups `<= 2 MB · 600×450px`) |
| `StatusStepper` | §11.2 | Server | 8-state USDT deposit stepper mapped 1:1 to DB enum + `mismatch_detail` banner |
| `MakerCheckerBar` | §11.2 | Client | Dual-control Admin withdrawal bar disabling self-approval with inline rationale |
| `BinaryTreeView` | §11.2 | Client | `d3-hierarchy` `tree()` SVG (`<= 63` nodes, `2–6` levels, roving `tabindex`, mobile Leg Drilldown) |

---

## 12. Visual & Engineering Quality Gate (Pre-Merge Checklist)

- [ ] Zero occurrences of master logo raster's defective `PERSPECT'VE` tagline anywhere in the app.
- [ ] Unpremultiplied-alpha lossless WebP/PNG logo assets used (zero `#000000` seam box or RGB-threshold halo); CSS-toggled dual-theme `<BrandLockup />` renders zero SSR flash.
- [ ] Zero raw color literals (`#hex`, `rgb()`, `hsl()`, `oklch()`, `oklab()`) inside `apps/web/src/**/*.{ts,tsx,js,jsx}` (enforced by ESLint; `globals.css` exempt).
- [ ] `@custom-variant dark` bound to `[data-theme="dark"]`; `--elevation-*` mapped cleanly to `--shadow-*` (zero self-referencing vars); no Tailwind `/opacity` chained onto pre-alpha `rgba(...)` border tokens.
- [ ] Theme uses SSR `vantora_theme` cookie with zero inline `<script>` (strict nonce CSP clean).
- [ ] `VANTORA_Logo_8K_Original_Unchanged.png` excluded in `.dockerignore`; light-mode bronze variants used on `[data-theme="light"]`.
- [ ] Zero separate UI workspace package imports or references — all shared primitives live strictly in `apps/web/src/components/ui/` and tokens in `apps/web/src/app/globals.css`.
- [ ] Zero third-party Flexy green brand fills or Flexy Markets / Ajaraa copy, names, emails, or platform labels anywhere in UI/docs.
- [ ] `Plus Jakarta Sans` + `Inter` + `JetBrains Mono` wired via `next/font/google` on `<html>`; `--radius-lg` (`8px`), `--radius-xl` (`12px`), and `--radius-2xl` (`16px`) aligned with Tailwind v4.
- [ ] `56px` sticky utility navbar + `252px`/`68px` collapsible accordion sidebar (vertical hairline guide + `14px` hollow circle sub-items, Logout, promo card, `«` collapse strip) verified expanded and collapsed.
- [ ] Rounded `RecentActivityTable` uses recessed uppercase `11px 600` (`--bg-surface-2`) header bar, horizontal-only `1px` row dividers, zero vertical borders, zero zebra striping, and max 1 status pill per row.
- [ ] Every numeric value, percentage, timestamp, and balance carries `tabular-nums`.
- [ ] Max 2 visual container tiers (`16px` outer card → `12px` recessed inner panel or `1px` internal dividers) — zero uncontrolled box soup or heavy drop shadows; dark cards flat, light cards subtle `--elevation-card` only.
- [ ] Only `lucide-react` outline icons used at standard stroke/size tiers.
- [ ] 8-state USDT deposit stepper matches canonical DB enum (`created`, `opened`, `tx_submitted`, `confirmed`, `credited`, `expired`, `failed`, `rejected` + `mismatch_detail` banner); deposit slip uploads capped at `5 MB`, popups at `2 MB · 600×450px`, Member-side KYC upload UI disabled.
- [ ] Dark mode default + `[data-theme="light"]` warm alabaster parity verified side by side.
- [ ] Keyboard navigation (`Tab`, `Enter`, `Space`, `Esc`, accordion toggle, binary tree roving `tabindex`) and `:focus-visible` gold ring verified.
- [ ] Tested at desktop (`>= 1280px`), tablet (`768–1279px`), and mobile (`< 768px`, incl. 2-col Leg Drilldown cards) with zero horizontal page overflow.
