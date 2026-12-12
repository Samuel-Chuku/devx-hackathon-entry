import { describe, expect, it } from "vitest";

import { buyerPayoff, meetsMinOrder, minUnits, writerPayoff } from "./payoff";

// The payoff shown on every ticket. Display only, but it is the product's
// argument ("the most you can lose"), so its shape is pinned here.

const K = 0.2;
const grid = Array.from({ length: 200 }, (_, i) => 0.01 + i * 0.005); // $0.01 … $1.00

describe("writerPayoff (Earn, Protect: write and list)", () => {
  it("call: keeps the premium up to the strike, gives up the upside above it", () => {
    const { pl, breakeven } = writerPayoff("call", 1000, 20, K);
    expect(pl(0.1)).toBeCloseTo(20);
    expect(pl(K)).toBeCloseTo(20);
    expect(pl(0.4)).toBeCloseTo(20 - 1000 * 0.5); // sold at 0.20 what is worth 0.40
    expect(breakeven).toBeCloseTo(0.2 / 0.98, 10);
    expect(pl(breakeven!)).toBeCloseTo(0, 9);
    expect(breakeven!).toBeGreaterThan(K);
  });

  it("put: keeps the premium above the strike, buys ADA dear below it", () => {
    const { pl, breakeven } = writerPayoff("put", 1000, 20, K);
    expect(pl(0.3)).toBeCloseTo(20);
    expect(pl(0.1)).toBeCloseTo(20 - 1000 * 1); // pays 0.20 for ADA worth 0.10
    expect(pl(breakeven!)).toBeCloseTo(0, 9);
    expect(breakeven!).toBeLessThan(K);
  });

  it("a writer never makes more than the premium", () => {
    for (const kind of ["call", "put"] as const) {
      const { pl } = writerPayoff(kind, 1000, 20, K);
      for (const p of grid) expect(pl(p)).toBeLessThanOrEqual(20 + 1e-9);
    }
  });

  it("no breakeven when the premium is at least the size (call)", () => {
    expect(writerPayoff("call", 10, 10, K).breakeven).toBeUndefined();
  });
});

describe("buyerPayoff (Market, Protect: buy)", () => {
  const cases = [
    ["call", true],
    ["call", false],
    ["put", true],
    ["put", false],
  ] as const;

  it.each(cases)("%s, premium in ADA=%s: the most you can lose is the premium", (kind, inAda) => {
    const { pl } = buyerPayoff(kind, inAda, 10, 5, 0.8);
    for (const p of grid) expect(pl(p)).toBeGreaterThanOrEqual(-5 - 1e-9);
    // out of the money at expiry: exactly the premium is lost
    expect(pl(kind === "call" ? 0.5 : 1.0)).toBeCloseTo(-5);
  });

  it.each(cases)("%s, premium in ADA=%s: the breakeven is where P/L crosses zero", (kind, inAda) => {
    const { pl, breakeven } = buyerPayoff(kind, inAda, 10, 1, 0.8);
    expect(breakeven).toBeDefined();
    expect(pl(breakeven!)).toBeCloseTo(0, 9);
    if (kind === "call") expect(breakeven!).toBeGreaterThan(0.8);
    else expect(breakeven!).toBeLessThan(0.8);
  });

  it("call paid in tUSD: breakeven is strike + premium per ADA", () => {
    expect(buyerPayoff("call", false, 10, 2, 0.8).breakeven).toBeCloseTo(1.0);
  });

  it("no breakeven when it cannot be reached", () => {
    expect(buyerPayoff("call", true, 10, 10, 0.8).breakeven).toBeUndefined(); // premium = size in ADA
    expect(buyerPayoff("put", false, 10, 8, 0.8).breakeven).toBeUndefined(); // premium = the whole strike
  });

  it("the preprod demo listing: 10 ADA at $0.80 for 5 ADA breaks even at $1.60", () => {
    expect(buyerPayoff("call", true, 10, 5, 0.8).breakeven).toBeCloseTo(1.6);
  });
});

describe("minimum order (design §2.4)", () => {
  const ADA = "lovelace";
  const TUSD = "0db30015a6ae2e0e98e7e972d820ae1332ac83a431f429930748959974555344";
  const a = (n: number) => BigInt(n * 1_000_000);

  it("starts the stepper at the fewest options reaching 20 ADA or 20 tUSD of premium", () => {
    expect(minUnits(a(10), 3n, ADA)).toBe(2n);
    expect(minUnits(a(7), 10n, ADA)).toBe(3n); // 21 ≥ 20
    expect(minUnits(a(25), 3n, ADA)).toBe(1n);
    expect(minUnits(a(5), 10n, TUSD)).toBe(4n);
  });

  it("caps at the whole listing when even all of it is below the minimum", () => {
    expect(minUnits(a(5), 1n, ADA)).toBe(1n);
    expect(minUnits(a(5), 3n, ADA)).toBe(3n);
  });

  it("allows the whole listing, refuses part of it below the minimum", () => {
    expect(meetsMinOrder(1n, a(10), 3n, ADA)).toBe(false);
    expect(meetsMinOrder(2n, a(10), 3n, ADA)).toBe(true);
    expect(meetsMinOrder(1n, a(5), 1n, ADA)).toBe(true); // the whole (small) listing
    expect(meetsMinOrder(3n, a(5), 4n, ADA)).toBe(false);
  });
});
