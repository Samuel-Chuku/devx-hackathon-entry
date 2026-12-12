// Rules for the write form's terms (Earn, Protect: write a put).

/** Each option must cover at least this much ADA (an ADA output's minimum deposit is about 2 ADA). */
export const MIN_UNIT = 2_000_000n;
export const MAX_OPTIONS = 100n;

/** The next count, up or down, that splits `size` (lovelace) into whole options of at least MIN_UNIT. */
export function nextCount(size: bigint, from: bigint, dir: 1n | -1n): bigint | undefined {
  for (let n = from + dir; n >= 1n && n <= MAX_OPTIONS; n += dir) {
    if (size % n === 0n && size / n >= MIN_UNIT) return n;
  }
  return undefined;
}

/** Whether `size` splits into `n` whole options of at least MIN_UNIT. */
export function splits(size: bigint, n: bigint): boolean {
  return n >= 1n && size > 0n && size % n === 0n && size / n >= MIN_UNIT;
}

/** tUSD has 6 decimals, so a strike is exact to 6 decimals per ADA; a 7th would be cut on display. */
export function strikeTooPrecise(text: string): boolean {
  return /\.\d{7,}$/.test(text.trim());
}
