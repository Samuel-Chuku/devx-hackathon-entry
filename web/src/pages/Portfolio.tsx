import { useEffect, useState } from "react";
import { type PositionUtxo, type Series, collateral, delivery, paymentKeyHashOf, seriesId } from "sworn-off-chain";

import { MIN_ORDER, QUOTE, read } from "../chain";
import { parse6, show } from "../format";
import { type Market, useMarket } from "../market";
import { seriesText } from "../SeriesText";
import { TxFlow } from "../TxFlow";
import { useWallet } from "../wallet";

// Portfolio: the options you hold (exercise or resell), the positions you
// wrote (close with your own tokens, reclaim after expiry) and your listings
// (cancel). Exercise, Close, Reclaim and Cancel work even while Sworn is
// paused: a pause can never freeze anyone's funds (design §2.5).

const assetName = (unit: string) => (unit === "lovelace" ? "ADA" : unit === QUOTE ? "tUSD" : unit.slice(0, 10));

export function Portfolio() {
  const { contract, address, balances } = useWallet();
  const market = useMarket();
  const [held, setHeld] = useState<Map<string, bigint>>(new Map());
  const [error, setError] = useState<string>();

  useEffect(() => {
    if (!contract) return;
    read(() => contract.optionsHeld())
      .then(setHeld)
      .catch((e: Error) => setError(e.message));
  }, [contract, balances, market.listings]);

  if (!address || !contract) return <section><h2>Portfolio</h2><p>Connect a wallet to see your options and positions.</p></section>;
  if (market.error || error) {
    return (
      <section>
        <h2>Portfolio</h2>
        <p>
          {market.error ?? error} <button onClick={market.reload}>Retry</button>
        </p>
      </section>
    );
  }
  const me = paymentKeyHashOf(address);
  const myPositions = market.positions.filter((p) => p.position.writer === me);
  const myListings = market.listings.filter((l) => l.listing.seller === me);

  return (
    <section>
      <h2>Portfolio</h2>
      <p>
        <button onClick={market.reload}>Refresh</button>
      </p>

      <h3>Options you hold</h3>
      {held.size === 0 ? (
        <p>None. Buy some on Market or Protect.</p>
      ) : (
        [...held].map(([id, n]) => {
          const s = market.series.get(id);
          return s ? <Held key={id} series={s} held={n} market={market} /> : <p key={id}>{n.toString()} × series {id.slice(0, 12)}… (no live position)</p>;
        })
      )}

      <h3>Positions you wrote</h3>
      {myPositions.length === 0 ? (
        <p>None. Write options on Earn.</p>
      ) : (
        myPositions.map((p) => (
          <MyPosition key={`${p.utxo.input.txHash}#${p.utxo.input.outputIndex}`} p={p} held={held.get(seriesId(p.position.series)) ?? 0n} market={market} />
        ))
      )}

      <h3>Your listings</h3>
      {myListings.length === 0 ? (
        <p>None.</p>
      ) : (
        myListings.map((l) => (
          <fieldset key={`${l.utxo.input.txHash}#${l.utxo.input.outputIndex}`}>
            <p>
              {l.units.toString()} × {l.series ? seriesText(l.series) : "option"} at {show(l.listing.pricePerUnit)} {assetName(l.listing.priceAsset)} each
            </p>
            <TxFlow label="Cancel listing (options come back to you)" build={() => contract.cancel(l)} onDone={market.reload} />
          </fieldset>
        ))
      )}
    </section>
  );
}

function Held({ series, held, market }: { series: Series; held: bigint; market: Market }) {
  const { contract } = useWallet();
  const [k, setK] = useState("1");
  const [price, setPrice] = useState("10");
  const [priceIn, setPriceIn] = useState<"ada" | "tusd">("ada");
  const units = /^\d+$/.test(k) ? BigInt(k) : 0n;
  const d = delivery(series);
  const c = collateral(series);
  const expired = BigInt(Date.now()) >= series.expiry;
  const pricePer = parse6(price);
  const minOrder = priceIn === "ada" ? MIN_ORDER.ada : MIN_ORDER.tusd;

  const exerciseReason = expired
    ? "Expired: these options can no longer be exercised."
    : units < 1n || units > held
      ? `Choose 1 to ${held}.`
      : undefined;
  const listReason =
    units < 1n || units > held
      ? `Choose 1 to ${held}.`
      : !pricePer || pricePer * units < minOrder
        ? `List at least ${show(minOrder)} ${priceIn === "ada" ? "ADA" : "tUSD"} of premium in total.`
        : expired
          ? "Expired."
          : undefined;

  return (
    <fieldset>
      <p>
        {held.toString()} × {seriesText(series)}
      </p>
      <label>
        Options: <input value={k} onChange={(e) => setK(e.target.value)} size={6} />
      </label>
      <p>
        Exercising {units.toString()}: you deliver {show(units * d.perToken)} {assetName(d.unit)} and receive{" "}
        {show(units * c.perToken)} {assetName(c.unit)}.
      </p>
      <TxFlow
        label="Exercise"
        disabledReason={exerciseReason}
        build={async () => {
          const pos = await contract!.positionFor(series, units);
          if (!pos) throw new Error("No position of this series has that many options outstanding; try fewer.");
          return contract!.exercise(pos, units);
        }}
        details={() => [
          ["You deliver to the writer", `${show(units * d.perToken)} ${assetName(d.unit)}`],
          ["You receive from the locked collateral", `${show(units * c.perToken)} ${assetName(c.unit)}`],
          ["Options burned", units.toString()],
        ]}
        onDone={market.reload}
      />
      <p>
        Or resell them: premium each <input value={price} onChange={(e) => setPrice(e.target.value)} size={8} />{" "}
        <select value={priceIn} onChange={(e) => setPriceIn(e.target.value as "ada" | "tusd")}>
          <option value="ada">ADA</option>
          <option value="tusd">tUSD</option>
        </select>
      </p>
      <TxFlow
        label="List for sale"
        disabledReason={listReason}
        build={() => contract!.list(contract!.optionUnit(series), units, priceIn === "ada" ? "lovelace" : QUOTE, pricePer!)}
        onDone={market.reload}
      />
    </fieldset>
  );
}

function MyPosition({ p, held, market }: { p: PositionUtxo; held: bigint; market: Market }) {
  const { contract } = useWallet();
  const { series, outstanding } = p.position;
  const c = collateral(series);
  const [k, setK] = useState("1");
  const units = /^\d+$/.test(k) ? BigInt(k) : 0n;
  const expired = BigInt(Date.now()) >= series.expiry;
  const max = held < outstanding ? held : outstanding;

  return (
    <fieldset>
      <p>
        {seriesText(series)}: {outstanding.toString()} outstanding, {show(outstanding * c.perToken)} {assetName(c.unit)}{" "}
        locked.
      </p>
      {outstanding === 0n || expired ? (
        <TxFlow
          label="Reclaim collateral"
          build={() => contract!.reclaim([p])}
          details={() => [["Collateral returned to you", `${show(outstanding * c.perToken)} ${assetName(c.unit)} + the position's deposit`]]}
          onDone={market.reload}
        />
      ) : (
        <>
          <p>
            Reclaim opens at expiry. To unlock collateral sooner, close with options you hold ({held.toString()} held):{" "}
            <input value={k} onChange={(e) => setK(e.target.value)} size={6} />
          </p>
          <TxFlow
            label="Close (burn your options, release their collateral)"
            disabledReason={max === 0n ? "You hold none of this series (cancel your listing to get them back)." : units < 1n || units > max ? `Choose 1 to ${max}.` : undefined}
            build={() => contract!.close(p, units)}
            details={() => [
              ["Options burned", units.toString()],
              ["Collateral released to you", `${show(units * c.perToken)} ${assetName(c.unit)}`],
            ]}
            onDone={market.reload}
          />
        </>
      )}
    </fieldset>
  );
}
