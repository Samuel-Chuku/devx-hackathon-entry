import { describe, expect, it } from "vitest";

import { MIN_UNIT, nextCount, splits, strikeTooPrecise } from "./terms";

const ada = (n: number) => BigInt(n * 1_000_000);

describe("sell as: how many options a size splits into", () => {
  it("steps to the next count that splits evenly", () => {
    expect(nextCount(ada(1000), 5n, 1n)).toBe(8n); // 6 and 7 do not divide 1,000 ADA into whole lovelace
    expect(nextCount(ada(1000), 5n, -1n)).toBe(4n);
    expect(nextCount(ada(1000), 1n, -1n)).toBeUndefined();
  });

  it("never makes an option cover less than the minimum deposit", () => {
    expect(nextCount(ada(10), 4n, 1n)).toBe(5n); // 2 ADA each
    expect(nextCount(ada(10), 5n, 1n)).toBeUndefined(); // 10 options of 1 ADA would be too small
    expect(splits(ada(10), 5n)).toBe(true);
    expect(splits(ada(10), 10n)).toBe(false);
    expect(MIN_UNIT).toBe(ada(2));
  });

  it("stops at 100 options", () => {
    expect(nextCount(ada(10_000), 100n, 1n)).toBeUndefined();
  });

  it("refuses a count that does not divide the size", () => {
    expect(splits(ada(1000), 3n)).toBe(false); // 333.333333… ADA
    expect(splits(ada(999), 3n)).toBe(true);
  });
});

describe("custom strike precision", () => {
  it("allows up to 6 decimals, tUSD's precision", () => {
    expect(strikeTooPrecise("0.18")).toBe(false);
    expect(strikeTooPrecise("0.123456")).toBe(false);
    expect(strikeTooPrecise("0.1234567")).toBe(true);
    expect(strikeTooPrecise(" 1.0000001 ")).toBe(true);
  });
});
