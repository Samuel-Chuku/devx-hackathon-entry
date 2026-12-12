import { describe, expect, it } from "vitest";

import { parse6, parseStrike, show } from "./format.js";
import { walletDelta } from "./cost.js";

const ME = "addr_me";

describe("walletDelta (full cost before signing)", () => {
  it("is what the wallet's inputs put in minus what its outputs get back", () => {
    const d = walletDelta(
      {
        inputs: [{ address: ME, value: { lovelace: 100_000_000n, tusd: 50n } }],
        outputs: [
          { address: "addr_seller", value: { lovelace: 18_000_000n } },
          { address: "addr_fee", value: { lovelace: 2_000_000n } },
          { address: ME, value: { lovelace: 79_700_000n, tusd: 50n, option: 2n } },
        ],
      },
      (a) => a === ME,
    );
    // 20 ADA premium + 0.3 ADA network fee; the tokens are unchanged; +2 options.
    expect(d).toEqual(new Map([["lovelace", -20_300_000n], ["option", 2n]]));
  });

  it("ignores inputs and outputs of other addresses", () => {
    const d = walletDelta(
      { inputs: [{ address: "addr_script", value: { lovelace: 5n } }], outputs: [] },
      (a) => a === ME,
    );
    expect(d.size).toBe(0);
  });
});

describe("amount formats", () => {
  it("shows and parses 6-decimal amounts", () => {
    expect(show(1_500_000n)).toBe("1.5");
    expect(show(-2_000_000n)).toBe("-2");
    expect(parse6("0.45")).toBe(450_000n);
    expect(parse6("1.2345678")).toBeNull();
    expect(parse6("abc")).toBeNull();
  });

  it("parses a strike into a reduced fraction", () => {
    expect(parseStrike("0.45")).toEqual({ strikeNum: 9n, strikeDen: 20n });
    expect(parseStrike("2")).toEqual({ strikeNum: 2n, strikeDen: 1n });
    expect(parseStrike("0")).toBeNull();
  });
});
