import { useEffect, useState } from "react";
import { collateral, paymentKeyHashOf } from "sworn-off-chain";

import { provider, QUOTE, read } from "./chain";
import type { Market } from "./market";
import { useWallet } from "./wallet";

// The connected wallet's own figures, for the stat blocks:
//  - locked now: collateral in its live Positions (read from unspent UTxOs, so
//    it may be orange);
//  - premium earned: what buyers paid it, from its recent transaction history
//    (a Fill pays the seller with an output tagged by an inline datum);
//  - protection held: put options it holds on live series.

export type Mine = {
  loading: boolean;
  /** Collateral of live positions, by asset (lovelace, tUSD). */
  lockedAda: bigint;
  lockedTusd: bigint;
  livePositions: number;
  /** Premium received from fills, by asset, over the last HISTORY transactions. */
  earnedAda: bigint;
  earnedTusd: bigint;
  /** Live put options held, and the ADA they cover. */
  puts: bigint;
  putsCoverAda: bigint;
  error?: string;
};

const HISTORY = 25;

type BfAmount = { unit: string; quantity: string };
type BfUtxos = {
  inputs: { address: string; amount: BfAmount[] }[];
  outputs: { address: string; amount: BfAmount[]; inline_datum: string | null }[];
};

const lovelace = (a: BfAmount[]) => BigInt(a.find((x) => x.unit === "lovelace")?.quantity ?? "0");
const tusd = (a: BfAmount[]) => BigInt(a.find((x) => x.unit === QUOTE)?.quantity ?? "0");

const earnedCache = new Map<string, { at: number; ada: bigint; tusd: bigint }>();

/**
 * Premium paid to `addresses` by Fills in their last HISTORY transactions.
 * A Fill spends a listing and pays the seller with a datum-tagged output.
 * When it sells a listing out, that output also returns the listing's
 * deposit, which is taken back off here.
 */
async function premiumEarned(address: string, mine: Set<string>, listingAddress: string) {
  const hit = earnedCache.get(address);
  if (hit && Date.now() - hit.at < 60_000) return hit;
  const txs = (await read(() => provider.get(`addresses/${address}/transactions?order=desc&count=${HISTORY}`))) as {
    tx_hash: string;
  }[];
  let ada = 0n;
  let usd = 0n;
  const all = await Promise.all(
    txs.map((t) => read(() => provider.get(`txs/${t.tx_hash}/utxos`) as Promise<BfUtxos>)),
  );
  for (const u of all) {
    const listIn = u.inputs.filter((i) => i.address === listingAddress);
    if (listIn.length === 0) continue;
    const tagged = u.outputs.filter((o) => mine.has(o.address) && o.inline_datum);
    if (tagged.length === 0) continue;
    const listOut = u.outputs.filter((o) => o.address === listingAddress);
    const returned =
      listIn.reduce((s, i) => s + lovelace(i.amount), 0n) - listOut.reduce((s, o) => s + lovelace(o.amount), 0n);
    ada += tagged.reduce((s, o) => s + lovelace(o.amount), 0n) - (returned > 0n ? returned : 0n);
    usd += tagged.reduce((s, o) => s + tusd(o.amount), 0n);
  }
  const v = { at: Date.now(), ada: ada > 0n ? ada : 0n, tusd: usd };
  earnedCache.set(address, v);
  return v;
}

export function useMine(market: Market): Mine | undefined {
  const { contract, address, addresses, balances } = useWallet();
  const [held, setHeld] = useState<Map<string, bigint>>();
  const [earned, setEarned] = useState<{ ada: bigint; tusd: bigint }>();
  const [error, setError] = useState<string>();

  useEffect(() => {
    if (!contract || !address) return;
    let live = true;
    setError(undefined);
    read(() => contract.optionsHeld())
      .then((h) => live && setHeld(h))
      .catch((e: Error) => live && setError(e.message));
    premiumEarned(address, addresses, contract.listingAddress())
      .then((v) => live && setEarned(v))
      .catch((e: Error) => live && setError(e.message));
    return () => {
      live = false;
    };
  }, [contract, address, addresses, balances]);

  if (!contract || !address) return undefined;
  const me = paymentKeyHashOf(address);
  const now = BigInt(Date.now());
  const mineLive = market.positions.filter(
    (p) => p.position.writer === me && p.position.outstanding > 0n && p.position.series.expiry > now,
  );
  let lockedAda = 0n;
  let lockedTusd = 0n;
  for (const p of mineLive) {
    const c = collateral(p.position.series);
    if (c.unit === "lovelace") lockedAda += c.perToken * p.position.outstanding;
    else lockedTusd += c.perToken * p.position.outstanding;
  }
  let puts = 0n;
  let putsCoverAda = 0n;
  for (const [id, n] of held ?? []) {
    const s = market.series.get(id);
    if (s?.kind === "put" && s.expiry > now) {
      puts += n;
      putsCoverAda += n * s.unitSize;
    }
  }
  return {
    loading: market.loading || held === undefined || earned === undefined,
    lockedAda,
    lockedTusd,
    livePositions: mineLive.length,
    earnedAda: earned?.ada ?? 0n,
    earnedTusd: earned?.tusd ?? 0n,
    puts,
    putsCoverAda,
    error: error ?? market.error,
  };
}
