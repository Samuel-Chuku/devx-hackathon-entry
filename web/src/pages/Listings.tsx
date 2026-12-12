import { QUOTE } from "../chain";
import { Buy } from "../Buy";
import { show } from "../format";
import type { Market, MarketListing } from "../market";
import { seriesText } from "../SeriesText";

/** A table of listings, each with its own Buy control. */
export function Listings({ market, rows, empty }: { market: Market; rows: MarketListing[]; empty: string }) {
  if (market.error) {
    return (
      <p>
        {market.error} <button onClick={market.reload}>Retry</button>
      </p>
    );
  }
  if (market.loading) return <p>Loading listings…</p>;
  if (rows.length === 0) return <p>{empty}</p>;
  return (
    <table>
      <thead>
        <tr>
          <th>Option</th>
          <th>Available</th>
          <th>Price each</th>
          <th>Buy</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((l) => (
          <tr key={`${l.utxo.input.txHash}#${l.utxo.input.outputIndex}`}>
            <td>{l.series ? seriesText(l.series) : `series ${l.listing.option.slice(56, 68)}…`}</td>
            <td>{l.units.toString()}</td>
            <td>
              {show(l.listing.pricePerUnit)} {l.listing.priceAsset === "lovelace" ? "ADA" : l.listing.priceAsset === QUOTE ? "tUSD" : "?"}
            </td>
            <td>
              <Buy l={l} onDone={market.reload} />
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
