import {
  type Asset,
  type BuiltTx,
  type NetworkInput,
  networkConfig,
  resolveScriptHash,
  stringToHex,
  toMeshUtxo,
  TxBuilder,
  type TxWallet,
  type UTxO,
} from "@meshsdk/core";
import {
  launchParts,
  SETTINGS_TOKEN_NAME,
  settingsScript,
  settingsScriptAddress,
  smartWalletScript,
  smartWalletScriptAddress,
  walletConfigToData,
  walletDepositParts,
  walletMintParts,
  walletSpendParts,
  type WalletDatum,
} from "@contracts-library/meshjs";

import { findSettingsUtxo, SETTINGS_MIN_LOVELACE, type SwornProvider } from "./settings.js";
import { paymentKeyHashOf } from "./sworn.js";

// The protocol treasury (design §2.4, §15 step 4): a contracts-library smart
// wallet whose base rule is M-of-N member signatures. The rule lives in a
// Settings instance of its own (untyped: `WalletConfig { members, threshold }`
// has two fields), which the wallet reads as a reference input on every spend.
// Fees accrue at the plain Settings.fee_address and are swept in with one
// `deposit` per sweep; with no depositor scripts, anyone may deposit.
//
// No Node-only dependencies: safe in a browser bundle.

export const TREASURY_TOKEN_NAME = stringToHex("treasury");

/** Everything needed to re-derive the treasury. Public chain data. */
export type TreasuryDeployment = {
  /** One-shot seed of the treasury's own Settings instance (the M-of-N rule). */
  configSeed: { txHash: string; outputIndex: number };
  /** One-shot seed of the wallet's NFT. */
  walletSeed: { txHash: string; outputIndex: number };
  /** Payment key hash that administers both (the deployer). */
  admin: string;
  members: string[];
  threshold: number;
};

const EMPTY: WalletDatum = { spenders: [], depositors: [] };

function networkIdOf(network: NetworkInput): 0 | 1 {
  return networkConfig(network).networkId === 1 ? 1 : 0;
}

function configScript(t: Pick<TreasuryDeployment, "configSeed" | "admin">) {
  const auth = { kind: "key", hash: t.admin } as const;
  return settingsScript({
    seedUtxo: t.configSeed,
    proposeAuth: auth,
    applyAuth: auth,
    applyDelay: 0,
    settingsTokenName: SETTINGS_TOKEN_NAME,
  });
}

/** The treasury's scripts, NFT and addresses. Pure. */
export function treasuryScripts(t: TreasuryDeployment, networkId: number) {
  const config = configScript(t);
  const configPolicy = resolveScriptHash(config.code, config.version);
  const wallet = smartWalletScript({
    seedUtxo: t.walletSeed,
    settingsPolicy: configPolicy,
    settingsTokenName: SETTINGS_TOKEN_NAME,
    walletTokenName: TREASURY_TOKEN_NAME,
    admin: { kind: "key", hash: t.admin },
  });
  const walletPolicy = resolveScriptHash(wallet.code, wallet.version);
  return {
    config,
    configRef: {
      policyId: configPolicy,
      tokenName: SETTINGS_TOKEN_NAME,
      address: settingsScriptAddress(config, networkId),
    },
    wallet,
    walletAddress: smartWalletScriptAddress(wallet, networkId),
    walletUnit: walletPolicy + TREASURY_TOKEN_NAME,
  };
}

export type TreasuryInput = {
  provider: SwornProvider;
  network: NetworkInput;
  /** The admin (deployer) wallet: pays, signs, and administers. */
  wallet: TxWallet;
};

/**
 * Launch the treasury in two transactions: its M-of-N rule (a Settings
 * instance) and then the wallet itself. `submit` signs, submits and waits for
 * each one; it returns the tx hash. Returns the deployment to persist.
 */
export async function launchTreasury(
  input: TreasuryInput & {
    members: string[];
    threshold: number;
    submit: (built: BuiltTx) => Promise<string>;
  },
): Promise<{ deployment: TreasuryDeployment; txs: string[] }> {
  if (input.threshold < 1 || input.threshold > input.members.length) {
    throw new Error("threshold must be 1..members");
  }
  const networkId = networkIdOf(input.network);
  const builder = new TxBuilder({ network: input.network, provider: input.provider });

  const first = await builder.readPayer(input.wallet);
  const admin = paymentKeyHashOf(first.changeAddress);
  const configSeed = first.utxos[0];
  if (!configSeed) throw new Error("No UTxOs found in wallet");
  const partial = {
    configSeed: { txHash: configSeed.txHash, outputIndex: configSeed.outputIndex },
    admin,
  };
  const config = configScript(partial);
  const configTx = await input.submit(
    await builder.build(
      launchParts({
        script: config,
        seedUtxo: toMeshUtxo(configSeed),
        datum: {
          current: walletConfigToData({ members: input.members, threshold: input.threshold }),
          next: null,
          nextApply: null,
        },
        applyAuth: { kind: "key", hash: admin },
        networkId,
        minUtxoLovelace: SETTINGS_MIN_LOVELACE,
      }),
      { payer: input.wallet },
    ),
  );

  const second = await builder.readPayer(input.wallet);
  const walletSeed = second.utxos[0];
  if (!walletSeed) throw new Error("No UTxOs found in wallet");
  const deployment: TreasuryDeployment = {
    ...partial,
    walletSeed: { txHash: walletSeed.txHash, outputIndex: walletSeed.outputIndex },
    members: input.members,
    threshold: input.threshold,
  };
  const s = treasuryScripts(deployment, networkId);
  const walletTx = await input.submit(
    await builder.build(
      walletMintParts({
        script: s.wallet,
        walletTokenName: TREASURY_TOKEN_NAME,
        seedUtxo: toMeshUtxo(walletSeed),
        datum: EMPTY,
        admin: { kind: "key", hash: admin },
        networkId,
      }),
      { payer: input.wallet },
    ),
  );
  return { deployment, txs: [configTx, walletTx] };
}

/** A launched treasury: read it, sweep fees in, pay out with M-of-N. */
export class Treasury {
  readonly scripts: ReturnType<typeof treasuryScripts>;
  private readonly input: TreasuryInput;
  private readonly builder: TxBuilder;

  constructor(input: TreasuryInput & { deployment: TreasuryDeployment }) {
    this.input = input;
    this.scripts = treasuryScripts(input.deployment, networkIdOf(input.network));
    this.builder = new TxBuilder({ network: input.network, provider: input.provider });
  }

  /** The wallet UTxO (holding the treasury NFT). */
  async utxo(): Promise<UTxO> {
    const utxos = await this.input.provider.fetchAddressUTxOs(
      this.scripts.walletAddress,
      this.scripts.walletUnit,
    );
    const u = utxos[0];
    if (!u) throw new Error(`Treasury UTxO not found at ${this.scripts.walletAddress}`);
    return u;
  }

  /** Balance by unit, without the NFT. */
  async balance(): Promise<Record<string, bigint>> {
    const out: Record<string, bigint> = {};
    for (const a of (await this.utxo()).output.amount) {
      if (a.unit !== this.scripts.walletUnit) out[a.unit] = (out[a.unit] ?? 0n) + BigInt(a.quantity);
    }
    return out;
  }

  /** Sweep: deposit `assets` from the paying wallet (the fee address) into the treasury. */
  async sweep(assets: Asset[]): Promise<BuiltTx> {
    return this.builder.build(
      walletDepositParts({
        script: this.scripts.wallet,
        walletUtxo: await this.utxo(),
        datum: EMPTY,
        deposit: assets,
      }),
      { payer: this.input.wallet },
    );
  }

  /**
   * Pay `assets` out to `to`, approved by `signers` (member key hashes; at
   * least the threshold). Sign the result with those members' wallets:
   * `built.sign({ signers: [...] })`.
   */
  async pay(to: string, assets: Asset[], signers: string[]): Promise<BuiltTx> {
    const utxo = await this.utxo();
    const left = new Map(utxo.output.amount.map((a) => [a.unit, BigInt(a.quantity)]));
    for (const a of assets) {
      const have = left.get(a.unit) ?? 0n;
      if (have < BigInt(a.quantity)) throw new Error(`treasury holds only ${have} of ${a.unit}`);
      left.set(a.unit, have - BigInt(a.quantity));
    }
    const config = await findSettingsUtxo(this.input.provider, this.scripts.configRef);
    if (!config) throw new Error("treasury config (Settings) UTxO not found");
    return this.builder.build(
      walletSpendParts({
        script: this.scripts.wallet,
        walletUtxo: utxo,
        settingsUtxo: config,
        datum: EMPTY,
        payoutAddress: to,
        payoutAmount: assets,
        changeAmount: [...left].filter(([, q]) => q > 0n).map(([unit, q]) => ({ unit, quantity: q.toString() })),
        signers,
      }),
      { payer: this.input.wallet },
    );
  }
}
