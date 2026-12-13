import { describe, expect, it } from "vitest";

import { allowedDollars, assetName, DOLLARS, dollarsText, QUOTE, TUSDM } from "./chain";
import { minUnits } from "./payoff";

// The dollars Sworn settles in: Moneta's tUSDM (the default) and Sworn's own
// tUSD. Which the app offers follows the live Settings.

describe("dollars", () => {
  it("tUSDM is Moneta's preprod token (CIP-68 333 'tUSDM') and comes first", () => {
    expect(TUSDM).toBe("e675b46e4d2242c991a8932a99db3044e80515ae14b4c4ccf6b3f4c9" + "0014df10745553444d");
    expect(DOLLARS[0]!.name).toBe("tUSDM");
    expect(assetName(TUSDM)).toBe("tUSDM");
    expect(assetName(QUOTE)).toBe("tUSD");
    expect(assetName("lovelace")).toBe("ADA");
  });

  it("offers only what Settings allow, tUSDM first; tUSD alone before Settings load", () => {
    expect(allowedDollars([QUOTE, TUSDM]).map((d) => d.name)).toEqual(["tUSDM", "tUSD"]);
    expect(allowedDollars([QUOTE]).map((d) => d.name)).toEqual(["tUSD"]);
    expect(allowedDollars(undefined).map((d) => d.name)).toEqual(["tUSD"]);
  });

  it("amounts per dollar, never added together", () => {
    expect(dollarsText({ [QUOTE]: 5_000_000n, [TUSDM]: 18_000_000n })).toBe("18.00 tUSDM · 5.00 tUSD");
    expect(dollarsText({ [TUSDM]: -2_500_000n }, 2, true)).toBe("−2.50 tUSDM");
    expect(dollarsText({})).toBe("");
  });

  it("the minimum order counts tUSDM like any dollar: 20 of it", () => {
    expect(minUnits(4_000_000n, 10n, TUSDM)).toBe(5n);
  });
});
