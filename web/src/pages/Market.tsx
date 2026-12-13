import "./pages.css";

import { useMemo, useState } from "react";
import { paymentKeyHashOf } from "sworn-off-chain";

import { usd } from "../format";
import { useMarket } from "../market";
import { useAdaPrice } from "../price";
import { PageHead } from "../shell/Shell";
import { Button } from "../ui/controls";
import { Empty, KpiStrip, LoadingNum, Notice } from "../ui/display";
import { Illustration } from "../ui/Illustration";
import { useWallet } from "../wallet";
import { BuyTicket } from "./BuyTicket";
import { groupListings, ListingsBoard, listingKey } from "./ListingsBoard";

// Market: every live listing, calls and puts, grouped by series. Choosing a
// listing opens it in the Payoff ticket on the right, where it is bought.

export function Market() {
  const { settings, address } = useWallet();
  const market = useMarket();
  const price = useAdaPrice();
  const [selected, setSelected] = useState<string>();
  const now = BigInt(Date.now());

  const groups = useMemo(() => groupListings(market.listings, now), [market.listings]); // eslint-disable-line react-hooks/exhaustive-deps
  const live = groups.flat();
  // The ticket shows the chosen listing, or the cheapest of the soonest series.
  // By default the cheapest listing of the soonest series that is not the wallet's own.
  const me = address ? paymentKeyHashOf(address) : undefined;
  const current = live.find((l) => listingKey(l) === selected) ?? live.find((l) => l.listing.seller !== me) ?? live[0];
  const openInterest = market.positions
    .filter((p) => p.position.series.expiry > now)
    .reduce((n, p) => n + p.position.outstanding, 0n);
  const feeBps = settings?.current.feeBps ?? 1000n;

  const head = (
    <PageHead
      title="Buy options from writers"
      sub="Every option here is backed in full by collateral already locked on-chain, so it cannot default. The seller pays the fee."
    />
  );
  const kpis = (
    <KpiStrip
      items={[
        { label: "Open interest", value: market.loading ? <LoadingNum /> : `${openInterest} options` },
        { label: "Listings", value: market.loading ? <LoadingNum /> : live.length.toString() },
        { label: "ADA price", value: price ? usd(price) : "Unavailable" },
        { label: "Fee, paid by sellers", value: `${Number(feeBps) / 100}%` },
      ]}
    />
  );
  const error = market.error && (
    <Notice>
      {market.error}{" "}
      <Button size="sm" onClick={() => void market.reload()}>
        Try again
      </Button>
    </Notice>
  );

  if (!market.loading && !market.error && live.length === 0) {
    return (
      <div className="sw-col">
        {head}
        {kpis}
        <Empty
          art={<Illustration name="empty" width={160} height={120} />}
          title="No listings yet."
          body="Write one on Earn and you'll be the first seller."
          action={
            <a className="sw-btn sw-btn--ink sw-btn--lg" href="#earn">
              Write a call
            </a>
          }
        />
      </div>
    );
  }

  return (
    <div className="sw-tradegrid">
      <div className="sw-col">
        {head}
        {error}
        {kpis}
        <ListingsBoard
          title="Listings"
          listings={market.listings}
          loading={market.loading}
          selected={current ? listingKey(current) : undefined}
          onSelect={(l) => setSelected(listingKey(l))}
          empty="No live listings right now."
        />
      </div>
      {current && <BuyTicket
          key={listingKey(current)}
          l={current}
          positions={market.positions}
          onDone={() => void market.reload()}
          listings={market.listings}
          onPick={(l) => setSelected(listingKey(l))}
        />}
    </div>
  );
}
