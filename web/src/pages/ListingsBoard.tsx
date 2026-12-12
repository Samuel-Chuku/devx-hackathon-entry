import "../ui/table.css";

import { useState } from "react";
import { seriesId } from "sworn-off-chain";

import { QUOTE } from "../chain";
import { amt, shortAddr } from "../format";
import type { MarketListing } from "../market";
import { Button, FilterPills, SearchField } from "../ui/controls";
import { Check, Copy, Search } from "../ui/icons";
import { LoadingRows, seriesLabel, TableCard } from "../ui/Table";

// Listings grouped by series (components.md §11): a 48px group header with
// the series and its totals, then one row per listing, cheapest first.
// "Buy" opens that listing in the Payoff ticket beside the table.

export type KindFilter = "all" | "call" | "put";

const assetName = (unit: string) => (unit === "lovelace" ? "ADA" : unit === QUOTE ? "tUSD" : "units");
export const listingKey = (l: MarketListing) => `${l.utxo.input.txHash}#${l.utxo.input.outputIndex}`;

/** Live listings with known terms, grouped by series: soonest expiry first, cheapest listing first. */
export function groupListings(listings: MarketListing[], now: bigint, kind: KindFilter = "all", query = "") {
  const q = query.trim().toLowerCase();
  const live = listings.filter(
    (l) =>
      l.series &&
      l.series.expiry > now &&
      (kind === "all" || l.series.kind === kind) &&
      (!q || seriesLabel(l.series).toLowerCase().includes(q) || l.listing.sellerPayout.toLowerCase().includes(q)),
  );
  const groups = new Map<string, MarketListing[]>();
  for (const l of live) {
    const id = seriesId(l.series!);
    groups.set(id, [...(groups.get(id) ?? []), l]);
  }
  // ADA prices before tUSD prices, then by price per option.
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

export function ListingsBoard({
  title,
  listings,
  loading,
  selected,
  onSelect,
  kinds = true,
  empty,
}: {
  title: string;
  listings: MarketListing[];
  loading: boolean;
  selected?: string;
  onSelect: (l: MarketListing) => void;
  /** Show the All / Calls / Puts filter. */
  kinds?: boolean;
  empty: string;
}) {
  const [kind, setKind] = useState<KindFilter>("all");
  const [query, setQuery] = useState("");
  const [copied, setCopied] = useState<string>();
  const groups = groupListings(listings, BigInt(Date.now()), kind, query);
  // Series that would read the same (same kind, strike and day) show their expiry time.
  const seen = new Map<string, number>();
  for (const ls of groups) seen.set(seriesLabel(ls[0]!.series!), (seen.get(seriesLabel(ls[0]!.series!)) ?? 0) + 1);
  const label = (s: NonNullable<MarketListing["series"]>) => seriesLabel(s, (seen.get(seriesLabel(s)) ?? 0) > 1);

  return (
    <TableCard
      title={title}
      loading={loading}
      right={
        <div className="sw-tcard__tools">
          {kinds && (
            <FilterPills
              label="Kind"
              value={kind}
              onChange={setKind}
              options={[
                { value: "all", label: "All" },
                { value: "call", label: "Calls" },
                { value: "put", label: "Puts" },
              ]}
            />
          )}
          <SearchField value={query} onChange={setQuery} placeholder="Strike, date or seller" icon={<Search size={16} />} />
        </div>
      }
    >
      <table className="sw-table">
        <thead>
          <tr>
            <th>Seller</th>
            <th className="sw-num">Options available</th>
            <th className="sw-num">Price per option</th>
            <th className="sw-num">Total</th>
            <th className="sw-act">
              <span className="sw-visually-hidden">Action</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {loading && listings.length === 0 ? (
            <LoadingRows cols={5} />
          ) : groups.length === 0 ? (
            <tr>
              <td colSpan={5} className="sw-tcard__empty">
                {query || kind !== "all" ? "No live listings match." : empty}
              </td>
            </tr>
          ) : (
            groups.map((ls) => {
              const s = ls[0]!.series!;
              const options = ls.reduce((n, l) => n + l.units, 0n);
              return [
                <tr key={`g-${seriesId(s)}`} className="sw-group">
                  <td colSpan={5}>
                    <div className="sw-group__in">
                      <span className="sw-group__name">
                        <span className={`sw-lead sw-lead--${s.kind}`}>{s.kind === "call" ? "C" : "P"}</span>
                        {label(s)}
                        <span className="sw-group__kpi sw-group__per">{amt(s.unitSize, "ADA", 0)} per option</span>
                      </span>
                      <span className="sw-group__kpi">
                        {ls.length} listing{ls.length === 1 ? "" : "s"} · {options.toString()} option{options === 1n ? "" : "s"}
                      </span>
                    </div>
                  </td>
                </tr>,
                ...ls.map((l) => {
                  const k = listingKey(l);
                  const asset = assetName(l.listing.priceAsset);
                  const isSel = k === selected;
                  return (
                    <tr key={k} className="sw-row" aria-selected={isSel}>
                      <td>
                        <span className="sw-seller">
                          <span className="sw-mono">{shortAddr(l.listing.sellerPayout)}</span>
                          <button
                            type="button"
                            className="sw-iconbtn-sm"
                            aria-label="Copy seller address"
                            title={copied === k ? "Copied" : "Copy seller address"}
                            onClick={() => {
                              void navigator.clipboard?.writeText(l.listing.sellerPayout).then(() => setCopied(k));
                            }}
                          >
                            {copied === k ? <Check size={16} /> : <Copy size={16} />}
                          </button>
                        </span>
                      </td>
                      <td className="sw-num">{l.units.toString()}</td>
                      <td className="sw-num">{amt(l.listing.pricePerUnit, asset)}</td>
                      <td className="sw-num">{amt(l.listing.pricePerUnit * l.units, asset)}</td>
                      <td className="sw-act">
                        <Button size="sm" variant={isSel ? "ink" : "white"} onClick={() => onSelect(l)} aria-pressed={isSel}>
                          {isSel ? "In ticket" : "Buy"}
                        </Button>
                      </td>
                    </tr>
                  );
                }),
              ];
            })
          )}
        </tbody>
      </table>
    </TableCard>
  );
}
