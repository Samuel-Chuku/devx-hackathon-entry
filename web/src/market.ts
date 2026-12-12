import { useCallback, useEffect, useState } from "react";
import { type ListingUtxo, type PositionUtxo, type Series, seriesId } from "sworn-off-chain";

import { read, readOnly } from "./chain";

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
