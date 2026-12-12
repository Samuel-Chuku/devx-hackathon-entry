import { useMarket } from "../market";
import { Listings } from "./Listings";

// Market: every listing, calls and puts, live series first.
export function Market() {
  const market = useMarket();
  const now = BigInt(Date.now());
  const rows = [...market.listings].sort((a, b) => {
    const live = (x: typeof a) => (x.series && x.series.expiry > now ? 0 : 1);
    return live(a) - live(b) || Number((a.series?.expiry ?? 0n) - (b.series?.expiry ?? 0n));
  });
  return (
    <section>
      <h2>Market</h2>
      <p>
        Every Sworn option for sale. Each is backed in full by collateral locked on-chain: it cannot default. A 10%
        protocol fee comes out of the seller's side of the premium.{" "}
        <button onClick={market.reload}>Refresh</button>
      </p>
      <Listings market={market} rows={rows} empty="No options are listed right now. Write some on Earn." />
    </section>
  );
}
