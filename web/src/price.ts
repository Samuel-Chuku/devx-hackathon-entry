import { useEffect, useState } from "react";

// The ADA/USD reference price for the payoff chart's "Now" marker and the
// strike suggestions. It is display only: Sworn itself uses no oracle, and no
// transaction ever reads this. One public request, no user data, 10 s budget;
// when it fails the chart hides the marker and the strikes use a fixed list.

const URL = "https://api.coingecko.com/api/v3/simple/price?ids=cardano&vs_currencies=usd";
let cached: { at: number; price: number } | undefined;
let inflight: Promise<number | undefined> | undefined;

async function fetchPrice(): Promise<number | undefined> {
  if (cached && Date.now() - cached.at < 5 * 60_000) return cached.price;
  inflight ??= (async () => {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), 10_000);
    try {
      const r = await fetch(URL, { signal: ctl.signal, credentials: "omit", referrerPolicy: "no-referrer" });
      const j = (await r.json()) as { cardano?: { usd?: number } };
      const p = j.cardano?.usd;
      if (typeof p === "number" && p > 0) cached = { at: Date.now(), price: p };
      return cached?.price;
    } catch {
      return cached?.price;
    } finally {
      clearTimeout(t);
      inflight = undefined;
    }
  })();
  return inflight;
}

/** ADA price in USD, or undefined while loading or when unavailable. */
export function useAdaPrice(): number | undefined {
  const [p, setP] = useState(cached?.price);
  useEffect(() => {
    let live = true;
    void fetchPrice().then((v) => live && setP(v));
    return () => {
      live = false;
    };
  }, []);
  return p;
}
