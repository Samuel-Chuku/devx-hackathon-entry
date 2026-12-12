import type { BuiltTx } from "@meshsdk/core";

// The full cost of a transaction to the connected wallet, read from the built
// (not yet signed) transaction: for every asset, what the wallet's inputs put
// in minus what its outputs get back. It includes the network fee, deposits
// (min-UTxO) locked in new outputs, and any top-up of small payment outputs,
// so what the review shows is exactly what the wallet's balance will change by.

export type Delta = Map<string, bigint>;

type Valued = { address: string; value: Record<string, bigint> };

export function walletDelta(
  tx: { inputs: readonly Valued[]; outputs: readonly Valued[] },
  mine: (address: string) => boolean,
): Delta {
  const d: Delta = new Map();
  const add = (v: Record<string, bigint>, sign: bigint) => {
    for (const [unit, n] of Object.entries(v)) {
      if (n === 0n) continue;
      d.set(unit, (d.get(unit) ?? 0n) + sign * n);
    }
  };
  for (const i of tx.inputs) if (mine(i.address)) add(i.value, -1n);
  for (const o of tx.outputs) if (mine(o.address)) add(o.value, 1n);
  for (const [unit, n] of d) if (n === 0n) d.delete(unit);
  return d;
}

export function builtDelta(built: BuiltTx, mine: (address: string) => boolean): Delta {
  return walletDelta(built as never, mine);
}

/** The value of the outputs carrying `label` (summed). */
export function labelled(built: BuiltTx, label: string): Record<string, bigint> {
  const out: Record<string, bigint> = {};
  for (const o of (built as unknown as { outputs: (Valued & { label?: string })[] }).outputs) {
    if (o.label !== label) continue;
    for (const [unit, n] of Object.entries(o.value)) out[unit] = (out[unit] ?? 0n) + n;
  }
  return out;
}
