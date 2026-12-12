import {
  type BuiltTx,
  type Data,
  deserializeDatum,
  type IFetcher,
  type ISubmitter,
  mConStr0,
  mConStr1,
  networkConfig,
  type NetworkInput,
  resolveScriptHash,
  toMeshUtxo,
  TxBuilder,
  type TxWallet,
  type UTxO,
} from "@meshsdk/core";
import {
  applyParts,
  launchParts,
  proposalTiming,
  proposeParts,
  SETTINGS_TOKEN_NAME,
  type SettingsDatum,
  type SettingsParams,
  settingsScriptAddress,
  settingsTypedScript,
} from "@contracts-library/meshjs";

import {
  addressData,
  assetData,
  decodeAddress,
  decodeAsset,
  paymentKeyHashOf,
  type PlutusJson,
  type SettingsNft,
  type Unit,
} from "./sworn.js";

// Version note: @contracts-library/meshjs (package.json) ships the Settings
// validator that the on-chain code reads through contracts-library-aiken
// (../on-chain/aiken.toml). Bump the two together.
//
// Sworn's Settings instance (design §2.5), driven through
// @contracts-library/meshjs (beta). It holds one value,
// `ProtocolSettings { params: SwornParams }`, read by Write and Fill as a
// reference input. Changing it takes two transactions: `propose` writes the
// new value as pending, and `apply` makes it current once `applyDelay` ms have
// passed since the proposal's validity window closed.
//
// No Node-only dependencies: safe in a browser bundle.

/** Where the Sworn contracts read the chain and submit. Share it with the wallet. */
export type SwornProvider = IFetcher & ISubmitter;

/**
 * How long a propose transaction stays valid. It must outlast block production
 * (about 20 s on public networks) plus submission; apply waits for it to end.
 */
export const PROPOSE_TTL_MS = 180_000;

/**
 * The Settings output holds the whole SwornParams datum; the library's
 * 1.5 ADA default is below its min-UTxO (S0 spike S2).
 */
export const SETTINGS_MIN_LOVELACE = 3_000_000n;

/** The chain's "now": the latest block's time (POSIX ms). */
export async function chainTime(fetcher: IFetcher): Promise<number> {
  const block = await fetcher.get("blocks/latest");
  return Number(block.time) * 1000;
}

/** `SwornParams`, with the fee address in bech32 and assets as units. */
export type SwornParams = {
  paused: boolean;
  feeBps: bigint;
  feeAddress: string;
  quoteAssets: Unit[];
};

/** `ProtocolSettings { params: SwornParams }`: the `Constr(0, [_])` shape. */
export function protocolSettingsData(p: SwornParams): Data {
  return mConStr0([
    mConStr0([
      p.paused ? mConStr1([]) : mConStr0([]),
      p.feeBps,
      addressData(p.feeAddress),
      p.quoteAssets.map(assetData),
    ]),
  ]);
}

function decodeParams(value: PlutusJson | undefined, networkId: number): SwornParams {
  const params = value?.fields?.[0];
  const [paused, feeBps, feeAddress, quotes] = params?.fields ?? [];
  const flag = paused?.constructor;
  if (
    value?.fields?.length !== 1 ||
    params?.fields?.length !== 4 ||
    (flag !== 0 && flag !== 1 && flag !== 0n && flag !== 1n) ||
    feeBps?.int === undefined ||
    !Array.isArray(quotes?.list)
  ) {
    throw new Error("Settings value is not a ProtocolSettings record");
  }
  return {
    paused: Number(flag) === 1,
    feeBps: BigInt(feeBps.int),
    feeAddress: decodeAddress(feeAddress, networkId),
    quoteAssets: quotes.list.map(decodeAsset),
  };
}

/** Plutus `Option`: `Constr 0 [x]` is Some(x), `Constr 1 []` is None. */
function decodeOption(value: PlutusJson | undefined): PlutusJson | null {
  return Number(value?.constructor) === 0 && value?.fields?.length === 1
    ? (value.fields[0] ?? null)
    : null;
}

/** The current value and any pending proposal. */
export type SettingsState = {
  current: SwornParams;
  pending: { params: SwornParams; applyAfter: number } | null;
};

/** Decode the Settings UTxO's inline datum. */
export function decodeSettings(
  datumCbor: string,
  networkId: number,
): { state: SettingsState; datum: SettingsDatum } {
  const json = deserializeDatum<PlutusJson>(datumCbor);
  const [current, next, nextApply] = json.fields ?? [];
  const params = decodeParams(current, networkId);
  const nextValue = decodeOption(next);
  const nextApplyValue = decodeOption(nextApply);
  const pending =
    nextValue && nextApplyValue?.int !== undefined
      ? { params: decodeParams(nextValue, networkId), applyAfter: Number(nextApplyValue.int) }
      : null;
  return {
    state: { current: params, pending },
    datum: {
      current: protocolSettingsData(params),
      next: pending ? protocolSettingsData(pending.params) : null,
      nextApply: pending ? pending.applyAfter : null,
    },
  };
}

/**
 * Everything needed to re-derive a Settings instance: its one-shot seed UTxO,
 * the key that may propose and apply changes, and the apply delay. Public
 * chain data; persist it per network.
 */
export type SettingsDeployment = {
  seedUtxo: { txHash: string; outputIndex: number };
  authKeyHash: string;
  applyDelay: number;
};

/** The Settings NFT both Sworn validators are parameterised by, and its address. */
export type SettingsRef = SettingsNft & { address: string };

export function settingsParams(deployment: SettingsDeployment): SettingsParams {
  const auth = { kind: "key", hash: deployment.authKeyHash } as const;
  return {
    seedUtxo: deployment.seedUtxo,
    proposeAuth: auth,
    applyAuth: auth,
    applyDelay: deployment.applyDelay,
    settingsTokenName: SETTINGS_TOKEN_NAME,
  };
}

/** The typed settings script: it only accepts `Constr(0, [_])` values. */
export function settingsScriptFor(deployment: SettingsDeployment) {
  return settingsTypedScript(settingsParams(deployment));
}

export function settingsRefFor(deployment: SettingsDeployment, networkId: number): SettingsRef {
  const script = settingsScriptFor(deployment);
  return {
    policyId: resolveScriptHash(script.code, script.version),
    tokenName: SETTINGS_TOKEN_NAME,
    address: settingsScriptAddress(script, networkId),
  };
}

/** The UTxO holding the settings NFT, or undefined if it isn't on chain. */
export async function findSettingsUtxo(
  fetcher: IFetcher,
  settings: SettingsRef,
): Promise<UTxO | undefined> {
  const utxos = await fetcher.fetchAddressUTxOs(
    settings.address,
    settings.policyId + settings.tokenName,
  );
  return utxos.find((u) => u.output.plutusData !== undefined);
}

export type SettingsInput = {
  provider: SwornProvider;
  /** The wallet that pays, signs, and holds the key that may change Settings. */
  wallet: TxWallet;
  /** "preview" | "preprod" | "mainnet", or a devnet's `customNetwork(...)`. */
  network: NetworkInput;
};

function networkIdOf(network: NetworkInput): 0 | 1 {
  return networkConfig(network).networkId === 1 ? 1 : 0;
}

/**
 * Build the transaction that launches a Settings instance owned by the
 * wallet's payment key, holding `params`. Returns the built, UNSIGNED
 * transaction and the deployment to persist once it is submitted.
 */
export async function launchSettings(
  input: SettingsInput & { params: SwornParams; applyDelay?: number },
): Promise<{ built: BuiltTx; deployment: SettingsDeployment }> {
  const builder = new TxBuilder({ network: input.network, provider: input.provider });
  const { utxos, changeAddress } = await builder.readPayer(input.wallet);
  const seed = utxos[0];
  if (seed === undefined) throw new Error("No UTxOs found in wallet");

  const authKeyHash = paymentKeyHashOf(changeAddress);
  const deployment: SettingsDeployment = {
    seedUtxo: { txHash: seed.txHash, outputIndex: seed.outputIndex },
    authKeyHash,
    applyDelay: input.applyDelay ?? 0,
  };
  const parts = launchParts({
    script: settingsScriptFor(deployment),
    seedUtxo: toMeshUtxo(seed),
    datum: { current: protocolSettingsData(input.params), next: null, nextApply: null },
    applyAuth: { kind: "key", hash: authKeyHash },
    networkId: networkIdOf(input.network),
    minUtxoLovelace: SETTINGS_MIN_LOVELACE,
  });
  const built = await builder.build(parts, { payer: input.wallet });
  return { built, deployment };
}

/** A launched Settings instance: read it, propose a change, apply it. */
export class ProtocolSettings {
  readonly ref: SettingsRef;
  private readonly input: SettingsInput;
  private readonly deployment: SettingsDeployment;
  private readonly builder: TxBuilder;
  private readonly networkId: 0 | 1;

  constructor(input: SettingsInput & { deployment: SettingsDeployment }) {
    this.input = input;
    this.deployment = input.deployment;
    this.networkId = networkIdOf(input.network);
    this.ref = settingsRefFor(input.deployment, this.networkId);
    this.builder = new TxBuilder({ network: input.network, provider: input.provider });
  }

  /** The Settings UTxO and its decoded datum. */
  async fetch(): Promise<{ utxo: UTxO; state: SettingsState; datum: SettingsDatum }> {
    const utxo = await findSettingsUtxo(this.input.provider, this.ref);
    if (utxo === undefined) {
      throw new Error(
        `Settings UTxO not found at ${this.ref.address}. Launch it first (\`just settings-init\`).`,
      );
    }
    return { utxo, ...decodeSettings(utxo.output.plutusData!, this.networkId) };
  }

  async read(): Promise<SettingsState> {
    return (await this.fetch()).state;
  }

  /**
   * Build the transaction that proposes `params`, valid from `now` (default:
   * the chain's). Returns it UNSIGNED, with the earliest apply time (POSIX ms).
   */
  async propose(params: SwornParams, now?: number): Promise<{ built: BuiltTx; applyAfter: number }> {
    const validFrom = now ?? (await chainTime(this.input.provider));
    const { utxo, datum } = await this.fetch();
    const timing = { validFrom, applyDelay: this.deployment.applyDelay, ttlMs: PROPOSE_TTL_MS };
    const parts = proposeParts({
      ...timing,
      script: settingsScriptFor(this.deployment),
      settingsUtxo: utxo,
      datum,
      newValue: protocolSettingsData(params),
      proposeAuth: { kind: "key", hash: this.deployment.authKeyHash },
    });
    const built = await this.builder.build(parts, { payer: this.input.wallet });
    return { built, applyAfter: proposalTiming(timing).nextApply };
  }

  /** Build the transaction that makes the pending proposal current. UNSIGNED. */
  async apply(now?: number): Promise<BuiltTx> {
    const validFrom = now ?? (await chainTime(this.input.provider));
    const { utxo, datum } = await this.fetch();
    const parts = applyParts({
      script: settingsScriptFor(this.deployment),
      settingsUtxo: utxo,
      datum,
      validFrom,
      applyAuth: { kind: "key", hash: this.deployment.authKeyHash },
    });
    return this.builder.build(parts, { payer: this.input.wallet });
  }
}
