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
