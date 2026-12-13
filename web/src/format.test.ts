import { describe, expect, it } from "vitest";
import type { Series } from "sworn-off-chain";

import { amountParts, amt, leftText, seriesLabel, shortAddr, shortAmount, strikeUsd, TUSDM_UNIT, usd, usdFine } from "./format";

// The design's number rules (sworn-ui Law 4): grouped, decimals apart,
// money never rounded, units always shown.

describe("amounts", () => {
  it("splits a balance into grouped integer and decimals", () => {
    expect(amountParts(135_687_640_000n)).toEqual({ neg: false, int: "135,687", dec: ".64" });
    expect(amountParts(1_000_000_000n)).toEqual({ neg: false, int: "1,000", dec: ".00" });
    expect(amountParts(1_000_000_000n, 0)).toEqual({ neg: false, int: "1,000", dec: "" });
  });

  it("never rounds money: every significant decimal stays", () => {
    expect(amt(269_299n, "ADA")).toBe("0.269299 ADA");
    expect(amt(5_945_929n, "ADA")).toBe("5.945929 ADA");
  });

  it("always carries the unit, and signs negatives with a real minus", () => {
    expect(amt(18_000_000n, "tUSD")).toBe("18.00 tUSD");
    expect(amt(-2_500_000n, "ADA")).toBe("−2.50 ADA");
  });
});

describe("prices", () => {
  it("shows a strike as dollars per ADA, exactly", () => {
    expect(strikeUsd(1n, 5n)).toBe("$0.20");
    expect(strikeUsd(4n, 5n)).toBe("$0.80");
    expect(strikeUsd(11n, 20n)).toBe("$0.55");
    expect(strikeUsd(1n, 8n)).toBe("$0.125");
  });

  it("keeps a breakeven from looking equal to its strike", () => {
    expect(usd(0.16363)).toBe("$0.16");
    expect(usdFine(0.16363)).toBe("$0.1636");
    expect(usdFine(1.6)).toBe("$1.600");
  });
});

describe("time and labels", () => {
  it("counts down in minutes, no seconds", () => {
    const now = 1_800_000_000_000;
    expect(leftText(now + (2 * 1440 + 14 * 60 + 35) * 60_000 + 59_000, now)).toBe("2d 14h 35m left");
    expect(leftText(now + 5 * 60_000, now)).toBe("5m left");
    expect(leftText(now - 1, now)).toBe("Expired");
  });

  it("names a series the way the tables and tickets do", () => {
    const expiry = BigInt(Date.UTC(2030, 0, 30, 12)); // far off: the label shows the day only
    const s: Series = { kind: "call", underlying: "lovelace", quote: "q", strikeNum: 1n, strikeDen: 5n, unitSize: 1n, expiry };
    expect(seriesLabel(s)).toBe("ADA Call · $0.20 · 30 Jan");
    expect(seriesLabel({ ...s, kind: "put" })).toBe("ADA Put · $0.20 · 30 Jan");
    expect(seriesLabel({ ...s, quote: TUSDM_UNIT })).toBe("ADA Call · $0.20 · 30 Jan · tUSDM");
  });

  it("shortens addresses to their ends", () => {
    expect(shortAddr("addr_test1qreuatuv24uarzs25lcj5zqg8ts576kv8k")).toBe("addr_test1…kv8k");
  });
});

describe("shortAmount (the wallet pill)", () => {
  it("cuts to 4 decimals, never rounds up, keeps 2", () => {
    expect(shortAmount(19_972_886_483n)).toBe("19,972.8864");
    expect(shortAmount(5_999_999n)).toBe("5.9999");
    expect(shortAmount(0n)).toBe("0.00");
    expect(shortAmount(1_500_000n)).toBe("1.50");
  });
});
