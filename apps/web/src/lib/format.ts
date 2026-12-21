interface ParsedDecimal {
  negative: boolean;
  intPart: string;
  fracPart: string;
}

function parseDecimalString(val: string | number | null | undefined): ParsedDecimal {
  if (val === null || val === undefined) {
    return { negative: false, intPart: "0", fracPart: "" };
  }

  let raw = String(val).trim();
  if (raw === "") {
    return { negative: false, intPart: "0", fracPart: "" };
  }

  // Handle scientific notation only if a JS number happens to serialize with e/E
  if (/[eE]/.test(raw)) {
    const num = Number(raw);
    if (!Number.isFinite(num)) {
      return { negative: false, intPart: "0", fracPart: "" };
    }
    raw = num.toFixed(6);
  }

  raw = raw.replaceAll(",", "").replaceAll("$", "").replaceAll("\u2212", "-").trim();

  let negative = false;
  if (raw.startsWith("-")) {
    negative = true;
    raw = raw.slice(1);
  } else if (raw.startsWith("+")) {
    raw = raw.slice(1);
  }

  if (!/^\d*(?:\.\d*)?$/.test(raw) || raw === "." || raw === "") {
    return { negative: false, intPart: "0", fracPart: "" };
  }

  const [rawInt = "0", rawFrac = ""] = raw.split(".");
  const intPart = rawInt.replace(/^0+(?=\d)/, "") || "0";
  const fracPart = rawFrac;

  const isZero = intPart === "0" && /^0*$/.test(fracPart);
  return {
    negative: negative && !isZero,
    intPart,
    fracPart,
  };
}

function groupThousands(intPart: string): string {
  return intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
}

function formatFixedTruncate(
  val: string | number | null | undefined,
  decimals: number
): { negative: boolean; formatted: string } {
  const parsed = parseDecimalString(val);
  const frac =
    decimals > 0
      ? parsed.fracPart.slice(0, decimals).padEnd(decimals, "0")
      : "";
  const isZero = parsed.intPart === "0" && /^0*$/.test(frac);
  const formatted =
    decimals > 0
      ? `${groupThousands(parsed.intPart)}.${frac}`
      : groupThousands(parsed.intPart);
  return {
    negative: parsed.negative && !isZero,
    formatted,
  };
}

/**
 * Formats an exact decimal string or number as a 2 dp USD summary (`$12,480.58` / `−$42.50`).
 * Uses string truncation (ROUND_DOWN) — zero IEEE-754 float drift on financial strings.
 */
export function formatUsd(val: string | number): string {
  const { negative, formatted } = formatFixedTruncate(val, 2);
  return negative ? `\u2212$${formatted}` : `$${formatted}`;
}

/**
 * Formats an exact decimal string or number with full 6 dp fixed precision (`12,480.584912`).
 * Uses string truncation/padding — zero IEEE-754 float drift on financial strings.
 */
export function formatExact6(val: string | number): string {
  const { negative, formatted } = formatFixedTruncate(val, 6);
  return negative ? `\u2212${formatted}` : formatted;
}

/**
 * Formats an ISO date or timestamp strictly in UTC as YYYY-MM-DD (no synthetic time).
 */
export function formatDate(iso?: string | null): string {
  if (!iso) return "\u2014";
  const trimmed = iso.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed;
  const date = new Date(trimmed);
  if (Number.isNaN(date.getTime())) return "\u2014";

  const year = date.getUTCFullYear();
  const month = String(date.getUTCMonth() + 1).padStart(2, "0");
  const day = String(date.getUTCDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

/**
 * Formats an ISO timestamp strictly in UTC (`2026-12-21 09:58 UTC`).
 */
export function formatDateTime(iso?: string | null): string {
  if (!iso) return "\u2014";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "\u2014";

  const year = date.getUTCFullYear();
  const month = String(date.getUTCMonth() + 1).padStart(2, "0");
  const day = String(date.getUTCDate()).padStart(2, "0");
  const hour = String(date.getUTCHours()).padStart(2, "0");
  const minute = String(date.getUTCMinutes()).padStart(2, "0");
  return `${year}-${month}-${day} ${hour}:${minute} UTC`;
}

/**
 * Truncates long wallet addresses or transaction hashes (`0x4f9a…c812`).
 */
export function truncateHash(hash?: string | null): string {
  if (!hash) return "\u2014";
  const trimmed = hash.trim();
  if (trimmed.length === 0) return "\u2014";
  if (trimmed.length <= 12) return trimmed;
  return `${trimmed.slice(0, 6)}\u2026${trimmed.slice(-4)}`;
}
