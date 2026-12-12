import {
  applyCborEncoding,
  type BuiltTx,
  mConStr0,
  mint,
  type NetworkInput,
  output,
  type PartEntry,
  resolveScriptHash,
  stringToHex,
  TxBuilder,
  type TxWallet,
} from "@meshsdk/core";

import type { SwornProvider } from "./settings.js";
import { findValidator, getBundledValidators, LANGUAGE_VERSION, type Unit } from "./sworn.js";
import { bundledBlueprint } from "./blueprint.generated.js";

// tUSD: an unbacked test stand-in for USDCx (design §15 step 1). Its policy
// is the open `tusd_faucet` validator: anyone may mint up to 1,000 tUSD per
// transaction ("Get test dollars"). Unparameterised, so the policy id is the
// same on every network. It backs nothing; never deploy it to mainnet.

export const TUSD_NAME = "tUSD";
/** tUSD has 6 decimals, like USDC: 1 tUSD = 1_000_000 base units. */
export const TUSD_DECIMALS = 6;
/** The faucet's cap per transaction: 1,000 tUSD. */
export const TUSD_MAX_PER_TX = 1_000_000_000n;

/** The faucet script (double CBOR-wrapped, ready for a transaction). */
export function tusdFaucetScript(): { code: string; version: typeof LANGUAGE_VERSION } {
  getBundledValidators(); // throws a clear error when no blueprint is bundled
  return {
    code: applyCborEncoding(findValidator(bundledBlueprint!, "tusd_faucet.mint")),
    version: LANGUAGE_VERSION,
  };
}

export function tusdPolicyId(): string {
  const s = tusdFaucetScript();
  return resolveScriptHash(s.code, s.version);
}

/** The tUSD asset unit (policy id + hex "tUSD"). */
export function tusdUnit(): Unit {
  return tusdPolicyId() + stringToHex(TUSD_NAME);
}

/**
 * "Get test dollars": mint `amount` base units of tUSD (at most 1,000 tUSD)
 * to `to`, default the wallet. Anyone may call it. Returns the built, UNSIGNED
 * transaction.
 */
export async function mintTestDollars(input: {
  provider: SwornProvider;
  network: NetworkInput;
  wallet: TxWallet;
  amount: bigint;
  to?: string;
}): Promise<{ built: BuiltTx; unit: Unit }> {
  if (input.amount <= 0n || input.amount > TUSD_MAX_PER_TX) {
    throw new Error(`the faucet mints 0 < amount ≤ ${TUSD_MAX_PER_TX} base units (1,000 tUSD) per transaction`);
  }
  const builder = new TxBuilder({ network: input.network, provider: input.provider });
  const unit = tusdUnit();
  const parts: PartEntry[] = [
    mint.plutus({
      script: tusdFaucetScript(),
      redeemer: { data: mConStr0([]) },
      assets: { [stringToHex(TUSD_NAME)]: input.amount },
    }),
  ];
  if (input.to) parts.push(output({ address: input.to, value: { [unit]: input.amount } }));
  const built = await builder.build(parts, { payer: input.wallet });
  return { built, unit };
}
