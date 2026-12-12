import type { OptionKind } from "sworn-off-chain";

import { MIN_ORDER } from "./chain";

// Payoff at expiry, for the tickets' charts and their "Breakeven at expiry".
// Display only: no transaction depends on these numbers. Prices are ADA in
// dollars (tUSD per ADA); sizes and premiums are plain numbers of their unit.

export type Payoff = { pl: (price: number) => number; breakeven?: number };

/**
 * Writing and listing (Earn: a call, Protect: a put), premium in ADA, P/L in
 * ADA against simply holding. A call writer keeps the premium and gives up the
 * upside above the strike K; a put writer keeps the premium and, below K, buys
 * ADA at K for more than it is worth.
 */
export function writerPayoff(kind: OptionKind, sizeAda: number, premiumAda: number, K: number): Payoff {
  if (kind === "call") {
    return {
      pl: (p) => premiumAda - sizeAda * Math.max(0, 1 - K / p),
      breakeven: sizeAda > premiumAda ? K / (1 - premiumAda / sizeAda) : undefined,
    };
  }
  return {
    pl: (p) => premiumAda - sizeAda * Math.max(0, K / p - 1),
    breakeven: sizeAda > 0 ? K / (1 + premiumAda / sizeAda) : undefined,
  };
}

/**
 * Buying (Market, Protect), P/L in the premium's unit. Paid in ADA, the payout
 * is valued at the ADA price p; paid in tUSD, it is valued in dollars. A call
 * is the right to buy `size` ADA at K, a put the right to sell it at K.
 */
export function buyerPayoff(kind: OptionKind, premiumInAda: boolean, size: number, premium: number, K: number): Payoff {
  if (kind === "call") {
    return premiumInAda
      ? { pl: (p) => size * Math.max(0, 1 - K / p) - premium, breakeven: premium < size ? K / (1 - premium / size) : undefined }
      : { pl: (p) => size * Math.max(0, p - K) - premium, breakeven: K + premium / size };
  }
  return premiumInAda
    ? { pl: (p) => (size * Math.max(0, K - p)) / p - premium, breakeven: K / (1 + premium / size) }
    : { pl: (p) => size * Math.max(0, K - p) - premium, breakeven: K - premium / size > 0 ? K - premium / size : undefined };
}

/** The minimum order (design §2.4): about 20 ADA or 20 tUSD of premium. */
export function minOrder(priceAsset: string): bigint {
  return priceAsset === "lovelace" ? MIN_ORDER.ada : MIN_ORDER.tusd;
}

/** Fewest options from a listing whose premium reaches the minimum order (or the whole listing). */
export function minUnits(pricePerUnit: bigint, available: bigint, priceAsset: string): bigint {
  const n = (minOrder(priceAsset) + pricePerUnit - 1n) / pricePerUnit;
  return n < 1n ? 1n : n > available ? available : n;
}

/** Whether buying `units` from a listing meets the minimum order (the whole listing always does). */
export function meetsMinOrder(units: bigint, pricePerUnit: bigint, available: bigint, priceAsset: string): boolean {
  return units === available || units * pricePerUnit >= minOrder(priceAsset);
}
