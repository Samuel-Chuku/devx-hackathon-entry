import { deserializeAddress, serializeData } from "@meshsdk/core";
import { describe, expect, it } from "vitest";

import { mintTestDollars, TUSD_MAX_PER_TX, tusdPolicyId, tusdUnit } from "./testToken.js";

import {
  addressData,
  bech32Encode,
  bundledBlueprint,
  collateral,
  decodeListing,
  decodePosition,
  delivery,
  fillFee,
  getBundledValidators,
  hasBundledBlueprint,
  type Listing,
  listingData,
  type Position,
  positionData,
  positionValue,
  scriptAddressOf,
  scriptCredential,
  type Series,
  seriesData,
  seriesId,
  stakeKeyHashOf,
  strikePay,
  swornScripts,
  termsError,
} from "./sworn.js";

// Offline: encodings, ids, arithmetic and script derivation are pure.

const TUSD = "cc".repeat(28) + "74555344"; // fixtures.tusd on-chain
const series = (kind: "call" | "put"): Series => ({
  kind,
  underlying: "lovelace",
  quote: TUSD,
  strikeNum: 1n,
  strikeDen: 2n,
  unitSize: 10_000_000n,
  expiry: 1_000_000n,
});

// A preprod base address and its parts (the S0 deployer wallet: public data).
const BASE =
  "addr_test1qreuatuv24uarzs25lcj5zqg8ts576ql8jthag6jhfh3rf74lculhss5hxz07a77ja4gvh5n550zkgtpmtvl0ktdtnlsr9kv8k";
const REWARD = "stake_test1ur2luw0mcg2tnp8lwl0fw65xt6f6283ty9sa4k0hm9k4elcckfdlc";

describe("series id (golden vectors shared with on-chain sworn_option tests)", () => {
  it("encodes SeriesParams exactly as Aiken's cbor.serialise does", () => {
    expect(serializeData(seriesData(series("call")))).toBe(
      "d8799fd879809f4040ff9f581ccccccccccccccccccccccccccccccccccccccccccccccccccccccccc4474555344ff01021a009896801a000f4240ff",
    );
  });

  it("hashes to the on-chain series_id for a call and a put", () => {
    expect(seriesId(series("call"))).toBe("670376ea56def49a51393c4cb64bec01853afddeeabc6f490506c286");
    expect(seriesId(series("put"))).toBe("d43697f0d490d453eac9dbcc514a15e7fc9b0ba2a2356404ad403058");
  });

  it("gives equal terms the same token and different terms different ones", () => {
    expect(seriesId(series("call"))).toBe(seriesId({ ...series("call") }));
    expect(seriesId({ ...series("call"), expiry: 1_000_001n })).not.toBe(seriesId(series("call")));
  });
});

describe("strike arithmetic (design §2.1)", () => {
  it("pays strike_num/strike_den quote per underlying unit", () => {
    expect(strikePay(series("call"))).toBe(5_000_000n);
  });

  it("locks the underlying for a call and the quote for a put", () => {
    expect(collateral(series("call"))).toEqual({ unit: "lovelace", perToken: 10_000_000n });
    expect(collateral(series("put"))).toEqual({ unit: TUSD, perToken: 5_000_000n });
    expect(delivery(series("call"))).toEqual({ unit: TUSD, perToken: 5_000_000n });
    expect(delivery(series("put"))).toEqual({ unit: "lovelace", perToken: 10_000_000n });
  });

  it.each([
    [{ strikeNum: 0n }, /numerator/],
    [{ strikeDen: 0n }, /denominator/],
    [{ unitSize: 0n }, /unit size/],
    [{ unitSize: 3n }, /divide exactly/],
    [{ quote: "lovelace" }, /must differ/],
  ])("rejects invalid terms %o", (change, message) => {
    expect(termsError({ ...series("call"), ...change })).toMatch(message);
  });

  it("holds exactly the collateral for the outstanding tokens", () => {
    expect(positionValue(series("call"), 3n)).toEqual({ lovelace: 30_000_000n });
    expect(positionValue(series("call"), 0n)).toEqual({ lovelace: 0n });
    expect(positionValue(series("put"), 3n)).toEqual({ [TUSD]: 15_000_000n });
    expect(positionValue(series("put"), 2n, 1_500_000n)).toEqual({ [TUSD]: 10_000_000n, lovelace: 1_500_000n });
    // A put Position(0) keeps only its min-ADA: no zero-quantity token entry.
    expect(positionValue(series("put"), 0n, 1_500_000n)).toEqual({ lovelace: 1_500_000n });
  });

  it("accepts valid terms", () => {
    expect(termsError(series("call"))).toBeNull();
  });
});

describe("fill fee (fee model (b), design §2.4)", () => {
  it("takes fee_bps of the price, rounded down", () => {
    expect(fillFee(2_000_000n, 1000n)).toBe(200_000n);
    expect(fillFee(19n, 1000n)).toBe(1n);
    expect(fillFee(9n, 1000n)).toBe(0n);
    expect(fillFee(5_000_000n, 0n)).toBe(0n);
  });
});

describe("addresses and stake keys", () => {
  it("reads the writer's stake key from the base address", () => {
    const stake = stakeKeyHashOf(BASE);
    expect(stake).toMatch(/^[0-9a-f]{56}$/);
    expect(stake).toBe("d5fe39fbc214b984ff77de976a865e93a51e2b2161dad9f7d96d5cff");
    // The S0 gotcha: a reward address's key hash comes back as pubKeyHash.
    expect(deserializeAddress(REWARD).stakeCredentialHash).not.toBe(stake);
    expect(deserializeAddress(REWARD).pubKeyHash).toBe(stake);
  });

  it("refuses an address with no stake key", () => {
    const enterprise = scriptAddressOf("ab".repeat(28), 0);
    expect(() => stakeKeyHashOf(enterprise)).toThrow(/no stake key/);
  });

  it("puts the writer's stake key on the Position address", () => {
    const stake = stakeKeyHashOf(BASE);
    const addr = scriptAddressOf("ab".repeat(28), 0, stake);
    const parts = deserializeAddress(addr);
    expect(parts.scriptHash).toBe("ab".repeat(28));
    expect(parts.stakeCredentialHash).toBe(stake);
  });

  it("names a script credential in CIP-5 form", () => {
    expect(bech32Encode("addr_vkh", deserializeAddress(BASE).pubKeyHash)).toBe(
      "addr_vkh17082lrz408gc5z487y4qszp6u98ks8eujal2x546dug6w89jcwa",
    );
    expect(scriptCredential("c654c548070ccadbad4e83898f2327dc63c75365fde19ba4c09152e3")).toBe(
      "script1ce2v2jq8pn9dht2wswyc7ge8m33uw5m9lhsehfxqj9fwxfnlrzq",
    );
  });

  it("encodes an Address with an inline stake key", () => {
    const a = deserializeAddress(BASE);
    expect(addressData(BASE)).toEqual({
      alternative: 0,
      fields: [
        { alternative: 0, fields: [a.pubKeyHash] },
        { alternative: 0, fields: [{ alternative: 0, fields: [{ alternative: 0, fields: [a.stakeCredentialHash] }] }] },
      ],
    });
  });
});

describe("datums round-trip", () => {
  it("decodes a PositionDatum it encoded", () => {
    const p: Position = {
      series: series("put"),
      writer: "01".repeat(28),
      writerPayout: BASE,
      outstanding: 3n,
    };
    expect(decodePosition(serializeData(positionData(p)), 0)).toEqual(p);
  });

  it("decodes a ListingDatum it encoded", () => {
    const l: Listing = {
      seller: "05".repeat(28),
      sellerPayout: BASE,
      option: "aa".repeat(28) + seriesId(series("call")),
      priceAsset: "lovelace",
      pricePerUnit: 1_000_000n,
    };
    expect(decodeListing(serializeData(listingData(l)), 0)).toEqual(l);
  });

  it("rejects a datum of the wrong shape", () => {
    expect(() => decodePosition(serializeData(listingData({
      seller: "05".repeat(28),
      sellerPayout: BASE,
      option: TUSD,
      priceAsset: "lovelace",
      pricePerUnit: 1n,
    })), 0)).toThrow();
  });
});

describe.runIf(hasBundledBlueprint())("scripts from the bundled blueprint", () => {
  const nft = (tokenName: string) => ({ policyId: "11".repeat(28), tokenName });

  it("bundles both validators", () => {
    const v = getBundledValidators();
    expect(v.option.length).toBeGreaterThan(0);
    expect(v.listing.length).toBeGreaterThan(0);
  });

  it("binds both scripts to the Settings NFT", () => {
    const a = swornScripts(nft("73657474696e6773"));
    const b = swornScripts(nft("00"));
    expect(a.optionHash).toMatch(/^[0-9a-f]{56}$/);
    expect(a.optionHash).not.toBe(a.listingHash);
    expect(b.optionHash).not.toBe(a.optionHash);
    expect(b.listingHash).not.toBe(a.listingHash);
  });
});

describe.runIf(hasBundledBlueprint())("tUSD faucet", () => {
  it("has one policy id on every network: the blueprint's tusd_faucet hash", () => {
    const hash = (bundledBlueprint!.validators.find((v) => v.title === "tusd_faucet.tusd_faucet.mint") as { hash: string }).hash;
    expect(tusdPolicyId()).toBe(hash);
    expect(tusdUnit()).toBe(hash + "74555344"); // "tUSD"
  });

  it.each([0n, -1n, TUSD_MAX_PER_TX + 1n])("refuses to build a mint of %s base units", async (amount) => {
    await expect(
      mintTestDollars({ provider: undefined as never, network: "preprod", wallet: undefined as never, amount }),
    ).rejects.toThrow(/per transaction/);
  });
});
