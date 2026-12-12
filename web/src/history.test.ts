import { serializeData } from "@meshsdk/core";
import { describe, expect, it } from "vitest";
import { listingData, paymentKeyHashOf, positionData, scriptAddressOf, type Series } from "sworn-off-chain";

import { QUOTE } from "./chain";
import { type BfUtxos, eventsFrom, type HistTx, premiumFrom } from "./history";

// Portfolio's history (premium earned; exercised, closed, reclaimed) is read
// from Blockfrost-shaped transactions. These are built with the real datum
// encoders, so a change to the datum layout or to the rules breaks them.

const ME = "addr_test1qreuatuv24uarzs25lcj5zqg8ts576ql8jthag6jhfh3rf74lculhss5hxz07a77ja4gvh5n550zkgtpmtvl0ktdtnlsr9kv8k";
const OTHER = "addr_test1qq5had5zud5t0c7ncnaqv2z5ekzld7ukfw033dlctg43npr2x5aa5yaf0updj5qlccmfjrwg2eemrrs8gcvr5545mq9szptszz";
const MY_PKH = paymentKeyHashOf(ME);
const OTHER_PKH = paymentKeyHashOf(OTHER);
const POLICY = "15076f5777a5115e96e92a7db0f220066a330a8136afb3e1d9669a3b";
const LISTING_ADDR = "addr_test1wztpswcu0q4kedwd0c56pwgx2l9pye7d2hzsmv97699lhhssylf30";
const OPTION_ADDR = scriptAddressOf(POLICY, 0, "aa".repeat(28));
const mine = new Set([ME]);

const EXPIRY = 1_900_000_000_000n;
const call: Series = { kind: "call", underlying: "lovelace", quote: QUOTE, strikeNum: 4n, strikeDen: 5n, unitSize: 10_000_000n, expiry: EXPIRY };
const put: Series = { ...call, kind: "put", strikeNum: 3n, strikeDen: 5n };

const ada = (n: number) => [{ unit: "lovelace", quantity: String(n) }];
const posDatum = (s: Series, writer: string, payout: string, outstanding: bigint) =>
  serializeData(positionData({ series: s, writer, writerPayout: payout, outstanding }));
const input = (address: string, amount = ada(5_000_000), inline_datum: string | null = null, extra = {}) => ({
  address,
  amount,
  inline_datum,
  collateral: false,
  reference: false,
  ...extra,
});
const output = (address: string, amount = ada(5_000_000), inline_datum: string | null = null) => ({ address, amount, inline_datum });
const tx = (u: Omit<BfUtxos, "hash">, time = Number(EXPIRY) - 86_400_000, hash = "ab".repeat(32)): HistTx => ({
  hash,
  time,
  utxos: { hash, ...u },
});
const tag = "d8799f582000000000000000000000000000000000000000000000000000000000000000000000ff";

describe("premiumFrom: what buyers paid this wallet", () => {
  it("counts the datum-tagged payment of a Fill, net of nothing else", () => {
    const t = tx({
      inputs: [input(LISTING_ADDR, ada(2_000_000)), input(OTHER, ada(50_000_000))],
      outputs: [output(LISTING_ADDR, ada(2_000_000)), output(ME, ada(9_000_000), tag), output(OTHER, ada(40_000_000))],
    });
    expect(premiumFrom([t], mine, LISTING_ADDR)).toEqual({ ada: 9_000_000n, tusd: 0n });
  });

  it("takes the listing's returned deposit back off when the listing sells out", () => {
    const t = tx({
      inputs: [input(LISTING_ADDR, ada(2_000_000)), input(OTHER, ada(50_000_000))],
      outputs: [output(ME, ada(4_500_000 + 2_000_000), tag), output(OTHER, ada(44_000_000))],
    });
    expect(premiumFrom([t], mine, LISTING_ADDR).ada).toBe(4_500_000n);
  });

  it("counts tUSD premiums separately", () => {
    const t = tx({
      inputs: [input(LISTING_ADDR, ada(2_000_000)), input(OTHER, ada(50_000_000))],
      outputs: [
        output(LISTING_ADDR, ada(2_000_000)),
        output(ME, [{ unit: "lovelace", quantity: "1200000" }, { unit: QUOTE, quantity: "18000000" }], tag),
      ],
    });
    expect(premiumFrom([t], mine, LISTING_ADDR)).toEqual({ ada: 1_200_000n, tusd: 18_000_000n });
  });

  it("ignores change (no datum), transactions without a listing, and reference inputs", () => {
    const change = tx({
      inputs: [input(LISTING_ADDR, ada(2_000_000)), input(ME, ada(50_000_000))],
      outputs: [output(OTHER, ada(9_000_000), tag), output(ME, ada(40_000_000))],
    });
    const noListing = tx({ inputs: [input(OTHER)], outputs: [output(ME, ada(9_000_000), tag)] });
    const referenced = tx({
      inputs: [input(LISTING_ADDR, ada(2_000_000), null, { reference: true }), input(OTHER)],
      outputs: [output(ME, ada(9_000_000), tag)],
    });
    expect(premiumFrom([change, noListing, referenced], mine, LISTING_ADDR)).toEqual({ ada: 0n, tusd: 0n });
  });
});

describe("eventsFrom: exercised, closed and reclaimed", () => {
  const myPos = (s: Series, n: bigint) => posDatum(s, MY_PKH, ME, n);

  it("a holder exercising my call: funded by someone else, outstanding drops", () => {
    const t = tx({
      inputs: [input(OPTION_ADDR, ada(40_000_000), myPos(call, 4n)), input(OTHER, ada(30_000_000))],
      outputs: [output(OPTION_ADDR, ada(30_000_000), myPos(call, 3n)), output(OTHER, ada(10_000_000))],
    });
    expect(eventsFrom([t], mine, MY_PKH, POLICY)).toEqual([
      expect.objectContaining({ kind: "exercised-yours", units: 1n, amount: 10_000_000n, unit: "lovelace" }),
    ]);
  });

  it("me exercising someone else's put: funded by me, their Position", () => {
    const theirs = posDatum(put, OTHER_PKH, OTHER, 4n);
    const t = tx({
      inputs: [input(OPTION_ADDR, ada(2_000_000), theirs), input(ME, ada(30_000_000))],
      outputs: [output(OPTION_ADDR, ada(2_000_000), posDatum(put, OTHER_PKH, OTHER, 2n)), output(ME)],
    });
    expect(eventsFrom([t], mine, MY_PKH, POLICY)).toEqual([
      expect.objectContaining({ kind: "you-exercised", units: 2n, amount: 2n * 6_000_000n, unit: QUOTE }),
    ]);
  });

  it("me closing early: my Position, funded by me, before expiry", () => {
    const t = tx({
      inputs: [input(OPTION_ADDR, ada(40_000_000), myPos(call, 4n)), input(ME)],
      outputs: [output(OPTION_ADDR, ada(20_000_000), myPos(call, 2n)), output(ME)],
    });
    expect(eventsFrom([t], mine, MY_PKH, POLICY)).toEqual([expect.objectContaining({ kind: "closed", units: 2n, amount: 20_000_000n })]);
  });

  it("me closing all of it early is a close, not a reclaim: nothing continues, but before expiry", () => {
    const t = tx({ inputs: [input(OPTION_ADDR, ada(30_000_000), myPos(call, 3n)), input(ME)], outputs: [output(ME, ada(34_000_000))] });
    expect(eventsFrom([t], mine, MY_PKH, POLICY)).toEqual([expect.objectContaining({ kind: "closed", units: 3n, amount: 30_000_000n })]);
  });

  it("me reclaiming: my Position spent after expiry, nothing continues", () => {
    const t = tx(
      { inputs: [input(OPTION_ADDR, ada(30_000_000), myPos(call, 3n)), input(ME)], outputs: [output(ME, ada(34_000_000))] },
      Number(EXPIRY) + 60_000,
    );
    expect(eventsFrom([t], mine, MY_PKH, POLICY)).toEqual([expect.objectContaining({ kind: "reclaimed", units: 3n, amount: 30_000_000n })]);
  });

  it("ignores reference and collateral inputs, and Positions that are not involved", () => {
    const t = tx({
      inputs: [
        input(OPTION_ADDR, ada(40_000_000), myPos(call, 4n), { reference: true }),
        input(OPTION_ADDR, ada(40_000_000), myPos(call, 4n), { collateral: true }),
        input(ME),
      ],
      outputs: [output(ME)],
    });
    // A Position written in this transaction (an output only) is not an event either.
    const write = tx({ inputs: [input(ME, ada(50_000_000))], outputs: [output(OPTION_ADDR, ada(40_000_000), myPos(call, 4n))] });
    expect(eventsFrom([t, write], mine, MY_PKH, POLICY)).toEqual([]);
  });

  it("a listing's datum at the option address is skipped, not mistaken for a Position", () => {
    const l = serializeData(listingData({ seller: MY_PKH, sellerPayout: ME, option: POLICY + "00", priceAsset: "lovelace", pricePerUnit: 1n }));
    const t = tx({ inputs: [input(OPTION_ADDR, ada(2_000_000), l), input(OTHER)], outputs: [output(OTHER)] });
    expect(eventsFrom([t], mine, MY_PKH, POLICY)).toEqual([]);
  });
});
