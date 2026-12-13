import "./pages.css";

import { useMemo, useState } from "react";
import { paymentKeyHashOf } from "sworn-off-chain";

import { allowedDollars, type Dollars, dollarsText } from "../chain";
import { amt, usd } from "../format";
import { useMarket } from "../market";
import { useMine } from "../mine";
import { useAdaPrice } from "../price";
import { PageHead, useShell } from "../shell/Shell";
import { ChoiceCards } from "../ui/cards";
import { Button, Segmented } from "../ui/controls";
import { Card, Empty, KpiStrip, LoadingNum, Notice } from "../ui/display";
import { BadgeDollarSign } from "../ui/icons";
import { Illustration } from "../ui/Illustration";
import { useWallet } from "../wallet";
import { BuyTicket } from "./BuyTicket";
import { groupListings, ListingsBoard, listingKey } from "./ListingsBoard";
import { MyStats } from "./MyStats";
import { WriteTicket } from "./WriteTicket";

// Protect (design §0): insure ADA below a price until a date, for a premium
// known upfront: buy a put that a dollar holder (tUSDM or tUSD) has written.
// The dollars are already locked on-chain, so the payout cannot fail. Or, as
// that dollar holder, write a cash-secured put and get paid for it.

type Mode = "buy" | "write";

export function Protect() {
  const { settings, address, balances } = useWallet();
  const { openFaucet } = useShell();
  const market = useMarket();
  const mine = useMine(market);
  const price = useAdaPrice();
  const [mode, setMode] = useState<Mode>("buy");
  const [selected, setSelected] = useState<string>();
  const feeBps = settings?.current.feeBps ?? 1000n;
  const now = BigInt(Date.now());

  const puts = useMemo(() => groupListings(market.listings, now, "put").flat(), [market.listings]); // eslint-disable-line react-hooks/exhaustive-deps
  // By default the cheapest put that is not the wallet's own.
  const me = address ? paymentKeyHashOf(address) : undefined;
  const current = puts.find((l) => listingKey(l) === selected) ?? puts.find((l) => l.listing.seller !== me) ?? puts[0];
  const kpis = useMemo(() => {
    const live = market.positions.filter((p) => p.position.series.kind === "put" && p.position.series.expiry > now);
    const lockedDollars: Dollars = {};
    for (const p of live) {
      const s = p.position.series;
      lockedDollars[s.quote] = (lockedDollars[s.quote] ?? 0n) + (p.position.outstanding * s.unitSize * s.strikeNum) / s.strikeDen;
    }
    return { lockedDollars };
  }, [market.positions]); // eslint-disable-line react-hooks/exhaustive-deps
  const reload = mine?.reload ?? (() => void market.reload());
  const dollars = allowedDollars(settings?.current.quoteAssets);
  const noTusd = address && dollars.every((d) => (balances.get(d.unit) ?? 0n) === 0n);

  const left = (
    <div className="sw-col">
      <PageHead
        title={mode === "buy" ? "Cap your downside" : "Get paid to back a put"}
        sub={
          mode === "buy"
            ? "Buy the right to sell your ADA at a set price until a date. You pay once, upfront, and that is the most you can lose."
            : "Lock dollars (tUSDM or tUSD) and promise to buy ADA at the strike if it falls. Buyers pay you the premium as they buy."
        }
        right={
          <Segmented
            label="Protect"
            value={mode}
            onChange={setMode}
            options={[
              { value: "buy", label: "Buy protection" },
              { value: "write", label: "Write a put" },
            ]}
          />
        }
      />
      <ChoiceCards selected="protect" />
      <MyStats mine={mine} />
      {market.error && (
        <Notice>
          {market.error}{" "}
          <Button size="sm" onClick={() => void market.reload()}>
            Try again
          </Button>
        </Notice>
      )}
      <KpiStrip
        items={[
          { label: "Dollars locked in puts", value: market.loading ? <LoadingNum /> : dollarsText(kpis.lockedDollars, 0) || "0" },
          { label: "Put listings", value: market.loading ? <LoadingNum /> : puts.length.toString() },
          { label: "ADA price", value: price ? usd(price) : "Unavailable" },
          { label: "Fee, paid by sellers", value: `${Number(feeBps) / 100}%` },
        ]}
      />
      {mode === "buy" ? (
        !market.loading && puts.length === 0 ? (
          <Empty
            art={<Illustration name="empty" width={160} height={120} />}
            title="No protection for sale right now."
            body="Puts appear here when dollar holders write them. Write one yourself and you'll be the first seller."
            action={
              <Button variant="ink" size="lg" onClick={() => setMode("write")}>
                Write a put
              </Button>
            }
          />
        ) : (
          <ListingsBoard
            title="Protection for sale"
            listings={market.listings.filter((l) => l.series?.kind === "put")}
            loading={market.loading}
            kinds={false}
            selected={current ? listingKey(current) : undefined}
            onSelect={(l) => setSelected(listingKey(l))}
            empty="No protection for sale right now."
          />
        )
      ) : noTusd ? (
        <Empty
          art={<Illustration name="faucet" width={160} height={120} />}
          title="You need test dollars to back a put."
          body="A put locks dollars at the strike. Get tUSDM, Moneta's test USDM, or 1,000 of Sworn's own test dollars (tUSD)."
          action={
            <div className="sw-pair">
              {dollars.some((d) => d.name === "tUSDM") && (
                <a className="sw-btn sw-btn--ink sw-btn--lg" href="https://tusdm.moneta.global/" target="_blank" rel="noreferrer">
                  <BadgeDollarSign />
                  Get tUSDM from Moneta
                </a>
              )}
              <Button variant="white" size="lg" onClick={openFaucet}>
                Get test dollars
              </Button>
            </div>
          }
        />
      ) : null}
      <Card title={mode === "buy" ? "How protection works" : "How a cash-secured put works"}>
        <ol className="sw-steps">
          {(mode === "buy"
            ? [
                ["Pick a strike and a date", "Each put lets you sell its ADA at the strike, whatever the market price, until it expires."],
                ["Pay once", `The premium is the most you can lose. The ${Number(feeBps) / 100}% fee comes out of the seller's side.`],
                ["If ADA falls below the strike", "Exercise from Portfolio: you deliver the ADA and receive the dollars already locked on-chain. The payout cannot fail."],
              ]
            : [
                ["Lock and list", "The dollars to buy the ADA at the strike are locked in a position at your own stake key, and the options go on sale in the same transaction."],
                ["Get paid as they sell", `Each buyer pays the premium straight to your wallet, less the ${Number(feeBps) / 100}% fee.`],
                ["At expiry", "If ADA is below the strike, holders may sell you their ADA at the strike. Whatever is not exercised, you reclaim from Portfolio."],
              ]
          ).map(([t, b], i) => (
            <li key={t}>
              <span className="sw-steps__n">{i + 1}</span>
              <div>
                <div className="sw-steps__t">{t}</div>
                <div className="sw-steps__b">{b}</div>
              </div>
            </li>
          ))}
        </ol>
      </Card>
    </div>
  );

  // No puts for sale: no ticket, so the page takes the full width.
  if (mode === "buy" && !current) return left;
  return (
    <div className="sw-tradegrid">
      {left}
      {mode === "write" ? (
        <WriteTicket kind="put" price={price} onDone={reload} />
      ) : (
        <BuyTicket
          key={listingKey(current!)}
          l={current!}
          positions={market.positions}
          onDone={reload}
          listings={market.listings}
          onPick={(l) => setSelected(listingKey(l))}
        />
      )}
    </div>
  );
}
