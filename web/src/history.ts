import { deserializeAddress } from "@meshsdk/core";
import { useEffect, useState } from "react";
import { collateral, decodeListing, decodePosition, type Series, type Unit } from "sworn-off-chain";

import { DOLLARS, type Dollars, NETWORK_ID, provider, read } from "./chain";

// The connected wallet's recent history, read from Demeter's Blockfrost API:
// its last HISTORY transactions and their inputs/outputs. Unspent UTxOs only
// show what is live now; what already happened (premium received, exercises,
// closes, reclaims) is only in transactions, so it is read from here.

export const HISTORY = 25;

type BfAmount = { unit: string; quantity: string };
type BfIn = { address: string; amount: BfAmount[]; inline_datum: string | null; collateral: boolean; reference?: boolean };
type BfOut = { address: string; amount: BfAmount[]; inline_datum: string | null; collateral?: boolean };
export type BfUtxos = { hash: string; inputs: BfIn[]; outputs: BfOut[] };
export type HistTx = { hash: string; time: number; utxos: BfUtxos };

const qty = (a: BfAmount[], unit: string) => BigInt(a.find((x) => x.unit === unit)?.quantity ?? "0");

const utxoCache = new Map<string, BfUtxos>();
const listCache = new Map<string, { at: number; txs: HistTx[] }>();

/** The address's last HISTORY transactions, newest first (cached for a minute). */
export async function recentTxs(address: string, fresh = false): Promise<HistTx[]> {
  const hit = listCache.get(address);
  if (!fresh && hit && Date.now() - hit.at < 60_000) return hit.txs;
  const txs = await txList(address, `count=${HISTORY}`);
  listCache.set(address, { at: Date.now(), txs });
  return txs;
}

/** Transactions per page on the Activity page. */
export const ACTIVITY_PAGE = 12;

/** One page (1-based) of the address's transactions, newest first, never cached. */
export function txPage(address: string, page: number, count = ACTIVITY_PAGE): Promise<HistTx[]> {
  return txList(address, `count=${count}&page=${page}`);
}

async function txList(address: string, query: string): Promise<HistTx[]> {
  const list = (await read(() =>
    provider.get(`addresses/${address}/transactions?order=desc&${query}`),
  )) as { tx_hash: string; block_time: number }[];
  return Promise.all(
    list.map(async (t) => {
      let u = utxoCache.get(t.tx_hash);
      if (!u) {
        u = settled((await read(() => provider.get(`txs/${t.tx_hash}/utxos`))) as BfUtxos);
        utxoCache.set(t.tx_hash, u);
      }
      timeCache.set(t.tx_hash, t.block_time * 1000);
      return { hash: t.tx_hash, time: t.block_time * 1000, utxos: u };
    }),
  );
}

/**
 * What a successful transaction really did. Blockfrost also lists the
 * collateral return output (`collateral: true`), which only exists when a
 * script fails; counted as an output, it shows the collateral coming back as
 * thousands of ADA received. Dropped here, once, for every page.
 */
export function settled(u: BfUtxos): BfUtxos {
  return { ...u, outputs: u.outputs.filter((o) => !o.collateral) };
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

/** The seller of a listing input, from its datum. */
function sellerOf(i: BfIn): string | undefined {
  try {
    return i.inline_datum ? decodeListing(i.inline_datum, NETWORK_ID).seller : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Premium paid to this wallet by Fills of its own listings: a Fill spends a
 * listing and pays the seller with an output tagged by an inline datum. The
 * protocol fee is tagged the same way, so a payment only counts when the
 * listing is this wallet's (`me`): the fee address must not see fees as
 * premium. When a Fill sells a listing out, the seller's output also hands
 * back the listing's deposit, which is taken off again.
 */
export function premiumFrom(txs: HistTx[], mine: Set<string>, listingAddress: string, me: string) {
  let ada = 0n;
  const dollars: Dollars = {};
  for (const { utxos: u } of txs) {
    const listIn = spent(u).filter((i) => i.address === listingAddress);
    if (listIn.length === 0 || !listIn.some((i) => sellerOf(i) === me)) continue;
    const tagged = u.outputs.filter((o) => mine.has(o.address) && o.inline_datum);
    if (tagged.length === 0) continue;
    const listOut = u.outputs.filter((o) => o.address === listingAddress);
    const returned =
      listIn.reduce((s, i) => s + qty(i.amount, "lovelace"), 0n) - listOut.reduce((s, o) => s + qty(o.amount, "lovelace"), 0n);
    ada += tagged.reduce((s, o) => s + qty(o.amount, "lovelace"), 0n) - (returned > 0n ? returned : 0n);
    for (const d of DOLLARS) {
      const n = tagged.reduce((s, o) => s + qty(o.amount, d.unit), 0n);
      if (n) dollars[d.unit] = (dollars[d.unit] ?? 0n) + n;
    }
  }
  return { ada: ada > 0n ? ada : 0n, dollars };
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

// ------------------------------------------------------------- activity ---

export type ActivityKind =
  | "wrote"
  | "listed"
  | "bought"
  | "sold"
  | "cancelled"
  | "exercised"
  | "exercised-yours"
  | "closed"
  | "reclaimed"
  | "faucet"
  | "fee"
  | "other";

export type Activity = {
  hash: string;
  time: number;
  kind: ActivityKind;
  /** Options involved (written, bought, sold, exercised, …), when known. */
  units?: bigint;
  series?: Series;
  /** For listing transactions: the option's series id (its token name), to look the terms up by. */
  seriesId?: string;
  /** The wallet's net change in this transaction: lovelace, each dollar, option tokens (all series together). */
  ada: bigint;
  dollars: Dollars;
  options: bigint;
};

/**
 * Every transaction in the wallet's history, in plain words: what it did and
 * what it changed in the wallet. Read from the transactions themselves (the
 * scripts' addresses and datums), so it needs nothing but the history.
 */
export function activityFrom(
  txs: HistTx[],
  mine: Set<string>,
  me: string,
  optionPolicy: string,
  listingAddress: string,
): Activity[] {
  const events = eventsFrom(txs, mine, me, optionPolicy);
  return txs.map(({ hash, time, utxos: u }) => {
    const ins = spent(u);
    const funded = ins.some((i) => mine.has(i.address));
    // The wallet's net change.
    const net = (unitOf: (unit: string) => boolean) => {
      let d = 0n;
      for (const o of u.outputs) if (mine.has(o.address)) for (const a of o.amount) if (unitOf(a.unit)) d += BigInt(a.quantity);
      for (const i of ins) if (mine.has(i.address)) for (const a of i.amount) if (unitOf(a.unit)) d -= BigInt(a.quantity);
      return d;
    };
    const base = {
      hash,
      time,
      ada: net((x) => x === "lovelace"),
      dollars: Object.fromEntries(
        DOLLARS.map((d) => [d.unit, net((x) => x === d.unit)] as const).filter(([, n]) => n !== 0n),
      ) as Dollars,
      options: net((x) => x.startsWith(optionPolicy)),
    };
    const idOf = (amount: BfAmount[]) => amount.find((a) => a.unit.startsWith(optionPolicy))?.unit.slice(optionPolicy.length);
    const optionsAt = (amount: BfAmount[]) =>
      amount.filter((a) => a.unit.startsWith(optionPolicy)).reduce((n, a) => n + BigInt(a.quantity), 0n);

    // 1. Positions spent: exercised, closed, reclaimed (as the Portfolio reads them).
    const ev = events.filter((e) => e.txHash === hash);
    if (ev.length) {
      const e = ev[0]!;
      const kind: ActivityKind = e.kind === "you-exercised" ? "exercised" : e.kind;
      return { ...base, kind, units: ev.reduce((n, x) => n + x.units, 0n), series: e.series };
    }

    // 2. Listings spent: bought, sold or cancelled.
    const listIn = ins.filter((i) => i.address === listingAddress && i.inline_datum);
    if (listIn.length) {
      const seller = sellerOf(listIn[0]!);
      const listOut = u.outputs.filter((o) => o.address === listingAddress);
      const moved = listIn.reduce((n, i) => n + optionsAt(i.amount), 0n) - listOut.reduce((n, o) => n + optionsAt(o.amount), 0n);
      const paidToMe = u.outputs.some((o) => mine.has(o.address) && o.inline_datum);
      const sid = idOf(listIn[0]!.amount);
      if (seller === me && funded && !paidToMe) return { ...base, kind: "cancelled", units: moved, seriesId: sid };
      if (funded && seller !== me) return { ...base, kind: "bought", units: moved, seriesId: sid };
      if (paidToMe && seller === me) return { ...base, kind: "sold", units: moved, seriesId: sid };
      // Someone else's listing paid this wallet: it is the fee address, receiving the protocol fee.
      if (paidToMe) return { ...base, kind: "fee", units: moved, seriesId: sid };
    }

    // 3. A Position created by this wallet: written (and listed, in the same transaction).
    const posOut = u.outputs.filter((o) => o.inline_datum && scriptOf(o.address) === optionPolicy);
    for (const o of posOut) {
      try {
        const p = decodePosition(o.inline_datum!, NETWORK_ID);
        if (p.writer === me && funded) return { ...base, kind: "wrote", units: p.outstanding, series: p.series };
      } catch {
        // not a Position datum
      }
    }

    // 4. Options the wallet put up for sale on their own (resale).
    const resale = u.outputs.find((o) => o.address === listingAddress);
    if (funded && resale) return { ...base, kind: "listed", units: -base.options, seriesId: idOf(resale.amount) };

    // 5. Dollars that arrived without any script involved: a faucet (ours, or Moneta's tUSDM).
    const scripted = [...ins, ...u.outputs].some((x) => scriptOf(x.address));
    if (Object.values(base.dollars).some((n) => n > 0n) && !scripted) return { ...base, kind: "faucet" };

    return { ...base, kind: "other" };
  });
}

/** The Activity page's filter: which options, and which kinds of transaction. */
export type ActivityFilter = {
  option: "all" | "call" | "put";
  what: "all" | "written" | "bought" | "sold" | "exercised" | "closed" | "fee" | "faucet";
};

export const ALL_ACTIVITY: ActivityFilter = { option: "all", what: "all" };

const GROUPS: Record<Exclude<ActivityFilter["what"], "all">, ActivityKind[]> = {
  written: ["wrote", "listed"],
  bought: ["bought"],
  sold: ["sold"],
  exercised: ["exercised", "exercised-yours"],
  closed: ["closed", "reclaimed", "cancelled"],
  fee: ["fee"],
  faucet: ["faucet"],
};

/** True when the entry passes the filter. Calls or puts only: entries that name no series are left out. */
export function matchesActivity(a: Activity, f: ActivityFilter): boolean {
  if (f.option !== "all" && a.series?.kind !== f.option) return false;
  return f.what === "all" || GROUPS[f.what].includes(a.kind);
}
