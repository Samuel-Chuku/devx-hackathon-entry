import {
  type BuiltTx,
  guard,
  minCoin,
  mint,
  type NativeScript,
  networkConfig,
  type NetworkInput,
  output,
  type PartEntry,
  referenceInput,
  serializeNativeScript,
  spend,
  TxBuilder,
  type TxWallet,
  type UTxO,
  validity,
} from "@meshsdk/core";

import {
  chainTime,
  decodeSettings,
  findSettingsUtxo,
  type SettingsRef,
  type SettingsState,
  type SwornProvider,
} from "./settings.js";
import {
  ADA,
  collateral,
  decodeListing,
  decodePosition,
  delivery,
  fillFee,
  isAda,
  LANGUAGE_VERSION,
  type Listing,
  listingData,
  outputReferenceData,
  paymentKeyHashOf,
  type Position,
  positionData,
  positionValue,
  Redeemer,
  scriptAddressOf,
  scriptCredential,
  type Series,
  seriesId,
  stakeKeyHashOf,
  type SwornScripts,
  swornScripts,
  termsError,
  type Unit,
} from "./sworn.js";

// Sworn transaction builders (design §2, spec/sworn.md "Transactions"). Each
// returns a built, UNSIGNED transaction: `await built.sign()` then
// `await built.submit()` with a MeshWallet, or hand `built` to a CIP-30 flow.
// Every script failure surfaces at build time (Mesh evaluates locally), so a
// rule the validators would reject throws here before anything is signed.
//
// No Node-only dependencies: safe in a browser bundle.

/** How far back a validity range starts, so it never runs ahead of the node's tip. */
const VALID_FROM_SLACK_MS = 60_000;
/**
 * How long a transaction stays valid, unless the series expires sooner. The
 * upper bound must stay inside the ledger's time horizon (its safe zone): 36 h
 * on preprod, but ~300 slots (5 min) on a Yaci devnet, beyond which it refuses
 * the transaction (PastHorizon).
 */
const TX_TTL_MS = 3 * 60_000;

/** A Position or listing UTxO with its decoded datum. */
export type PositionUtxo = { utxo: UTxO; position: Position };
export type ListingUtxo = { utxo: UTxO; listing: Listing; units: bigint };

export type SwornContractInput = {
  provider: SwornProvider;
  network: NetworkInput;
  wallet: TxWallet;
  /** The Settings instance the validators are parameterised by. */
  settings: SettingsRef;
  /**
   * Published reference scripts (design §15 step 3). With them, transactions
   * point at the scripts instead of carrying them (~7 KB less, lower fees).
   */
  refScripts?: RefScripts;
};

/** Where the validators are published as reference scripts. */
export type RefScripts = {
  option?: { txHash: string; outputIndex: number };
  listing?: { txHash: string; outputIndex: number };
};

function quantity(utxo: UTxO, unit: Unit): bigint {
  const u = isAda(unit) ? "lovelace" : unit;
  return utxo.output.amount
    .filter((a) => a.unit === u)
    .reduce((n, a) => n + BigInt(a.quantity), 0n);
}

export class SwornContract {
  readonly scripts: SwornScripts;
  readonly settings: SettingsRef;
  readonly networkId: 0 | 1;
  /** The option token policy id (= sworn_option's hash). */
  readonly policyId: string;
  readonly provider: SwornProvider;
  private readonly wallet: TxWallet;
  private readonly builder: TxBuilder;
  private readonly refs: RefScripts;

  constructor(input: SwornContractInput) {
    this.refs = input.refScripts ?? {};
    this.provider = input.provider;
    this.wallet = input.wallet;
    this.settings = input.settings;
    this.networkId = networkConfig(input.network).networkId === 1 ? 1 : 0;
    this.builder = new TxBuilder({ network: input.network, provider: input.provider });
    this.scripts = swornScripts(input.settings);
    this.policyId = this.scripts.optionHash;
  }

  // ------------------------------------------------------------ addresses ---

  /** A writer's Position address: (sworn_option, the writer's stake key). */
  positionAddress(stakeKeyHash: string): string {
    return scriptAddressOf(this.scripts.optionHash, this.networkId, stakeKeyHash);
  }

  /**
   * The listing address: sworn_listing with no stake part, so the whole market
   * is one address any indexer can list. A listing holds only its min-ADA.
   */
  listingAddress(): string {
    return scriptAddressOf(this.scripts.listingHash, this.networkId);
  }

  /** The option token unit of a series. */
  optionUnit(series: Series): Unit {
    return this.policyId + seriesId(series);
  }

  private get optionScript() {
    if (this.refs.option) {
      return { reference: this.refs.option, scriptHash: this.scripts.optionHash, version: LANGUAGE_VERSION };
    }
    return { code: this.scripts.optionCode, version: LANGUAGE_VERSION };
  }

  private get listingScript() {
    if (this.refs.listing) {
      return { reference: this.refs.listing, scriptHash: this.scripts.listingHash, version: LANGUAGE_VERSION };
    }
    return { code: this.scripts.listingCode, version: LANGUAGE_VERSION };
  }

  // -------------------------------------------------------------- queries ---

  async readSettings(): Promise<{ utxo: UTxO; state: SettingsState }> {
    const utxo = await findSettingsUtxo(this.provider, this.settings);
    if (utxo === undefined) {
      throw new Error(`Settings UTxO not found at ${this.settings.address}`);
    }
    return { utxo, state: decodeSettings(utxo.output.plutusData!, this.networkId).state };
  }

  /**
   * Positions, decoded; malformed datums are skipped. With `stakeKeyHash`, one
   * writer's (by their full Position address: works on any indexer). Without
   * it, every writer's, by the script's payment credential (`script1…`):
   * Blockfrost and Demeter serve that, Yaci Store returns nothing for it.
   */
  async positions(opts: { stakeKeyHash?: string } = {}): Promise<PositionUtxo[]> {
    const where = opts.stakeKeyHash
      ? this.positionAddress(opts.stakeKeyHash)
      : scriptCredential(this.scripts.optionHash);
    const utxos = await this.provider.fetchAddressUTxOs(where);
    return utxos.flatMap((utxo) => {
      try {
        return [{ utxo, position: decodePosition(utxo.output.plutusData!, this.networkId) }];
      } catch {
        return [];
      }
    });
  }

  /** The wallet's own Positions (any indexer). */
  async myPositions(): Promise<PositionUtxo[]> {
    return this.positions({ stakeKeyHash: (await this.me()).stakeHash });
  }

  /** Every listing (one address for the whole market). Malformed datums are skipped. */
  async listings(): Promise<ListingUtxo[]> {
    const utxos = await this.provider.fetchAddressUTxOs(this.listingAddress());
    return utxos.flatMap((utxo) => {
      try {
        const listing = decodeListing(utxo.output.plutusData!, this.networkId);
        return [{ utxo, listing, units: quantity(utxo, listing.option) }];
      } catch {
        return [];
      }
    });
  }

  /**
   * The Position of a series with the most outstanding, at least `units`;
   * among one writer's when `stakeKeyHash` is given (see `positions`).
   */
  async positionFor(
    series: Series,
    units: bigint,
    opts: { stakeKeyHash?: string } = {},
  ): Promise<PositionUtxo | undefined> {
    const id = seriesId(series);
    return (await this.positions(opts))
      .filter((p) => seriesId(p.position.series) === id && p.position.outstanding >= units)
      .sort((a, b) => (b.position.outstanding > a.position.outstanding ? 1 : -1))[0];
  }

  /** Option tokens of this policy held by the wallet, by series id (hex name). */
  async optionsHeld(): Promise<Map<string, bigint>> {
    const held = new Map<string, bigint>();
    for (const utxo of (await this.builder.readPayer(this.wallet)).utxos) {
      for (const [unit, n] of Object.entries(utxo.value)) {
        if (unit.startsWith(this.policyId) && unit.length > 56) {
          const id = unit.slice(56);
          held.set(id, (held.get(id) ?? 0n) + n);
        }
      }
    }
    return held;
  }

  private async me(): Promise<{ address: string; keyHash: string; stakeHash: string }> {
    const { changeAddress: address } = await this.builder.readPayer(this.wallet);
    return { address, keyHash: paymentKeyHashOf(address), stakeHash: stakeKeyHashOf(address) };
  }

  private coinsPerUtxoSize?: number;

  /** An output's min-UTxO on the current protocol parameters (read once). */
  private async minLovelace(part: PartEntry): Promise<bigint> {
    this.coinsPerUtxoSize ??= Number(
      (await this.provider.fetchProtocolParameters(Number.NaN)).coinsPerUtxoSize,
    );
    return minCoin(part as never, { coinsPerUtxoSize: this.coinsPerUtxoSize });
  }

  // ---------------------------------------------------------------- Write ---

  /**
   * The parts that mint `units` tokens of `series` and lock their collateral in
   * a new Position at (sworn_option, the wallet's stake key). The tokens go to
   * the wallet's change unless another part takes them (Earn lists them).
   */
  private async writeParts(
    series: Series,
    units: bigint,
    payout?: string,
  ): Promise<{ parts: PartEntry[]; unit: Unit; position: Position }> {
    const err = termsError(series);
    if (err) throw new Error(`invalid series: ${err}`);
    if (units <= 0n) throw new Error("units must be > 0");

    const { utxo: settingsUtxo, state } = await this.readSettings();
    if (state.current.paused) throw new Error("Sworn is paused: Write is disabled");
    if (!state.current.quoteAssets.includes(series.quote)) {
      throw new Error(`quote asset ${series.quote} is not in Settings.quote_assets`);
    }
    const now = await chainTime(this.provider);
    if (BigInt(now) >= series.expiry) throw new Error("the series has already expired");

    const me = await this.me();
    const position: Position = {
      series,
      writer: me.keyHash,
      writerPayout: payout ?? me.address,
      outstanding: units,
    };
    const c = collateral(series);
    const positionOut = output({
      address: this.positionAddress(me.stakeHash),
      value: positionValue(series, units),
      datum: { type: "inline", data: positionData(position) },
      label: "position",
    });
    // An ADA-collateral Position holds exactly outstanding × unit_size
    // lovelace, so every partly exercised state must still meet min-UTxO.
    if (isAda(c.unit)) {
      const min = await this.minLovelace(positionOut);
      if (c.perToken < min) {
        throw new Error(
          `unit size ${c.perToken} lovelace is below the Position's min-UTxO (${min}); ` +
            "an ADA-collateral series needs a larger unit size",
        );
      }
    }
    const unit = this.optionUnit(series);
    const until = Math.min(now + TX_TTL_MS, Number(series.expiry) - 1);
    return {
      unit,
      position,
      parts: [
        mint.plutus({
          script: this.optionScript,
          policyId: this.policyId,
          redeemer: { data: Redeemer.write() },
          assets: { [seriesId(series)]: units },
        }),
        positionOut,
        referenceInput({ utxo: settingsUtxo, label: "settings" }),
        validity({ from: now - VALID_FROM_SLACK_MS, until }),
      ],
    };
  }

  /** Write: mint `units` option tokens to the wallet against new collateral. */
  async write(series: Series, units: bigint, opts: { payout?: string } = {}): Promise<BuiltTx> {
    const { parts } = await this.writeParts(series, units, opts.payout);
    return this.builder.build(parts, { payer: this.wallet });
  }

  // ---------------------------------------------------------------- List ---

  private async listParts(
    option: Unit,
    units: bigint,
    priceAsset: Unit,
    pricePerUnit: bigint,
    payout?: string,
  ): Promise<PartEntry[]> {
    if (units <= 0n) throw new Error("units must be > 0");
    if (pricePerUnit <= 0n) throw new Error("price per unit must be > 0");
    if (!option.startsWith(this.policyId)) throw new Error("not a Sworn option token");
    const me = await this.me();
    const listing: Listing = {
      seller: me.keyHash,
      sellerPayout: payout ?? me.address,
      option,
      priceAsset: isAda(priceAsset) ? ADA : priceAsset,
      pricePerUnit,
    };
    return [
      output({
        address: this.listingAddress(),
        value: { [option]: units },
        datum: { type: "inline", data: listingData(listing) },
        label: "listing",
      }),
    ];
  }

  /** List: offer `units` option tokens at `pricePerUnit` of `priceAsset` each. */
  async list(
    option: Unit,
    units: bigint,
    priceAsset: Unit,
    pricePerUnit: bigint,
    opts: { payout?: string } = {},
  ): Promise<BuiltTx> {
    const parts = await this.listParts(option, units, priceAsset, pricePerUnit, opts.payout);
    return this.builder.build(parts, { payer: this.wallet });
  }

  /** Earn: Write and List the new tokens in one transaction. */
  async writeAndList(
    series: Series,
    units: bigint,
    priceAsset: Unit,
    pricePerUnit: bigint,
    opts: { payout?: string } = {},
  ): Promise<BuiltTx> {
    const w = await this.writeParts(series, units, opts.payout);
    const l = await this.listParts(w.unit, units, priceAsset, pricePerUnit, opts.payout);
    return this.builder.build([...w.parts, ...l], { payer: this.wallet });
  }

  // ---------------------------------------------------------------- Fill ---

  /**
   * Fill: buy `units` from one listing. The seller gets price − fee and the
   * fee address gets fee (10% at launch), both tagged with the listing's
   * output reference; the buyer pays both, plus each output's min-UTxO.
   */
  async fill(target: ListingUtxo, units: bigint): Promise<BuiltTx> {
    const { utxo, listing } = target;
    const held = quantity(utxo, listing.option);
    if (units <= 0n || units > held) throw new Error(`units must be 1..${held}`);

    const { utxo: settingsUtxo, state } = await this.readSettings();
    const params = state.current;
    if (params.paused) throw new Error("Sworn is paused: Fill is disabled");

    const price = units * listing.pricePerUnit;
    const fee = fillFee(price, params.feeBps);
    const remaining = held - units;
    const inLovelace = quantity(utxo, ADA);
    // A listing that closes hands its min-ADA back to the seller.
    const closingAda = remaining === 0n ? inLovelace : 0n;
    const tag = outputReferenceData(utxo.input.txHash, utxo.input.outputIndex);
    const payout = (address: string, n: bigint, extraAda: bigint, label: string) =>
      this.paddedOutput(address, listing.priceAsset, n, extraAda, tag, label);

    const parts: PartEntry[] = [
      spend.plutus({
        utxo,
        script: this.listingScript,
        redeemer: { data: Redeemer.fill(units) },
        label: "listing",
      }),
      referenceInput({ utxo: settingsUtxo, label: "settings" }),
      await payout(listing.sellerPayout, price - fee, closingAda, "seller"),
    ];
    if (fee > 0n) parts.push(await payout(params.feeAddress, fee, 0n, "fee"));
    if (remaining > 0n) {
      parts.push(
        output({
          address: utxo.output.address,
          value: { lovelace: inLovelace, [listing.option]: remaining },
          datum: { type: "inline", data: listingData(listing) },
          label: "listing",
        }),
      );
    }
    return this.builder.build(parts, { payer: this.wallet });
  }

  /**
   * A tagged payment of `n` of `unit` plus `extraAda`, topped up to the
   * output's min-UTxO (the validators require "at least", so padding is safe).
   */
  private async paddedOutput(
    address: string,
    unit: Unit,
    n: bigint,
    extraAda: bigint,
    tag: ReturnType<typeof outputReferenceData>,
    label: string,
  ): Promise<PartEntry> {
    const make = (v: Record<string, bigint>) =>
      output({ address, value: v, datum: { type: "inline", data: tag }, label });
    if (isAda(unit)) {
      const need = n + extraAda;
      const min = await this.minLovelace(make({ lovelace: need }));
      return make({ lovelace: need > min ? need : min });
    }
    // No lovelace given: the builder adds the output's min-UTxO itself.
    if (extraAda === 0n) return make({ [unit]: n });
    const min = await this.minLovelace(make({ [unit]: n, lovelace: extraAda }));
    return make({ [unit]: n, lovelace: extraAda > min ? extraAda : min });
  }

  // -------------------------------------------------------- Exercise / Close ---

  /** The continuing Position after `units` tokens are released, if any. */
  private continuing(target: PositionUtxo, units: bigint): PartEntry[] {
    const { utxo, position } = target;
    const remaining = position.outstanding - units;
    const c = collateral(position.series);
    if (remaining === 0n && isAda(c.unit)) return [];
    return [
      output({
        address: utxo.output.address,
        // A non-ADA Position keeps its input's lovelace (on-chain: ≥ input's).
        value: positionValue(position.series, remaining, quantity(utxo, ADA)),
        datum: { type: "inline", data: positionData({ ...position, outstanding: remaining }) },
        label: "position",
      }),
    ];
  }

  private burnParts(target: PositionUtxo, units: bigint, exercise: boolean): PartEntry[] {
    return [
      spend.plutus({
        utxo: target.utxo,
        script: this.optionScript,
        redeemer: { data: exercise ? Redeemer.exercise(units) : Redeemer.close(units) },
        label: "position",
      }),
      mint.plutus({
        script: this.optionScript,
        policyId: this.policyId,
        redeemer: { data: exercise ? Redeemer.burnOnExercise() : Redeemer.burnOnClose() },
        assets: { [seriesId(target.position.series)]: -units },
      }),
      ...this.continuing(target, units),
    ];
  }

  /**
   * Exercise `units` tokens against one Position before expiry: burn them,
   * deliver the strike (call) or the underlying (put) to the writer, tagged,
   * and take the released collateral.
   */
  async exercise(target: PositionUtxo, units: bigint): Promise<BuiltTx> {
    const { utxo, position } = target;
    if (units <= 0n || units > position.outstanding) {
      throw new Error(`units must be 1..${position.outstanding}`);
    }
    const now = await chainTime(this.provider);
    const expiry = Number(position.series.expiry);
    if (now >= expiry) throw new Error("the series has expired: exercise is closed");

    const d = delivery(position.series);
    const tag = outputReferenceData(utxo.input.txHash, utxo.input.outputIndex);
    return this.builder.build(
      [
        ...this.burnParts(target, units, true),
        await this.paddedOutput(position.writerPayout, d.unit, units * d.perToken, 0n, tag, "writer"),
        validity({ from: now - VALID_FROM_SLACK_MS, until: Math.min(now + TX_TTL_MS, expiry - 1) }),
      ],
      { payer: this.wallet },
    );
  }

  /** Close: the writer burns `units` tokens they hold and takes the collateral. */
  async close(target: PositionUtxo, units: bigint): Promise<BuiltTx> {
    if (units <= 0n || units > target.position.outstanding) {
      throw new Error(`units must be 1..${target.position.outstanding}`);
    }
    return this.builder.build(
      [
        ...this.burnParts(target, units, false),
        guard.pubKey({ keyHash: target.position.writer }),
      ],
      { payer: this.wallet },
    );
  }

  // -------------------------------------------------------------- Reclaim ---

  /**
   * Reclaim one or more Positions of the wallet's writer key, after expiry (or
   * at once when nothing is outstanding). Each pays its whole value to its
   * writer_payout, tagged with its own output reference.
   */
  async reclaim(targets: PositionUtxo[]): Promise<BuiltTx> {
    if (targets.length === 0) throw new Error("nothing to reclaim");
    const writers = new Set(targets.map((t) => t.position.writer));
    const now = await chainTime(this.provider);
    const live = targets.filter((t) => t.position.outstanding > 0n);
    const latestExpiry = Math.max(0, ...live.map((t) => Number(t.position.series.expiry)));
    if (latestExpiry > now) {
      throw new Error(
        `a Position with tokens outstanding expires at ${new Date(latestExpiry).toISOString()}`,
      );
    }
    const parts: PartEntry[] = [];
    for (const { utxo, position } of targets) {
      parts.push(
        spend.plutus({
          utxo,
          script: this.optionScript,
          redeemer: { data: Redeemer.reclaim() },
          label: "position",
        }),
      );
      const c = collateral(position.series);
      if (position.outstanding * c.perToken > 0n) {
        parts.push(
          output({
            address: position.writerPayout,
            value: utxo.output.amount,
            datum: {
              type: "inline",
              data: outputReferenceData(utxo.input.txHash, utxo.input.outputIndex),
            },
            label: "writer",
          }),
        );
      }
    }
    for (const w of writers) parts.push(guard.pubKey({ keyHash: w }));
    const from = live.length > 0 ? latestExpiry : now - VALID_FROM_SLACK_MS;
    parts.push(validity({ from, until: Math.max(now, from) + TX_TTL_MS }));
    return this.builder.build(parts, { payer: this.wallet });
  }

  // --------------------------------------------------------------- Cancel ---

  /** Cancel: the seller takes the listing's tokens back. Never paused. */
  async cancel(target: ListingUtxo): Promise<BuiltTx> {
    return this.builder.build(
      [
        spend.plutus({
          utxo: target.utxo,
          script: this.listingScript,
          redeemer: { data: Redeemer.cancel() },
          label: "listing",
        }),
        guard.pubKey({ keyHash: target.listing.seller }),
      ],
      { payer: this.wallet },
    );
  }
}

/**
 * A native script nobody can satisfy (`any` of nothing): its address is
 * spendable by no one, so reference scripts parked there stay forever and no
 * wallet's coin selection can ever spend them.
 */
export const LOCKED_FOREVER: NativeScript = { type: "any", scripts: [] };

export function lockedForeverAddress(networkId: number): string {
  return serializeNativeScript(LOCKED_FOREVER, undefined, networkId).address;
}

/**
 * Publish sworn_option and sworn_listing as reference scripts, each in its own
 * output at the locked-forever address. Outputs 0 and 1 of the transaction are
 * the option and listing scripts. Returns the built, UNSIGNED transaction.
 */
export async function publishScripts(input: {
  provider: SwornProvider;
  network: NetworkInput;
  wallet: TxWallet;
  settings: SettingsRef;
}): Promise<BuiltTx> {
  const scripts = swornScripts(input.settings);
  const address = lockedForeverAddress(networkConfig(input.network).networkId === 1 ? 1 : 0);
  const builder = new TxBuilder({ network: input.network, provider: input.provider });
  return builder.build(
    [
      output({
        address,
        value: {},
        scriptRef: { code: scripts.optionCode, version: LANGUAGE_VERSION },
        label: "option",
      }),
      output({
        address,
        value: {},
        scriptRef: { code: scripts.listingCode, version: LANGUAGE_VERSION },
        label: "listing",
      }),
    ],
    { payer: input.wallet },
  );
}
