import {
  type BuiltTx,
  mint,
  type NativeScript,
  type NetworkInput,
  output,
  resolveNativeScriptHash,
  stringToHex,
  TxBuilder,
  type TxWallet,
} from "@meshsdk/core";

import type { SwornProvider } from "./settings.js";
import { paymentKeyHashOf, type Unit } from "./sworn.js";

// tUSD: a test quote token standing in for USDCx on devnet and preprod
// (design §15 step 1). Its policy is a native script that only the deployer's
// payment key satisfies, so the deployer can mint more for demo wallets.
// It is a stand-in, not a stablecoin: it has no backing.

export const TUSD_NAME = "tUSD";
/** tUSD has 6 decimals, like USDC: 1 tUSD = 1_000_000 base units. */
export const TUSD_DECIMALS = 6;

export function testTokenPolicy(keyHash: string): { script: NativeScript; policyId: string } {
  const script: NativeScript = { type: "sig", keyHash };
  return { script, policyId: resolveNativeScriptHash(script) };
}

export function testTokenUnit(keyHash: string, name = TUSD_NAME): Unit {
  return testTokenPolicy(keyHash).policyId + stringToHex(name);
}

/**
 * Mint `amount` base units of the wallet key's test token, to `to` (default:
 * the wallet). Returns the built, UNSIGNED transaction.
 */
export async function mintTestToken(input: {
  provider: SwornProvider;
  network: NetworkInput;
  wallet: TxWallet;
  amount: bigint;
  to?: string;
  name?: string;
}): Promise<{ built: BuiltTx; unit: Unit }> {
  const builder = new TxBuilder({ network: input.network, provider: input.provider });
  const { changeAddress } = await builder.readPayer(input.wallet);
  const keyHash = paymentKeyHashOf(changeAddress);
  const { script } = testTokenPolicy(keyHash);
  const nameHex = stringToHex(input.name ?? TUSD_NAME);
  const unit = testTokenUnit(keyHash, input.name);
  const parts = [mint.native({ script, assets: { [nameHex]: input.amount } })];
  if (input.to) parts.push(output({ address: input.to, value: { [unit]: input.amount } }) as never);
  const built = await builder.build(parts, { payer: input.wallet });
  return { built, unit };
}
