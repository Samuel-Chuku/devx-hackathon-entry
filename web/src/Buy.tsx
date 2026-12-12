import type { BuiltTx } from "@meshsdk/core";
import { useState } from "react";
import { fillFee } from "sworn-off-chain";

import { MIN_ORDER, QUOTE } from "./chain";
import { labelled } from "./cost";
import { show } from "./format";
import type { MarketListing } from "./market";
import { type Row, TxFlow } from "./TxFlow";
import { useWallet } from "./wallet";

// Buy options from one listing (a Fill). The 10% protocol fee comes out of the
// seller's side of the premium (fee model (b)). Every payment output must hold
// its min-UTxO, so small payments are topped up by the buyer: the minimum
// order (design §2.4) keeps that small, and the review shows all of it.

export function Buy({ l, onDone }: { l: MarketListing; onDone: () => void }) {
  const { contract, settings, address } = useWallet();
  const [unitsText, setUnitsText] = useState("1");
  const units = /^\d+$/.test(unitsText) ? BigInt(unitsText) : 0n;
  const isAda = l.listing.priceAsset === "lovelace";
  const asset = isAda ? "ADA" : l.listing.priceAsset === QUOTE ? "tUSD" : "units";
  const premium = units * l.listing.pricePerUnit;
  const feeBps = settings?.current.feeBps ?? 0n;
  const fee = fillFee(premium, feeBps);
  const min = isAda ? MIN_ORDER.ada : MIN_ORDER.tusd;
  const all = units === l.units;

  const reason = !address
    ? "Connect a wallet first."
    : settings?.current.paused
      ? "Sworn is paused: buying is off for now (exercising and reclaiming still work)."
      : l.series && BigInt(Date.now()) >= l.series.expiry
        ? "This series has expired."
        : units < 1n || units > l.units
          ? `Choose 1 to ${l.units}.`
          : premium < min && !all
            ? `Minimum order is ${show(min)} ${asset} of premium (or the whole listing).`
            : undefined;

  const details = (built: BuiltTx): Row[] => {
    const seller = labelled(built, "seller");
    const feeOut = labelled(built, "fee");
    // A listing that sells out hands its own min-ADA back to the seller; that
    // comes from the listing, not from the buyer.
    const closingAda = all ? lovelaceOf(l) : 0n;
    const needed = isAda ? premium + closingAda : closingAda;
    const topUp = (seller.lovelace ?? 0n) + (feeOut.lovelace ?? 0n) - needed;
    return [
      ["Options you receive", units.toString()],
      ["Premium you pay", `${show(premium)} ${asset}`],
      [`of which the protocol fee (${Number(feeBps) / 100}%)`, `${show(fee)} ${asset}`],
      ["of which the seller gets", `${show(premium - fee)} ${asset}`],
      ["Min-UTxO top-up of the payment outputs (you pay)", `${show(topUp > 0n ? topUp : 0n)} ADA`],
    ];
  };

  return (
    <div>
      <label>
        Options to buy (of {l.units.toString()}):{" "}
        <input value={unitsText} onChange={(e) => setUnitsText(e.target.value)} size={6} />
      </label>{" "}
      Premium {show(premium)} {asset}
      <TxFlow
        label="Buy"
        disabledReason={reason}
        build={() => contract!.fill(l, units)}
        details={details}
        onDone={onDone}
      />
    </div>
  );
}

function lovelaceOf(l: MarketListing): bigint {
  return l.utxo.output.amount
    .filter((a) => a.unit === "lovelace")
    .reduce((n, a) => n + BigInt(a.quantity), 0n);
}
