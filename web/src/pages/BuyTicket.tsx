import type { BuiltTx } from "@meshsdk/core";
import { useEffect, useState } from "react";
import { collateral, fillFee, paymentKeyHashOf, type PositionUtxo, seriesId, strikePay } from "sworn-off-chain";

import { assetName, DOLLARS } from "../chain";
import { labelled } from "../cost";
import { amt, BASE, dayText, leftText, shortAddr, shortAmount, strikeUsd, usdFine } from "../format";
import { useTxTimes } from "../history";
import { type MarketListing, payChoices } from "../market";
import { buyerPayoff, meetsMinOrder, minOrder, minUnits as minUnitsFor } from "../payoff";
import { useAdaPrice } from "../price";
import { useShell } from "../shell/Shell";
import { Button, Chips, Stepper } from "../ui/controls";
import { liveState, useMinute } from "../ui/display";
import { Clock, Plug } from "../ui/icons";
import { seriesLabel } from "../format";
import { Ticket } from "../ui/Ticket";
import { PriceNow } from "../ui/PriceNow";
import { TokenIcon } from "../ui/TokenIcon";
import { TxAction } from "../ui/Tx";
import { useWallet } from "../wallet";

// The Payoff ticket for buying from one listing (a Fill), on Market and
// Protect. The buyer pays the premium; the 10% fee comes out of the seller's
// side (fee model (b)). Every payment output must hold its min-UTxO, so small
// payments are topped up by the buyer: the minimum order (about 20 ADA of
// premium, unless buying the whole listing) keeps that small, and the review
// shows all of it before signing.

const num = (n: bigint) => Number(n) / Number(BASE);

const minUnits = (l: MarketListing) => minUnitsFor(l.listing.pricePerUnit, l.units, l.listing.priceAsset);

export function BuyTicket({
  l,
  positions,
  onDone,
  listings = [],
  onPick,
}: {
  l: MarketListing;
  positions: PositionUtxo[];
  onDone: () => void;
  /** Every live listing, to offer this same option priced in other tokens. */
  listings?: MarketListing[];
  /** Switch the ticket to another listing (Pay with). */
  onPick?: (l: MarketListing) => void;
}) {
  const { contract, settings, address, balances } = useWallet();
  const { openWallet } = useShell();
  const price = useAdaPrice();
  const now = useMinute();
  const [units, setUnits] = useState(() => minUnits(l));
  const [locked, setLocked] = useState(false);
  const listingKey = `${l.utxo.input.txHash}#${l.utxo.input.outputIndex}`;
  useEffect(() => setUnits(minUnits(l)), [listingKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const s = l.series!;
  const pos = positions.find((p) => seriesId(p.position.series) === seriesId(s));
  const times = useTxTimes(pos ? [pos.utxo.input.txHash] : []);
  const from = pos ? times.get(pos.utxo.input.txHash) : undefined;

  const asset = assetName(l.listing.priceAsset);
  // Pay with: this same option, one listing per token (the current one for
  // its own token, else the cheapest). A listing takes only its own token.
  const me = address ? paymentKeyHashOf(address) : undefined;
  const byToken = payChoices(l, listings, me);
  const payOptions = [...DOLLARS.map((d) => d.unit), "lovelace"].filter((u) => byToken.has(u));
  const premium = units * l.listing.pricePerUnit;
  const feeBps = settings?.current.feeBps ?? 1000n;
  const fee = fillFee(premium, feeBps);
  const min = minOrder(l.listing.priceAsset);
  const all = units === l.units;
  const sizeAda = units * s.unitSize;
  const c = collateral(s);
  const backing = units * c.perToken;
  const state = liveState(s.expiry, now);
  const mine = address ? l.listing.seller === paymentKeyHashOf(address) : false;

  // Payoff at expiry in the premium's unit. Call: the right to buy at K;
  // put: the right to sell at K. Paid in ADA, the payout is valued at the
  // ADA price P; paid in dollars, it is valued in dollars.
  const K = Number(s.strikeNum) / Number(s.strikeDen);
  const size = num(sizeAda);
  const prem = num(premium);
  const inAda = l.listing.priceAsset === "lovelace";
  const { pl, breakeven } = buyerPayoff(s.kind, inAda, size, prem, K);

  const reason = settings?.current.paused
    ? "Sworn is paused. Buying is off for now; exercising still works."
    : mine
      ? "This is your own listing. Cancel it from Portfolio instead."
      : state === "closed"
        ? `This series expired at ${dayText(s.expiry)}.`
        : !meetsMinOrder(units, l.listing.pricePerUnit, l.units, l.listing.priceAsset)
          ? `The minimum order is ${amt(min, asset, 0)} of premium, or the whole listing.`
          : (balances.get(l.listing.priceAsset) ?? 0n) < premium
            ? `Not enough ${asset}: this costs ${amt(premium, asset)} before deposits.`
            : undefined;

  const details = (built: BuiltTx) => {
    const seller = labelled(built, "seller");
    const feeOut = labelled(built, "fee");
    // A listing that sells out hands its own deposit back to the seller; that
    // comes from the listing, not from the buyer.
    const closingAda = all ? l.utxo.output.amount.filter((a) => a.unit === "lovelace").reduce((n, a) => n + BigInt(a.quantity), 0n) : 0n;
    const needed = (inAda ? premium : 0n) + closingAda;
    const topUp = (seller.lovelace ?? 0n) + (feeOut.lovelace ?? 0n) - needed;
    return [
      { label: "Options you receive", value: units.toString() },
      { label: "Premium you pay", value: amt(premium, asset) },
      { label: `of which the seller gets`, value: amt(premium - fee, asset) },
      { label: `of which the ${Number(feeBps) / 100}% fee`, value: amt(fee, asset) },
      { label: "Deposit top-up on the payments (you pay)", value: amt(topUp > 0n ? topUp : 0n, "ADA") },
    ];
  };

  const verb = s.kind === "call" ? "Buy" : "Sell";
  const sentence = (
    <>
      {verb} <b>{amt(sizeAda, "ADA", 0)}</b> for <b>{strikeUsd(s.strikeNum, s.strikeDen)}</b> each any time before{" "}
      <b>{dayText(s.expiry)}</b>. Costs <b>{amt(premium, asset)}</b>, the most you can lose.
    </>
  );

  return (
    <Ticket
      quoteName={assetName(s.quote)}
      kind={s.kind}
      status={
        state === "expiring"
          ? {
              tone: "live",
              text: (
                <>
                  <Clock size={12} />
                  Expires in {leftText(s.expiry, now).replace(" left", "")}
                </>
              ),
            }
          : state === "live"
            ? { tone: "live", text: "Live" }
            : { tone: "closed", text: "Expired" }
      }
      source={
        <>
          From the listing by <span className="sw-mono">{shortAddr(l.listing.sellerPayout)}</span> ·{" "}
          <b>
            {l.units.toString()} option{l.units === 1n ? "" : "s"} at {amt(l.listing.pricePerUnit, asset)}
          </b>
        </>
      }
      sentence={sentence}
      heroLabel="You pay"
      hero={{ value: premium, unit: asset }}
      terms={{ strike: strikeUsd(s.strikeNum, s.strikeDen), expiry: dayText(s.expiry), size: amt(sizeAda, "ADA", 0) }}
      expiry={{ from, at: s.expiry, state }}
      chart={{ pl, strike: K, now: price, breakeven, lossLabel: `Max loss ${amt(premium, asset)}`, unit: asset }}
      facts={[
        { label: "Most you can lose", value: amt(premium, asset) },
        { label: "Breakeven at expiry", value: breakeven ? usdFine(breakeven) : "None" },
        {
          label: "Backed by",
          value: `${amt(backing, assetName(c.unit), 0)} locked on-chain`,
        },
      ]}
      feeLine={`Seller pays the ${Number(feeBps) / 100}% fee. Each option settles ${amt(strikePay(s), assetName(s.quote))} against ${amt(s.unitSize, "ADA", 0)}.`}
      inputsLocked={locked}
      inputs={
        <div>
          <PriceNow compact />
          <div className="sw-paywith">
            <span className="sw-label">Pay with</span>
            <Chips
              label="Pay with"
              labelHidden
              grid={payOptions.length}
              value={l.listing.priceAsset}
              onChange={(u) => {
                const next = byToken.get(u);
                if (next && next !== l) onPick?.(next);
              }}
              options={payOptions.map((u) => ({
                value: u,
                label: (
                  <span className="sw-tokenlabel">
                    <TokenIcon unit={u} />
                    {assetName(u)}
                  </span>
                ),
                sub: `${amt(byToken.get(u)!.listing.pricePerUnit, "").trim()} each${
                  address ? ` · you hold ${shortAmount(balances.get(u) ?? 0n)}` : ""
                }`,
              }))}
            />
            {payOptions.length === 1 && (
              <div className="sw-hint">This option is for sale in {asset} only. Each listing takes its own token.</div>
            )}
          </div>
          <Stepper label={`Options to buy, of ${l.units}`} value={units} onChange={setUnits} min={1n} max={l.units} />
          <div className="sw-hint">
            {amt(l.listing.pricePerUnit, asset)} each · {seriesLabel(s)}
          </div>
        </div>
      }
      action={
        !address || !contract ? (
          <Button variant="ink" size="xl" block onClick={openWallet}>
            <Plug />
            Connect wallet
          </Button>
        ) : (
          <TxAction
            slot="buy"
            label={`Buy ${units} option${units === 1n ? "" : "s"}`}
            caption="Signed in your wallet. Fully backed on-chain, no oracle."
            disabledReason={reason}
            build={() => contract.fill(l, units)}
            details={details}
            onReviewing={setLocked}
            doneText={() =>
              `Bought. ${units} option${units === 1n ? " is" : "s are"} in your wallet, backed by ${amt(backing, assetName(c.unit), 0)} locked on-chain. Exercise from Portfolio any time before ${dayText(s.expiry)}.`
            }
            onDone={onDone}
          />
        )
      }
    />
  );
}
