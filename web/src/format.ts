import type { Series } from "sworn-off-chain";

// Amounts: ADA and tUSD both have 6 decimals. Option tokens are whole units.

export const BASE = 1_000_000n;

/** Base units as a decimal string, trailing zeros dropped: 1_500_000n → "1.5". */
export function show(n: bigint): string {
  const neg = n < 0n;
  const a = neg ? -n : n;
  const frac = (a % BASE).toString().padStart(6, "0").replace(/0+$/, "");
  return `${neg ? "-" : ""}${a / BASE}${frac ? `.${frac}` : ""}`;
}

/** A decimal string as base units; null when it is not a number with ≤ 6 decimals. */
export function parse6(s: string): bigint | null {
  const m = /^\s*(\d+)(?:\.(\d{1,6}))?\s*$/.exec(s);
  if (!m) return null;
  return BigInt(m[1]!) * BASE + BigInt((m[2] ?? "").padEnd(6, "0"));
}

/** A strike in tUSD per ADA as a reduced fraction (same base units on both sides). */
export function parseStrike(s: string): { strikeNum: bigint; strikeDen: bigint } | null {
  const m = /^\s*(\d+)(?:\.(\d+))?\s*$/.exec(s);
  if (!m) return null;
  const num = BigInt(m[1]! + (m[2] ?? ""));
  const den = 10n ** BigInt((m[2] ?? "").length);
  if (num === 0n) return null;
  const gcd = (a: bigint, b: bigint): bigint => (b === 0n ? a : gcd(b, a % b));
  const g = gcd(num, den);
  return { strikeNum: num / g, strikeDen: den / g };
}

export function strikeText(num: bigint, den: bigint): string {
  return show((num * BASE) / den);
}

export function dateText(ms: bigint | number): string {
  return new Date(Number(ms)).toLocaleString(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  });
}

// ------------------------------------------------------------ display (UI) ---
// The design's number rules (sworn-ui Law 4): tabular, grouped, decimals
// shown apart, amounts always with their unit, money never rounded.

const group = (s: string) => s.replace(/\B(?=(\d{3})+(?!\d))/g, ",");

/** Base units split for display: 1_000_500_000n → { int: "1,000", dec: ".50" }. */
export function amountParts(n: bigint, minDec = 2): { neg: boolean; int: string; dec: string } {
  const neg = n < 0n;
  const a = neg ? -n : n;
  let frac = (a % BASE).toString().padStart(6, "0").replace(/0+$/, "");
  if (frac.length < minDec) frac = frac.padEnd(minDec, "0");
  return { neg, int: group((a / BASE).toString()), dec: frac ? `.${frac}` : "" };
}

/** "1,000.50 ADA" */
export function amt(n: bigint, unit: string, minDec = 2): string {
  const p = amountParts(n, minDec);
  return `${p.neg ? "−" : ""}${p.int}${p.dec} ${unit}`;
}

/** A balance cut (not rounded) to at most `maxDec` decimals, for tight spots: 19,972.886483 → "19,972.8864". */
export function shortAmount(n: bigint, maxDec = 4, minDec = 2): string {
  const step = 10n ** BigInt(6 - maxDec);
  const p = amountParts((n / step) * step, minDec);
  return `${p.neg ? "−" : ""}${p.int}${p.dec}`;
}

/** A strike as dollars per ADA, at least 2 decimals: "$0.20". */
export function strikeUsd(num: bigint, den: bigint): string {
  const p = amountParts((num * BASE) / den, 2);
  return `$${p.int}${p.dec}`;
}

/** A plain number of dollars for chart tags: 0.2 → "$0.20". */
export function usd(x: number): string {
  return `$${x.toFixed(x < 10 ? 2 : 1)}`;
}

/** A computed price that must not look equal to the strike: 0.16363 → "$0.1636". */
export function usdFine(x: number): string {
  return `$${x.toFixed(x < 1 ? 4 : x < 10 ? 3 : 2)}`;
}

/** "30 Jan", with the time added when it is within two days: "13 Dec 18:00". */
export function dayText(ms: bigint | number): string {
  const t = Number(ms);
  const d = new Date(t);
  const day = d.toLocaleDateString("en-GB", { day: "numeric", month: "short" });
  if (Math.abs(t - Date.now()) > 2 * 86_400_000) return day;
  return `${day} ${d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}`;
}

/** Time left, minutes resolution: "2d 14h 35m left", "Expired". */
export function leftText(ms: bigint | number, now = Date.now()): string {
  let m = Math.floor((Number(ms) - now) / 60_000);
  if (m <= 0) return "Expired";
  const d = Math.floor(m / 1440);
  m -= d * 1440;
  const h = Math.floor(m / 60);
  m -= h * 60;
  return `${d ? `${d}d ` : ""}${d || h ? `${h}h ` : ""}${m}m left`;
}

/** "in 1h", "in 7d" */
export function relText(ms: number, now = Date.now()): string {
  const h = Math.round((ms - now) / 3_600_000);
  return h < 48 ? `in ${h}h` : `in ${Math.round(h / 24)}d`;
}

/** "addr_test1…7f3k" */
export function shortAddr(a: string): string {
  return a.length > 16 ? `${a.slice(0, 10)}…${a.slice(-4)}` : a;
}

/** "ADA Call · $0.80 · 19 Dec"; with `time`, the expiry time too: "19 Dec 09:23". */
/** Moneta's preprod tUSDM (policy + CIP-68 333 name); chain.ts builds the dollar list on it. */
export const TUSDM_UNIT = "e675b46e4d2242c991a8932a99db3044e80515ae14b4c4ccf6b3f4c9" + "0014df10745553444d";

export function seriesLabel(s: Series, time = false): string {
  const when = time
    ? new Date(Number(s.expiry)).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }).replace(",", "")
    : dayText(s.expiry);
  // Options settled in tUSDM say so; tUSD, the first quote, is left unnamed.
  return `ADA ${s.kind === "call" ? "Call" : "Put"} · ${strikeUsd(s.strikeNum, s.strikeDen)} · ${when}${s.quote === TUSDM_UNIT ? " · tUSDM" : ""}`;
}
