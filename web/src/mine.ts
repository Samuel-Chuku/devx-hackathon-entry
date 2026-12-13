import { useEffect, useState } from "react";
import { collateral, paymentKeyHashOf } from "sworn-off-chain";

import { type Dollars, read } from "./chain";
import { eventsFrom, type HistTx, premiumFrom, type PromiseEvent, recentTxs } from "./history";
import type { Market } from "./market";
import { useWallet } from "./wallet";

// The connected wallet's own figures, for the stat blocks and Portfolio:
//  - locked now: collateral in its live Positions (read from unspent UTxOs, so
//    it may be orange);
//  - premium earned: what buyers paid it, from its recent history;
//  - protection held: put options it holds on live series;
//  - events: exercises, closes and reclaims from its recent history.

export type Mine = {
  loading: boolean;
  /** This wallet's payment key hash. */
  me: string;
  lockedAda: bigint;
  lockedDollars: Dollars;
  livePositions: number;
  earnedAda: bigint;
  earnedDollars: Dollars;
  puts: bigint;
  putsCoverAda: bigint;
  /** Option tokens held, by series id. */
  held: Map<string, bigint>;
  events: PromiseEvent[];
  error?: string;
  reload: () => void;
};

export function useMine(market: Market): Mine | undefined {
  const { contract, address, addresses, balances } = useWallet();
  const [held, setHeld] = useState<Map<string, bigint>>();
  const [txs, setTxs] = useState<HistTx[]>();
  const [error, setError] = useState<string>();
  const [tick, setTick] = useState(0);

  useEffect(() => {
    if (!contract || !address) return;
    let live = true;
    setError(undefined);
    // Options held, from the wallet's balances (read from the chain, refreshed every 20 s).
    const h = new Map<string, bigint>();
    for (const [unit, n] of balances) if (unit.startsWith(contract.policyId) && unit.length > 56 && n > 0n) h.set(unit.slice(56), n);
    setHeld(h);
    recentTxs(address, tick > 0)
      .then((t) => live && setTxs(t))
      .catch((e: Error) => live && setError(e.message));
    return () => {
      live = false;
    };
  }, [contract, address, addresses, balances, tick]);

  if (!contract || !address) return undefined;
  const me = paymentKeyHashOf(address);
  const now = BigInt(Date.now());
  const mineLive = market.positions.filter(
    (p) => p.position.writer === me && p.position.outstanding > 0n && p.position.series.expiry > now,
  );
  let lockedAda = 0n;
  const lockedDollars: Dollars = {};
  for (const p of mineLive) {
    const c = collateral(p.position.series);
    if (c.unit === "lovelace") lockedAda += c.perToken * p.position.outstanding;
    else lockedDollars[c.unit] = (lockedDollars[c.unit] ?? 0n) + c.perToken * p.position.outstanding;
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
  const earned = txs ? premiumFrom(txs, addresses, contract.listingAddress(), me) : { ada: 0n, dollars: {} as Dollars };
  return {
    loading: market.loading || held === undefined || txs === undefined,
    me,
    lockedAda,
    lockedDollars,
    livePositions: mineLive.length,
    earnedAda: earned.ada,
    earnedDollars: earned.dollars,
    puts,
    putsCoverAda,
    held: held ?? new Map(),
    events: txs ? eventsFrom(txs, addresses, me, contract.policyId) : [],
    error: error ?? market.error,
    reload: () => {
      setTick((t) => t + 1);
      void market.reload();
    },
  };
}
