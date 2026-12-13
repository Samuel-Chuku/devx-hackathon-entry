import { useCallback, useEffect, useState } from "react";
import { type ListingUtxo, type PositionUtxo, type Series, seriesId } from "sworn-off-chain";

import { read, readOnly } from "./chain";
import { seriesLabel } from "./format";

// Market data, read from the chain on each load (design §3–6: no caches).
// Series terms come from Position datums (design §7: never one call per
// token). Every live option token has a Position with outstanding > 0 behind
// it (the mint rule), so every listed or held series can be described.

export type MarketListing = ListingUtxo & { series?: Series };

export type Market = {
  listings: MarketListing[];
  positions: PositionUtxo[];
  /** Series terms by series id (hex token name). */
  series: Map<string, Series>;
  loading: boolean;
  error?: string;
  reload: () => Promise<void>;
};

export function useMarket(): Market {
  const [listings, setListings] = useState<MarketListing[]>([]);
  const [positions, setPositions] = useState<PositionUtxo[]>([]);
  const [series, setSeries] = useState<Map<string, Series>>(new Map());
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string>();

  const reload = useCallback(async () => {
    setLoading(true);
    setError(undefined);
    try {
      const [ps, ls] = await Promise.all([read(() => readOnly.positions()), read(() => readOnly.listings())]);
      const bySeries = new Map(ps.map((p) => [seriesId(p.position.series), p.position.series]));
      setPositions(ps);
      setSeries(bySeries);
      setListings(ls.map((l) => ({ ...l, series: bySeries.get(l.listing.option.slice(56)) })));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);

  return { listings, positions, series, loading, error, reload };
}

// ------------------------------------------------- grouping (Market, Protect) ---

export type KindFilter = "all" | "call" | "put";

export const listingKey = (l: MarketListing) => `${l.utxo.input.txHash}#${l.utxo.input.outputIndex}`;

/** Live listings with known terms, grouped by series: soonest expiry first, cheapest listing first. */
export function groupListings(listings: MarketListing[], now: bigint, kind: KindFilter = "all", query = "", pay = "all") {
  const q = query.trim().toLowerCase();
  const live = listings.filter(
    (l) =>
      l.series &&
      l.series.expiry > now &&
      (kind === "all" || l.series.kind === kind) &&
      (pay === "all" || l.listing.priceAsset === pay) &&
      (!q || seriesLabel(l.series).toLowerCase().includes(q) || l.listing.sellerPayout.toLowerCase().includes(q)),
  );
  const groups = new Map<string, MarketListing[]>();
  for (const l of live) {
    const id = seriesId(l.series!);
    groups.set(id, [...(groups.get(id) ?? []), l]);
  }
  // ADA prices before dollar prices, then by price per option.
  const cheapest = (a: MarketListing, b: MarketListing) =>
    (a.listing.priceAsset === "lovelace" ? 0 : 1) - (b.listing.priceAsset === "lovelace" ? 0 : 1) ||
    Number(a.listing.pricePerUnit - b.listing.pricePerUnit);
  return [...groups.values()]
    .map((ls) => ls.sort(cheapest))
    .sort(
      (a, b) =>
        Number(a[0]!.series!.expiry - b[0]!.series!.expiry) ||
        Number(a[0]!.series!.strikeNum * b[0]!.series!.strikeDen - b[0]!.series!.strikeNum * a[0]!.series!.strikeDen),
    );
}

/**
 * Pay with: the same option for sale in each token, one listing per token.
 * The current listing stands for its own token; for the others, the cheapest
 * listing that is not the buyer's own (`me`, a payment key hash).
 */
export function payChoices(current: MarketListing, listings: MarketListing[], me?: string): Map<string, MarketListing> {
  const id = current.series ? seriesId(current.series) : undefined;
  const out = new Map<string, MarketListing>([[current.listing.priceAsset, current]]);
  for (const x of listings) {
    if (x === current || !x.series || seriesId(x.series) !== id) continue;
    if (x.listing.priceAsset === current.listing.priceAsset || (me && x.listing.seller === me)) continue;
    const have = out.get(x.listing.priceAsset);
    if (!have || x.listing.pricePerUnit < have.listing.pricePerUnit) out.set(x.listing.priceAsset, x);
  }
  return out;
}
