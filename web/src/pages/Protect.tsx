import { useMarket } from "../market";
import { Listings } from "./Listings";

// Protect (design §0): insure ADA below a price until a date, for a fee known
// upfront. That is buying a put that a tUSD holder has written: the right to
// sell ADA at the strike, paid from tUSD already locked on-chain.
export function Protect() {
  const market = useMarket();
  const now = BigInt(Date.now());
  const puts = market.listings
    .filter((l) => l.series?.kind === "put" && l.series.expiry > now)
    .sort((a, b) => Number(a.series!.expiry - b.series!.expiry));
  return (
    <section>
      <h2>Protect</h2>
      <p>
        Insure your ADA below a price until a date, for a fee you know upfront. Each protection lets you sell its ADA
        at the strike before expiry, whatever the market price; the dollars are already locked, so the payout cannot
        fail. Exercise it from Portfolio. <button onClick={market.reload}>Refresh</button>
      </p>
      <Listings market={market} rows={puts} empty="No protection is for sale right now." />
    </section>
  );
}
