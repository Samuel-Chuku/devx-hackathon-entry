import { deserializeAddress } from "@meshsdk/core";
import { useEffect, useState } from "react";
import { collateral, decodePosition, type Series, type Unit } from "sworn-off-chain";

import { NETWORK_ID, provider, QUOTE, read } from "./chain";

// The connected wallet's recent history, read from Demeter's Blockfrost API:
// its last HISTORY transactions and their inputs/outputs. Unspent UTxOs only
// show what is live now; what already happened (premium received, exercises,
// closes, reclaims) is only in transactions, so it is read from here.

export const HISTORY = 25;

type BfAmount = { unit: string; quantity: string };
type BfIn = { address: string; amount: BfAmount[]; inline_datum: string | null; collateral: boolean; reference?: boolean };
type BfOut = { address: string; amount: BfAmount[]; inline_datum: string | null };
export type BfUtxos = { hash: string; inputs: BfIn[]; outputs: BfOut[] };
export type HistTx = { hash: string; time: number; utxos: BfUtxos };

const qty = (a: BfAmount[], unit: string) => BigInt(a.find((x) => x.unit === unit)?.quantity ?? "0");

const utxoCache = new Map<string, BfUtxos>();
const listCache = new Map<string, { at: number; txs: HistTx[] }>();

/** The address's last HISTORY transactions, newest first (cached for a minute). */
export async function recentTxs(address: string, fresh = false): Promise<HistTx[]> {
  const hit = listCache.get(address);
  if (!fresh && hit && Date.now() - hit.at < 60_000) return hit.txs;
  const list = (await read(() =>
    provider.get(`addresses/${address}/transactions?order=desc&count=${HISTORY}`),
  )) as { tx_hash: string; block_time: number }[];
  const txs = await Promise.all(
    list.map(async (t) => {
      let u = utxoCache.get(t.tx_hash);
      if (!u) {
        u = (await read(() => provider.get(`txs/${t.tx_hash}/utxos`))) as BfUtxos;
        utxoCache.set(t.tx_hash, u);
      }
      timeCache.set(t.tx_hash, t.block_time * 1000);
      return { hash: t.tx_hash, time: t.block_time * 1000, utxos: u };
    }),
  );
  listCache.set(address, { at: Date.now(), txs });
  return txs;
}

/** Spent inputs only: not collateral, not reference inputs. */
const spent = (u: BfUtxos) => u.inputs.filter((i) => !i.collateral && !i.reference);

const scriptOf = (address: string): string | undefined => {
  try {
    return deserializeAddress(address).scriptHash || undefined;
  } catch {
    return undefined;
  }
};

/**
 * Premium paid to `mine` by Fills: a Fill spends a listing and pays the seller
 * with an output tagged by an inline datum. When it sells a listing out, that
 * output also hands back the listing's deposit, which is taken off again.
 */
export function premiumFrom(txs: HistTx[], mine: Set<string>, listingAddress: string) {
  let ada = 0n;
  let tusd = 0n;
  for (const { utxos: u } of txs) {
    const listIn = spent(u).filter((i) => i.address === listingAddress);
    if (listIn.length === 0) continue;
    const tagged = u.outputs.filter((o) => mine.has(o.address) && o.inline_datum);
    if (tagged.length === 0) continue;
    const listOut = u.outputs.filter((o) => o.address === listingAddress);
    const returned =
      listIn.reduce((s, i) => s + qty(i.amount, "lovelace"), 0n) - listOut.reduce((s, o) => s + qty(o.amount, "lovelace"), 0n);
    ada += tagged.reduce((s, o) => s + qty(o.amount, "lovelace"), 0n) - (returned > 0n ? returned : 0n);
    tusd += tagged.reduce((s, o) => s + qty(o.amount, QUOTE), 0n);
  }
  return { ada: ada > 0n ? ada : 0n, tusd };
}

export type PromiseEvent = {
  kind: "exercised-yours" | "you-exercised" | "closed" | "reclaimed";
  series: Series;
  /** Options exercised / closed, or still outstanding when reclaimed. */
  units: bigint;
  /** Collateral that moved, in its asset. */
  amount: bigint;
  unit: Unit;
  txHash: string;
  time: number;
};

/**
 * What happened to Positions in the wallet's history. A transaction that
 * spends a Position is, from this wallet's side:
 *  - writer is me, funded by someone else → a holder exercised my options;
 *  - writer is not me, funded by me → I exercised;
 *  - writer is me, funded by me, the Position goes on or is spent before
 *    expiry → I closed early with my own options;
 *  - writer is me, the Position is spent at or after expiry → I reclaimed.
 */
export function eventsFrom(txs: HistTx[], mine: Set<string>, me: string, optionPolicy: string): PromiseEvent[] {
  const out: PromiseEvent[] = [];
  for (const { hash, time, utxos: u } of txs) {
    const ins = spent(u);
    const funded = ins.some((i) => mine.has(i.address));
    const posIns = ins.filter((i) => i.inline_datum && scriptOf(i.address) === optionPolicy);
    if (posIns.length === 0) continue;
    const posOuts = u.outputs.filter((o) => o.inline_datum && scriptOf(o.address) === optionPolicy);
    for (const i of posIns) {
      let p;
      try {
        p = decodePosition(i.inline_datum!, NETWORK_ID);
      } catch {
        continue;
      }
      const sameSeries = posOuts
        .map((o) => {
          try {
            return decodePosition(o.inline_datum!, NETWORK_ID);
          } catch {
            return undefined;
          }
        })
        .find((q) => q && q.writer === p.writer && JSON.stringify(q.series, big) === JSON.stringify(p.series, big));
      const after = sameSeries?.outstanding ?? 0n;
      const moved = p.outstanding - after;
      const c = collateral(p.series);
      const base = { series: p.series, unit: c.unit, txHash: hash, time };
      const expired = BigInt(time) >= p.series.expiry;
      if (p.writer === me) {
        if (!funded && moved > 0n) out.push({ kind: "exercised-yours", units: moved, amount: moved * c.perToken, ...base });
        else if (funded && expired && !sameSeries) {
          out.push({ kind: "reclaimed", units: p.outstanding, amount: p.outstanding * c.perToken, ...base });
        } else if (funded && moved > 0n) out.push({ kind: "closed", units: moved, amount: moved * c.perToken, ...base });
      } else if (funded && moved > 0n) {
        out.push({ kind: "you-exercised", units: moved, amount: moved * c.perToken, ...base });
      }
    }
  }
  return out;
}

const big = (_k: string, v: unknown) => (typeof v === "bigint" ? v.toString() : v);

const timeCache = new Map<string, number>();

/**
 * Block times of transactions (ms), for the expiry bars' "written" end: the
 * time of the transaction that made each Position UTxO. Missing until read.
 */
export function useTxTimes(hashes: string[]): Map<string, number> {
  const [times, setTimes] = useState<Map<string, number>>(() => new Map());
  const want = [...new Set(hashes.filter(Boolean))].sort().join(",");
  useEffect(() => {
    let live = true;
    const list = want ? want.split(",") : [];
    void Promise.all(
      list.map(async (h) => {
        if (!timeCache.has(h)) {
          try {
            const t = (await read(() => provider.get(`txs/${h}`))) as { block_time: number };
            timeCache.set(h, t.block_time * 1000);
          } catch {
            // the bar simply stays empty for this one
          }
        }
      }),
    ).then(() => live && setTimes(new Map(list.filter((h) => timeCache.has(h)).map((h) => [h, timeCache.get(h)!]))));
    return () => {
      live = false;
    };
  }, [want]);
  return times;
}
