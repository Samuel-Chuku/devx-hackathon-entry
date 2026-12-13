import { describe, expect, it } from "vitest";
import type { Series } from "sworn-off-chain";

import { QUOTE, TUSDM } from "./chain";
import { groupListings, listingKey, type MarketListing, payChoices } from "./market";

// Market and Protect: which listings show, how they group, which comes first.

const NOW = 1_800_000_000_000n;
const s = (kind: "call" | "put", strike: [bigint, bigint], expiry: bigint): Series => ({
  kind,
  underlying: "lovelace",
  quote: QUOTE,
  strikeNum: strike[0],
  strikeDen: strike[1],
  unitSize: 10_000_000n,
  expiry,
});
let n = 0;
const listing = (series: Series | undefined, price: bigint, priceAsset = "lovelace", seller = "addr_test1seller"): MarketListing =>
  ({
    utxo: { input: { txHash: `${(++n).toString(16).padStart(64, "0")}`, outputIndex: 0 }, output: { address: "", amount: [] } },
    listing: { seller: "aa", sellerPayout: seller, option: "", priceAsset, pricePerUnit: price },
    units: 3n,
    series,
  }) as unknown as MarketListing;

const callSoon = s("call", [4n, 5n], NOW + 86_400_000n);
const callLater = s("call", [4n, 5n], NOW + 7n * 86_400_000n);
const putSoon = s("put", [3n, 5n], NOW + 86_400_000n);
const expired = s("call", [4n, 5n], NOW - 1n);

describe("groupListings", () => {
  const ls = [
    listing(callLater, 9_000_000n),
    listing(callSoon, 10_000_000n),
    listing(callSoon, 4_000_000n, QUOTE),
    listing(callSoon, 6_000_000n),
    listing(putSoon, 5_000_000n, "lovelace", "addr_test1putwriter"),
    listing(expired, 1_000_000n),
    listing(undefined, 1_000_000n),
  ];

  it("lists only live series with known terms, soonest expiry first", () => {
    const g = groupListings(ls, NOW);
    expect(g.flat()).toHaveLength(5);
    expect(g.map((x) => x[0]!.series!.expiry)).toEqual([NOW + 86_400_000n, NOW + 86_400_000n, NOW + 7n * 86_400_000n]);
  });

  it("within a series: ADA prices first, then the cheapest", () => {
    const calls = groupListings(ls, NOW, "call").find((x) => x[0]!.series === callSoon)!;
    expect(calls.map((l) => [l.listing.priceAsset, l.listing.pricePerUnit])).toEqual([
      ["lovelace", 6_000_000n],
      ["lovelace", 10_000_000n],
      [QUOTE, 4_000_000n],
    ]);
  });

  it("pay with: only listings priced in that asset", () => {
    const withUsdm = [...ls, listing(callSoon, 3_000_000n, TUSDM)];
    expect(groupListings(withUsdm, NOW, "all", "", TUSDM).flat().map((l) => l.listing.priceAsset)).toEqual([TUSDM]);
    expect(groupListings(withUsdm, NOW, "all", "", QUOTE).flat().map((l) => l.listing.priceAsset)).toEqual([QUOTE]);
    expect(groupListings(withUsdm, NOW, "all", "", "lovelace").flat()).toHaveLength(4);
    expect(groupListings(withUsdm, NOW, "all", "", "all").flat()).toHaveLength(6);
  });

  it("orders series of the same expiry by strike", () => {
    const g = groupListings(ls, NOW).slice(0, 2);
    expect(g.map((x) => x[0]!.series!.kind)).toEqual(["put", "call"]); // $0.60 before $0.80
  });

  it("filters by kind and by a search on the series or the seller", () => {
    expect(groupListings(ls, NOW, "put").flat()).toHaveLength(1);
    expect(groupListings(ls, NOW, "all", "put · $0.60").flat()).toHaveLength(1);
    expect(groupListings(ls, NOW, "all", "putwriter").flat()).toHaveLength(1);
    expect(groupListings(ls, NOW, "all", "nothing like this")).toEqual([]);
  });

  it("keys a listing by its output reference", () => {
    expect(listingKey(ls[0]!)).toMatch(/^[0-9a-f]{64}#0$/);
  });
});

describe("payChoices (the buy ticket's Pay with)", () => {
  it("one listing per token for the same option: the current one, else the cheapest; not your own, not other series", () => {
    const cur = listing(callSoon, 5_000_000n, QUOTE);
    const usdmDear = listing(callSoon, 6_000_000n, TUSDM);
    const usdmCheap = listing(callSoon, 4_000_000n, TUSDM);
    const adaMine = { ...listing(callSoon, 30_000_000n), listing: { ...listing(callSoon, 30_000_000n).listing, seller: "me" } } as MarketListing;
    const otherSeries = listing(callLater, 1_000_000n, "lovelace");
    const cheaperTusd = listing(callSoon, 1_000_000n, QUOTE);
    const m = payChoices(cur, [cur, usdmDear, usdmCheap, adaMine, otherSeries, cheaperTusd], "me");
    expect([...m.keys()].sort()).toEqual([QUOTE, TUSDM].sort());
    expect(m.get(QUOTE)).toBe(cur);
    expect(m.get(TUSDM)).toBe(usdmCheap);
  });
});
