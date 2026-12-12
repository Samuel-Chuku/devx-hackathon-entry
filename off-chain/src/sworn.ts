import {
  applyParamsToScript,
  type Data,
  deserializeAddress,
  deserializeDatum,
  mConStr0,
  mConStr1,
  mConStr2,
  resolveScriptHash,
  scriptAddress,
  serializeAddressObj,
  serializeData,
} from "@meshsdk/core";
import { blake2b } from "@meshsdk/core-cst";

import { bundledBlueprint } from "./blueprint.generated.js";

// Pure, framework-agnostic Sworn bindings: the on-chain types as Plutus data,
// the series id, the strike arithmetic, and the parameterised scripts and
// their addresses. No wallet, no network, no Node-only imports, so a browser
// frontend can use all of it. Every encoding here mirrors
// ../on-chain/lib/sworn/types.ak; the golden vectors in ./sworn.test.ts and in
// the on-chain tests pin the two together.

/** Plutus language version the on-chain validators are compiled to. */
export const LANGUAGE_VERSION = "V3" as const;

// ------------------------------------------------------------- blueprint ---

/**
 * Shape of the CIP-57 blueprint produced by the on-chain `aiken build`. Only
 * the fields this library reads are named.
 */
export type Blueprint = {
  validators: { title: string; compiledCode: string; [key: string]: unknown }[];
  [key: string]: unknown;
};

/** Aiken titles are "<module>.<validator>.<purpose>"; match on the suffix. */
export function findValidator(blueprint: Blueprint, suffix: string): string {
  const validator = blueprint.validators.find(
    (v) => v.title === suffix || v.title.endsWith(`.${suffix}`),
  );
  if (!validator) {
    const known = blueprint.validators.map((v) => v.title).join(", ");
    throw new Error(`Validator "${suffix}" not found in blueprint. Available: ${known}`);
  }
  return validator.compiledCode;
}

export { bundledBlueprint };

export function hasBundledBlueprint(): boolean {
  return bundledBlueprint !== null;
}

/** The two unparameterised Sworn validators. */
export type SwornValidators = { option: string; listing: string };

export function getBundledValidators(): SwornValidators {
  if (bundledBlueprint === null) {
    throw new Error(
      "No blueprint was bundled into this build. Build the on-chain component " +
        "(its `just build` writes ../blueprint/plutus.json), then run the " +
        "off-chain `just build`.",
    );
  }
  return {
    option: findValidator(bundledBlueprint, "sworn_option.mint"),
    listing: findValidator(bundledBlueprint, "sworn_listing.spend"),
  };
}

// ------------------------------------------------------------------ assets ---

/** An asset unit as Mesh writes it: "lovelace", or policy id + hex name. */
export type Unit = string;

export const ADA: Unit = "lovelace";

export function isAda(unit: Unit): boolean {
  return unit === ADA || unit === "";
}

/** Split a unit into (policy id, asset name); ADA is ("", ""). */
export function splitUnit(unit: Unit): [string, string] {
  return isAda(unit) ? ["", ""] : [unit.slice(0, 56), unit.slice(56)];
}

export function joinUnit(policyId: string, assetName: string): Unit {
  return policyId === "" ? ADA : policyId + assetName;
}

/** `Asset = (PolicyId, AssetName)`: a pair is a 2-element Plutus list. */
export function assetData(unit: Unit): Data {
  return splitUnit(unit);
}

// ------------------------------------------------------------------ series ---

export type OptionKind = "call" | "put";

/** `SeriesParams`. Amounts are base units; `expiry` is POSIX ms. */
export type Series = {
  kind: OptionKind;
  underlying: Unit;
  quote: Unit;
  strikeNum: bigint;
  strikeDen: bigint;
  unitSize: bigint;
  expiry: bigint;
};

export function seriesData(s: Series): Data {
  return mConStr0([
    s.kind === "call" ? mConStr0([]) : mConStr1([]),
    assetData(s.underlying),
    assetData(s.quote),
    s.strikeNum,
    s.strikeDen,
    s.unitSize,
    s.expiry,
  ]);
}

/** The option token name: blake2b_224 of the series' CBOR (as on-chain). */
export function seriesId(s: Series): string {
  return blake2b.hash(serializeData(seriesData(s)) as never, 28) as unknown as string;
}

/** Quote base units owed per option token (exact when `validTerms`). */
export function strikePay(s: Series): bigint {
  return (s.unitSize * s.strikeNum) / s.strikeDen;
}

/** Why a series' own terms are invalid, or null (on-chain `valid_terms`). */
export function termsError(s: Series): string | null {
  if (s.strikeNum <= 0n) return "strike numerator must be > 0";
  if (s.strikeDen <= 0n) return "strike denominator must be > 0";
  if (s.unitSize <= 0n) return "unit size must be > 0";
  if ((s.unitSize * s.strikeNum) % s.strikeDen !== 0n)
    return "unit size × strike must divide exactly (strike pay per token is whole)";
  if (s.underlying === s.quote || (isAda(s.underlying) && isAda(s.quote)))
    return "underlying and quote must differ";
  return null;
}

/** What a Position locks per token: call → underlying, put → quote. */
export function collateral(s: Series): { unit: Unit; perToken: bigint } {
  return s.kind === "call"
    ? { unit: s.underlying, perToken: s.unitSize }
    : { unit: s.quote, perToken: strikePay(s) };
}

/**
 * The value a Position holding `outstanding` tokens' collateral must carry
 * (on-chain `holds_exactly`): exactly that much of the collateral asset and
 * nothing else. ADA collateral is the lovelace itself; otherwise `lovelace`
 * is the min-ADA kept alongside (left to the builder when undefined). A
 * non-ADA Position(0) holds the lovelace alone.
 */
export function positionValue(
  s: Series,
  outstanding: bigint,
  lovelace?: bigint,
): Record<string, bigint> {
  const c = collateral(s);
  const n = outstanding * c.perToken;
  if (isAda(c.unit)) return { lovelace: n };
  const v: Record<string, bigint> = n > 0n ? { [c.unit]: n } : {};
  if (lovelace !== undefined) v.lovelace = lovelace;
  return v;
}

/** What an exerciser delivers per token: call → quote, put → underlying. */
export function delivery(s: Series): { unit: Unit; perToken: bigint } {
  return s.kind === "call"
    ? { unit: s.quote, perToken: strikePay(s) }
    : { unit: s.underlying, perToken: s.unitSize };
}

/** The fee on a fill of `price` (rounds down, as on-chain). */
export function fillFee(price: bigint, feeBps: bigint): bigint {
  return (price * feeBps) / 10_000n;
}

// --------------------------------------------------------------- addresses ---

/** `Address` as Plutus data, from a bech32 address. */
export function addressData(bech32: string): Data {
  const a = deserializeAddress(bech32);
  const payment = a.pubKeyHash
    ? mConStr0([a.pubKeyHash])
    : a.scriptHash
      ? mConStr1([a.scriptHash])
      : null;
  if (payment === null) throw new Error(`${bech32} has no payment credential`);
  const stake = a.stakeCredentialHash
    ? mConStr0([mConStr0([mConStr0([a.stakeCredentialHash])])])
    : a.stakeScriptCredentialHash
      ? mConStr0([mConStr0([mConStr1([a.stakeScriptCredentialHash])])])
      : mConStr1([]);
  return mConStr0([payment, stake]);
}

/**
 * The stake key hash of a base address (a wallet's change address). Read it
 * from the base address: Mesh's `deserializeAddress(stake_test1…)` puts a
 * reward address's key hash in `pubKeyHash`, not `stakeCredentialHash`, and a
 * Position built from that would sit at an address with no (or the wrong)
 * stake part (S0 spike S3 lost 5 tADA that way).
 */
export function stakeKeyHashOf(baseAddress: string): string {
  const { stakeCredentialHash } = deserializeAddress(baseAddress);
  if (!/^[0-9a-f]{56}$/.test(stakeCredentialHash ?? "")) {
    throw new Error(
      `${baseAddress} carries no stake key; Sworn keeps the collateral's stake ` +
        "with its writer, so use a wallet with a base address",
    );
  }
  return stakeCredentialHash;
}

/** The payment key hash of an address. */
export function paymentKeyHashOf(address: string): string {
  const { pubKeyHash } = deserializeAddress(address);
  if (!/^[0-9a-f]{56}$/.test(pubKeyHash ?? "")) {
    throw new Error(`${address} has no payment key`);
  }
  return pubKeyHash;
}

/** A script address, with an optional stake key hash. */
export function scriptAddressOf(
  scriptHash: string,
  networkId: number,
  stakeKeyHash?: string,
): string {
  return serializeAddressObj(scriptAddress(scriptHash, stakeKeyHash ?? ""), networkId);
}

const BECH32_CHARSET = "qpzry9x8gf2tvdw0s3jn54khce6mua7l";

function bech32Polymod(values: number[]): number {
  const gen = [0x3b6a57b2, 0x26508e6d, 0x1ea119fa, 0x3d4233dd, 0x2a1462b3];
  let chk = 1;
  for (const v of values) {
    const top = chk >>> 25;
    chk = ((chk & 0x1ffffff) << 5) ^ v;
    for (let i = 0; i < 5; i++) if ((top >>> i) & 1) chk ^= gen[i];
  }
  return chk;
}

/** Bech32 (BIP-173) encoding of raw bytes, as CIP-5 names credentials. */
export function bech32Encode(hrp: string, hex: string): string {
  const bytes = hex.match(/../g)?.map((b) => parseInt(b, 16)) ?? [];
  const words: number[] = [];
  let acc = 0;
  let bits = 0;
  for (const b of bytes) {
    acc = (acc << 8) | b;
    bits += 8;
    while (bits >= 5) {
      bits -= 5;
      words.push((acc >>> bits) & 31);
    }
  }
  if (bits > 0) words.push((acc << (5 - bits)) & 31);
  const expanded = [...hrp].map((c) => c.charCodeAt(0) >> 5);
  expanded.push(0, ...[...hrp].map((c) => c.charCodeAt(0) & 31));
  const mod = bech32Polymod([...expanded, ...words, 0, 0, 0, 0, 0, 0]) ^ 1;
  const checksum = Array.from({ length: 6 }, (_, i) => (mod >>> (5 * (5 - i))) & 31);
  return `${hrp}1${[...words, ...checksum].map((w) => BECH32_CHARSET[w]).join("")}`;
}

/**
 * A script's payment credential in CIP-5 form (`script1…`). Positions sit at
 * (script, each writer's stake key), so there is no single script address:
 * Blockfrost-compatible indexers list every UTxO under one payment credential
 * at `addresses/script1…/utxos`.
 */
export function scriptCredential(scriptHash: string): string {
  return bech32Encode("script", scriptHash);
}

// ------------------------------------------------------------------ scripts ---

/** The Settings instance both validators read: its NFT. */
export type SettingsNft = { policyId: string; tokenName: string };

export type SwornScripts = {
  /** sworn_option, parameterised; its hash is the option token policy id. */
  optionCode: string;
  optionHash: string;
  /** sworn_listing, parameterised. */
  listingCode: string;
  listingHash: string;
};

/** Apply the Settings NFT parameters to both validators. Pure. */
export function swornScripts(settings: SettingsNft, validators = getBundledValidators()): SwornScripts {
  const params = [settings.policyId, settings.tokenName];
  const optionCode = applyParamsToScript(validators.option, params);
  const listingCode = applyParamsToScript(validators.listing, params);
  return {
    optionCode,
    optionHash: resolveScriptHash(optionCode, LANGUAGE_VERSION),
    listingCode,
    listingHash: resolveScriptHash(listingCode, LANGUAGE_VERSION),
  };
}

// ------------------------------------------------------------------- datums ---

/** `PositionDatum`. `writerPayout` is bech32. */
export type Position = {
  series: Series;
  writer: string;
  writerPayout: string;
  outstanding: bigint;
};

export function positionData(p: Position): Data {
  return mConStr0([
    seriesData(p.series),
    p.writer,
    addressData(p.writerPayout),
    p.outstanding,
  ]);
}

/** `ListingDatum`. `sellerPayout` is bech32; `option` and `priceAsset` units. */
export type Listing = {
  seller: string;
  sellerPayout: string;
  option: Unit;
  priceAsset: Unit;
  pricePerUnit: bigint;
};

export function listingData(l: Listing): Data {
  return mConStr0([
    l.seller,
    addressData(l.sellerPayout),
    assetData(l.option),
    assetData(l.priceAsset),
    l.pricePerUnit,
  ]);
}

/** The double-satisfaction tag: an `OutputReference` as inline datum. */
export function outputReferenceData(txHash: string, outputIndex: number): Data {
  return mConStr0([txHash, outputIndex]);
}

// ---------------------------------------------------------------- redeemers ---

export const Redeemer = {
  write: (): Data => mConStr0([]),
  burnOnExercise: (): Data => mConStr1([]),
  burnOnClose: (): Data => mConStr2([]),
  exercise: (units: bigint): Data => mConStr0([units]),
  reclaim: (): Data => mConStr1([]),
  close: (units: bigint): Data => mConStr2([units]),
  fill: (units: bigint): Data => mConStr0([units]),
  cancel: (): Data => mConStr1([]),
};

// ----------------------------------------------------------------- decoding ---

/** Plutus data as `deserializeDatum` gives it (Blockfrost-style JSON). */
export type PlutusJson = {
  constructor?: number | bigint;
  fields?: PlutusJson[];
  int?: number | bigint;
  bytes?: string;
  list?: PlutusJson[];
};

function ctor(v: PlutusJson | undefined, what: string, arity: number): PlutusJson[] {
  const c = v?.constructor;
  if (typeof c !== "number" && typeof c !== "bigint") throw new Error(`${what}: not a constructor`);
  const fields = v?.fields ?? [];
  if (fields.length !== arity) throw new Error(`${what}: expected ${arity} fields`);
  return fields;
}

function index(v: PlutusJson | undefined): number {
  const c = v?.constructor;
  if (typeof c !== "number" && typeof c !== "bigint") throw new Error("not a constructor");
  return Number(c);
}

function int(v: PlutusJson | undefined, what: string): bigint {
  if (v?.int === undefined) throw new Error(`${what}: not an integer`);
  return BigInt(v.int);
}

function bytes(v: PlutusJson | undefined, what: string): string {
  if (typeof v?.bytes !== "string") throw new Error(`${what}: not bytes`);
  return v.bytes;
}

export function decodeAsset(v: PlutusJson | undefined): Unit {
  const [p, n] = v?.list ?? [];
  if (v?.list?.length !== 2) throw new Error("asset: expected a pair");
  return joinUnit(bytes(p, "policy id"), bytes(n, "asset name"));
}

export function decodeAddress(v: PlutusJson | undefined, networkId: number): string {
  ctor(v, "address", 2);
  return serializeAddressObj(v as never, networkId);
}

export function decodeSeries(v: PlutusJson | undefined): Series {
  const [kind, underlying, quote, num, den, unit, expiry] = ctor(v, "series", 7);
  return {
    kind: index(kind) === 0 ? "call" : "put",
    underlying: decodeAsset(underlying),
    quote: decodeAsset(quote),
    strikeNum: int(num, "strike_num"),
    strikeDen: int(den, "strike_den"),
    unitSize: int(unit, "unit_size"),
    expiry: int(expiry, "expiry"),
  };
}

export function decodePosition(datumCbor: string, networkId: number): Position {
  const [series, writer, payout, outstanding] = ctor(
    deserializeDatum<PlutusJson>(datumCbor),
    "position",
    4,
  );
  return {
    series: decodeSeries(series),
    writer: bytes(writer, "writer"),
    writerPayout: decodeAddress(payout, networkId),
    outstanding: int(outstanding, "outstanding"),
  };
}

export function decodeListing(datumCbor: string, networkId: number): Listing {
  const [seller, payout, option, priceAsset, price] = ctor(
    deserializeDatum<PlutusJson>(datumCbor),
    "listing",
    5,
  );
  return {
    seller: bytes(seller, "seller"),
    sellerPayout: decodeAddress(payout, networkId),
    option: decodeAsset(option),
    priceAsset: decodeAsset(priceAsset),
    pricePerUnit: int(price, "price_per_unit"),
  };
}
