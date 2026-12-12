import type { BuiltTx } from "@meshsdk/core";
import { useState } from "react";
import { type OptionKind, type Series, collateral, strikePay, termsError } from "sworn-off-chain";

import { MIN_ORDER, QUOTE } from "../chain";
import { labelled } from "../cost";
import { parse6, parseStrike, show } from "../format";
import { seriesText } from "../SeriesText";
import { type Row, TxFlow } from "../TxFlow";
import { useWallet } from "../wallet";

// Earn (design §0): write options and list them for sale in ONE transaction.
// A covered call locks ADA, which stays staked to the writer's own stake key;
// a cash-secured put locks tUSD. Buyers pay the premium; the writer gets it
// minus the 10% protocol fee.

const inAWeek = () => {
  const d = new Date(Date.now() + 7 * 86_400_000);
  d.setMinutes(0, 0, 0);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
};

export function Earn() {
  const { contract, settings, address, hasStakeKey, balances } = useWallet();
  const [kind, setKind] = useState<OptionKind>("call");
  const [strike, setStrike] = useState("0.8");
  const [expiry, setExpiry] = useState(inAWeek());
  const [unitAda, setUnitAda] = useState("10");
  const [count, setCount] = useState("3");
  const [price, setPrice] = useState("10");
  const [priceIn, setPriceIn] = useState<"ada" | "tusd">("ada");

  const k = parseStrike(strike);
  const unitSize = parse6(unitAda);
  const n = /^\d+$/.test(count) ? BigInt(count) : 0n;
  const pricePer = parse6(price);
  const expiryMs = Date.parse(expiry);
  const series: Series | null =
    k && unitSize && Number.isFinite(expiryMs)
      ? { kind, underlying: "lovelace", quote: QUOTE, ...k, unitSize, expiry: BigInt(expiryMs) }
      : null;
  const c = series ? collateral(series) : null;
  const locked = c ? c.perToken * n : 0n;
  const listingTotal = pricePer ? pricePer * n : 0n;
  const feeBps = settings?.current.feeBps ?? 0n;
  const priceAsset = priceIn === "ada" ? "lovelace" : QUOTE;
  const priceName = priceIn === "ada" ? "ADA" : "tUSD";

  const reason = !address
    ? "Connect a wallet first."
    : settings?.current.paused
      ? "Sworn is paused: writing is off for now."
      : !hasStakeKey
        ? "Your wallet address has no stake key; Sworn keeps the collateral's stake with you, so use a wallet with one."
        : !series
          ? "Fill in the strike, expiry and size."
          : termsError(series)
            ? `Invalid terms: ${termsError(series)}.`
            : expiryMs < Date.now() + 10 * 60_000
              ? "Expiry must be at least 10 minutes from now."
              : n < 1n
                ? "Write at least 1 option."
                : !pricePer || pricePer <= 0n
                  ? "Set a premium per option."
                  : listingTotal < (priceIn === "ada" ? MIN_ORDER.ada : MIN_ORDER.tusd)
                    ? `List at least ${show(priceIn === "ada" ? MIN_ORDER.ada : MIN_ORDER.tusd)} ${priceName} of premium in total (the minimum order).`
                    : (balances.get(c!.unit) ?? 0n) < locked
                      ? `You need ${show(locked)} ${c!.unit === "lovelace" ? "ADA" : "tUSD"} to lock as collateral.`
                      : undefined;

  const details = (built: BuiltTx): Row[] => {
    const position = labelled(built, "position");
    const listing = labelled(built, "listing");
    return [
      ["Options written and listed", n.toString()],
      [
        "Collateral locked in your position",
        c!.unit === "lovelace"
          ? `${show(position.lovelace ?? 0n)} ADA (stays staked to your stake key)`
          : `${show(position[QUOTE] ?? 0n)} tUSD + ${show(position.lovelace ?? 0n)} ADA deposit (returned when the position ends)`,
      ],
      ["Listing deposit (returned when the listing closes)", `${show(listing.lovelace ?? 0n)} ADA`],
      ["If every option sells, you receive", `${show(listingTotal - (listingTotal * feeBps) / 10_000n)} ${priceName} (after the ${Number(feeBps) / 100}% fee)`],
    ];
  };

  return (
    <section>
      <h2>Earn</h2>
      <p>
        Get paid today for a promise: write options backed in full by your own collateral and list them for sale, in
        one transaction. No liquidation, no oracle; you can close unsold options any time.
      </p>
      <p>
        <label>
          <input type="radio" checked={kind === "call"} onChange={() => setKind("call")} /> Covered call: lock ADA,
          promise to sell it at the strike. Your ADA keeps staking.
        </label>
        <br />
        <label>
          <input type="radio" checked={kind === "put"} onChange={() => setKind("put")} /> Cash-secured put: lock tUSD,
          promise to buy ADA at the strike.
        </label>
      </p>
      <p>
        <label>
          Strike (tUSD per ADA): <input value={strike} onChange={(e) => setStrike(e.target.value)} size={8} />
        </label>
        <br />
        <label>
          Expiry: <input type="datetime-local" value={expiry} onChange={(e) => setExpiry(e.target.value)} />
        </label>
        <br />
        <label>
          ADA per option: <input value={unitAda} onChange={(e) => setUnitAda(e.target.value)} size={8} />
        </label>
        <br />
        <label>
          Options to write: <input value={count} onChange={(e) => setCount(e.target.value)} size={6} />
        </label>
        <br />
        <label>
          Premium per option: <input value={price} onChange={(e) => setPrice(e.target.value)} size={8} />{" "}
          <select value={priceIn} onChange={(e) => setPriceIn(e.target.value as "ada" | "tusd")}>
            <option value="ada">ADA</option>
            <option value="tusd">tUSD</option>
          </select>
        </label>
      </p>
      {series && !termsError(series) && (
        <p>
          {seriesText(series)}. Each option settles {show(strikePay(series))} tUSD against {show(series.unitSize)} ADA.
          You lock {show(locked)} {c!.unit === "lovelace" ? "ADA" : "tUSD"}.
        </p>
      )}
      <TxFlow
        label="Write and list"
        disabledReason={reason}
        build={() => contract!.writeAndList(series!, n, priceAsset, pricePer!)}
        details={details}
      />
    </section>
  );
}
