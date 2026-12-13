import { describe, expect, it } from "vitest";

import { clearResult, orphansOf, putResult, takeOwner } from "./txResults";

// A confirmed transaction's result outlives the row or ticket that started it.

describe("tx results", () => {
  const r = { txHash: "ab", text: "Bought 1 option.", at: 1 };

  it("shows in the slot's owner, and as an orphan only once no owner is on screen", () => {
    putResult("buy", r);
    expect(orphansOf(["buy"]).map(([s]) => s)).toEqual(["buy"]);
    const release = takeOwner("buy");
    expect(orphansOf(["buy"])).toEqual([]);
    release();
    expect(orphansOf(["buy"])).toHaveLength(1);
    clearResult("buy");
  });

  it("a replaced owner (unmount then remount) keeps the same result", () => {
    putResult("portfolio:held:exercise:x", r);
    const a = takeOwner("portfolio:held:exercise:x");
    const b = takeOwner("portfolio:held:exercise:x");
    a();
    expect(orphansOf(["portfolio:held:"])).toEqual([]);
    b();
    expect(orphansOf(["portfolio:held:", "portfolio:listing:"])).toHaveLength(1);
    clearResult("portfolio:held:exercise:x");
    expect(orphansOf(["portfolio:"])).toEqual([]);
  });
});
