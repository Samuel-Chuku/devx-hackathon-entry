import "./pages.css";

import { useMemo } from "react";

import { amt, usd } from "../format";
import { useMarket } from "../market";
import { useMine } from "../mine";
import { useAdaPrice } from "../price";
import { PageHead } from "../shell/Shell";
import { ChoiceCards } from "../ui/cards";
import { Card, KpiStrip, LoadingNum } from "../ui/display";
import { useWallet } from "../wallet";
import { MyStats } from "./MyStats";
import { WriteTicket } from "./WriteTicket";

// Earn (design §0): write covered calls and list them for sale, in ONE
// transaction. The ADA is locked in a Position at the writer's own stake key,
// so it keeps staking. Buyers pay the premium to the writer, less the 10% fee.

export function Earn() {
  const { settings } = useWallet();
  const market = useMarket();
  const mine = useMine(market);
  const price = useAdaPrice();
  const feeBps = settings?.current.feeBps ?? 1000n;

  const kpis = useMemo(() => {
    const now = BigInt(Date.now());
    const calls = market.positions.filter((p) => p.position.series.kind === "call" && p.position.series.expiry > now);
    const lockedAda = calls.reduce((s, p) => s + p.position.outstanding * p.position.series.unitSize, 0n);
    const listings = market.listings.filter((l) => l.series?.kind === "call" && l.series.expiry > now).length;
    return { lockedAda, listings };
  }, [market.positions, market.listings]);

  return (
    <div className="sw-tradegrid">
      <div className="sw-col">
        <PageHead
          title="Get paid on ADA you hold"
          sub="Write a covered call: lock ADA, list options on it, and collect the premium as they sell. Your ADA keeps staking the whole time."
        />
        <ChoiceCards selected="earn" />
        <MyStats mine={mine} />
        <KpiStrip
          items={[
            { label: "ADA locked in calls", value: market.loading ? <LoadingNum /> : amt(kpis.lockedAda, "ADA", 0) },
            { label: "Call listings", value: market.loading ? <LoadingNum /> : kpis.listings.toString() },
            { label: "ADA price", value: price ? usd(price) : "Unavailable" },
            { label: "Fee, of premium", value: `${Number(feeBps) / 100}%` },
          ]}
        />
        <Card title="How a covered call works">
          <ol className="sw-steps">
            <li>
              <span className="sw-steps__n">1</span>
              <div>
                <div className="sw-steps__t">Lock and list</div>
                <div className="sw-steps__b">
                  Your ADA moves into a position at your own stake key, so it keeps earning staking rewards. The
                  options go on sale in the same transaction.
                </div>
              </div>
            </li>
            <li>
              <span className="sw-steps__n">2</span>
              <div>
                <div className="sw-steps__t">Get paid as they sell</div>
                <div className="sw-steps__b">
                  Each buyer pays the premium straight to your wallet, less the {Number(feeBps) / 100}% fee. Unsold
                  options can be cancelled any time.
                </div>
              </div>
            </li>
            <li>
              <span className="sw-steps__n">3</span>
              <div>
                <div className="sw-steps__t">At expiry</div>
                <div className="sw-steps__b">
                  If ADA is above the strike, holders may buy your ADA at the strike and you are paid in dollars (tUSDM or tUSD, your choice).
                  Whatever is not exercised, you reclaim from Portfolio.
                </div>
              </div>
            </li>
          </ol>
        </Card>
      </div>

      <WriteTicket kind="call" price={price} onDone={mine?.reload ?? (() => void market.reload())} />
    </div>
  );
}
