import type { BuiltTx } from "@meshsdk/core";
import { useEffect, useState } from "react";
import { collateral, fillFee, paymentKeyHashOf, type PositionUtxo, seriesId, strikePay } from "sworn-off-chain";

import { MIN_ORDER, QUOTE } from "../chain";
import { labelled } from "../cost";
import { amt, BASE, dayText, leftText, strikeUsd, usdFine } from "../format";
import { useTxTimes } from "../history";
import type { MarketListing } from "../market";
import { useAdaPrice } from "../price";
import { useShell } from "../shell/Shell";
import { Button, Stepper } from "../ui/controls";
import { liveState, useMinute } from "../ui/display";
import { Clock, Wallet } from "../ui/icons";
import { seriesLabel } from "../ui/Table";
import { Ticket } from "../ui/Ticket";
import { TxAction } from "../ui/Tx";
import { useWallet } from "../wallet";

// The Payoff ticket for buying from one listing (a Fill), on Market and
// Protect. The buyer pays the premium; the 10% fee comes out of the seller's
// side (fee model (b)). Every payment output must hold its min-UTxO, so small
// payments are topped up by the buyer: the minimum order (about 20 ADA of
// premium, unless buying the whole listing) keeps that small, and the review
// shows all of it before signing.

const assetName = (unit: string) => (unit === "lovelace" ? "ADA" : unit === QUOTE ? "tUSD" : "units");
const num = (n: bigint) => Number(n) / Number(BASE);

/** Fewest options whose premium reaches the minimum order (or the whole listing). */
function minUnits(l: MarketListing): bigint {
  const min = l.listing.priceAsset === "lovelace" ? MIN_ORDER.ada : MIN_ORDER.tusd;
  const n = (min + l.listing.pricePerUnit - 1n) / l.listing.pricePerUnit;
  return n < 1n ? 1n : n > l.units ? l.units : n;
}

export function BuyTicket({
  l,
  positions,
  onDone,
}: {
  l: MarketListing;
  positions: PositionUtxo[];
  onDone: () => void;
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
  const premium = units * l.listing.pricePerUnit;
  const feeBps = settings?.current.feeBps ?? 1000n;
  const fee = fillFee(premium, feeBps);
  const min = l.listing.priceAsset === "lovelace" ? MIN_ORDER.ada : MIN_ORDER.tusd;
  const all = units === l.units;
  const sizeAda = units * s.unitSize;
  const c = collateral(s);
  const backing = units * c.perToken;
  const state = liveState(s.expiry, now);
  const mine = address ? l.listing.seller === paymentKeyHashOf(address) : false;

  // Payoff at expiry in the premium's unit. Call: the right to buy at K;
  // put: the right to sell at K. Paid in ADA, the payout is valued at the
  // ADA price P; paid in tUSD, it is valued in dollars.
  const K = Number(s.strikeNum) / Number(s.strikeDen);
  const size = num(sizeAda);
  const prem = num(premium);
  const inAda = l.listing.priceAsset === "lovelace";
  const pl =
    s.kind === "call"
      ? inAda
        ? (p: number) => size * Math.max(0, 1 - K / p) - prem
        : (p: number) => size * Math.max(0, p - K) - prem
      : inAda
        ? (p: number) => (size * Math.max(0, K - p)) / p - prem
        : (p: number) => size * Math.max(0, K - p) - prem;
  const breakeven =
    s.kind === "call"
      ? inAda
        ? prem < size
          ? K / (1 - prem / size)
          : undefined
        : K + prem / size
      : inAda
        ? K / (1 + prem / size)
        : K - prem / size > 0
          ? K - prem / size
          : undefined;

  const reason = settings?.current.paused
    ? "Sworn is paused. Buying is off for now; exercising still works."
    : mine
      ? "This is your own listing. Cancel it from Portfolio instead."
      : state === "closed"
        ? `This series expired at ${dayText(s.expiry)}.`
        : premium < min && !all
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
      feeLine={`Seller pays the ${Number(feeBps) / 100}% fee. Each option settles ${amt(strikePay(s), "tUSD")} against ${amt(s.unitSize, "ADA", 0)}.`}
      inputsLocked={locked}
      inputs={
        <div>
          <Stepper label={`Options to buy, of ${l.units}`} value={units} onChange={setUnits} min={1n} max={l.units} />
          <div className="sw-hint">
            {amt(l.listing.pricePerUnit, asset)} each · {seriesLabel(s)}
          </div>
        </div>
      }
      action={
        !address || !contract ? (
          <Button variant="ink" size="xl" block onClick={openWallet}>
            <Wallet />
            Connect wallet
          </Button>
        ) : (
          <TxAction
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
