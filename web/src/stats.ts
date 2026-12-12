import { useEffect, useState } from "react";

import { provider, read, readOnly } from "./chain";

// Protocol-wide totals for the landing page's KPI strip. "Options written" is
// every option ever minted under the option policy, from each token's mint
// and burn history (the chain itself only keeps what is unspent). Burns are
// not split into exercised and closed: both burn, and the history alone does
// not say which. Display only; hidden when Demeter does not answer.

type AssetRow = { asset: string; quantity: string };
type HistoryRow = { action: "minted" | "burned"; amount: string };

let cached: { at: number; written: bigint } | undefined;

async function optionsWritten(): Promise<bigint> {
  if (cached && Date.now() - cached.at < 5 * 60_000) return cached.written;
  const policy = readOnly.policyId;
  const assets = (await read(() => provider.get(`assets/policy/${policy}?count=100`))) as AssetRow[];
  const histories = await Promise.all(
    assets.map((a) => read(() => provider.get(`assets/${a.asset}/history?count=100`)) as Promise<HistoryRow[]>),
  );
  let written = 0n;
  for (const h of histories) for (const row of h) if (row.action === "minted") written += BigInt(row.amount);
  cached = { at: Date.now(), written };
  return written;
}

/** Options ever written (minted), or undefined while loading or when unavailable. */
export function useOptionsWritten(): bigint | undefined | null {
  const [v, setV] = useState<bigint | null | undefined>(cached?.written);
  useEffect(() => {
    let live = true;
    optionsWritten()
      .then((w) => live && setV(w))
      .catch(() => live && setV(null));
    return () => {
      live = false;
    };
  }, []);
  return v;
}
