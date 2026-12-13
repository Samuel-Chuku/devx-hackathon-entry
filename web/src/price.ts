import { useEffect, useState } from "react";

// The ADA/USD reference price: the "ADA now" line on the write and buy
// tickets, the payoff chart's "Now" marker and the strike suggestions. It is
// display only: Sworn itself uses no oracle, and no transaction ever reads
// this. One public request a minute while a page shows it, no user data, a
// 10 s budget; when it fails the last price stays, marked with its age.

const URL =
  "https://api.coingecko.com/api/v3/simple/price?ids=cardano&vs_currencies=usd&include_24hr_change=true&include_last_updated_at=true";
const EVERY_MS = 60_000;

export type AdaQuote = { price: number; change24h?: number; at: number };

let cached: AdaQuote | undefined;
let fetchedAt = 0;
let inflight: Promise<AdaQuote | undefined> | undefined;

async function fetchQuote(): Promise<AdaQuote | undefined> {
  if (cached && Date.now() - fetchedAt < EVERY_MS - 1000) return cached;
  inflight ??= (async () => {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), 10_000);
    try {
      const r = await fetch(URL, { signal: ctl.signal, credentials: "omit", referrerPolicy: "no-referrer" });
      const j = (await r.json()) as { cardano?: { usd?: number; usd_24h_change?: number; last_updated_at?: number } };
      const c = j.cardano;
      if (typeof c?.usd === "number" && c.usd > 0) {
        cached = { price: c.usd, change24h: c.usd_24h_change, at: (c.last_updated_at ?? Date.now() / 1000) * 1000 };
        fetchedAt = Date.now();
      }
      return cached;
    } catch {
      return cached;
    } finally {
      clearTimeout(t);
      inflight = undefined;
    }
  })();
  return inflight;
}

/** The live ADA quote, refreshed every minute; undefined while loading or when never available. */
export function useAdaQuote(): AdaQuote | undefined {
  const [q, setQ] = useState(cached);
  useEffect(() => {
    let live = true;
    const tick = () => void fetchQuote().then((v) => live && setQ(v));
    tick();
    const id = setInterval(tick, EVERY_MS);
    return () => {
      live = false;
      clearInterval(id);
    };
  }, []);
  return q;
}

/** ADA price in USD, or undefined while loading or when unavailable. */
export function useAdaPrice(): number | undefined {
  return useAdaQuote()?.price;
}
