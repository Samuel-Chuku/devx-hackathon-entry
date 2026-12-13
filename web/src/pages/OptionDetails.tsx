import { collateral, delivery, type PositionUtxo, type Series, seriesId, strikePay } from "sworn-off-chain";

import { assetName } from "../chain";
import { amt, relText, strikeUsd, usdFine } from "../format";
import { useAdaPrice } from "../price";
import { Pill } from "../ui/controls";
import { ExpiryMini, liveState, useMinute } from "../ui/display";
import { ArrowUpRight, ChevronRight } from "../ui/icons";
import { TokenIcon } from "../ui/TokenIcon";

// The details of one option series, opened from a Portfolio row, built to be
// read at a glance: four tiles (strike, size, settles in, expiry), one
// exercise drawn as coins moving, a verdict pill for "worth exercising now",
// and links. Past events (Exercised, Closed) show what happened instead of the
// verdict. Display only.

export function OptionDetails({
  s,
  held,
  positions,
  policyId,
  as,
  past,
}: {
  s: Series;
  held?: bigint;
  positions: PositionUtxo[];
  policyId: string;
  /** Who is looking: a holder (Your options) or the writer (Your promises). */
  as: "holder" | "writer";
  /** A past event (Exercised, Closed tabs): what happened, in one sentence. */
  past?: string;
}) {
  const price = useAdaPrice();
  const now = useMinute();
  const call = s.kind === "call";
  const quote = assetName(s.quote);
  const d = delivery(s);
  const c = collateral(s);
  const K = Number(s.strikeNum) / Number(s.strikeDen);
  const sizeAda = Number(s.unitSize) / 1e6;
  const id = seriesId(s);
  const ofSeries = positions.filter((p) => seriesId(p.position.series) === id);
  const outstanding = ofSeries.reduce((n, p) => n + p.position.outstanding, 0n);
  const lockedNow = outstanding * c.perToken;
  const state = liveState(s.expiry, now);

  // Exercising one option: what goes out, what comes in (from the holder's side).
  const out = call ? { unit: s.quote, n: d.perToken } : { unit: "lovelace", n: d.perToken };
  const into = call ? { unit: "lovelace", n: c.perToken } : { unit: s.quote, n: strikePay(s) };

  // Worth exercising now: a call pays K for ADA worth P; a put gets K for ADA worth P.
  const gain = price === undefined ? undefined : (call ? price - K : K - price) * sizeAda;

  return (
    <div className={`sw-od sw-od--${s.kind}`}>
      {past && (
        <div className="sw-od__past">
          <Pill tone="exercised">Done</Pill>
          <span>{past}</span>
        </div>
      )}

      <div className="sw-od__tiles">
        <div className="sw-od__tile sw-od__tile--tint">
          <span className="sw-od__label">{call ? "Call · right to buy at" : "Put · right to sell at"}</span>
          <span className="sw-od__value">{strikeUsd(s.strikeNum, s.strikeDen)}</span>
          <span className="sw-od__sub">per ADA</span>
        </div>
        <div className="sw-od__tile">
          <span className="sw-od__label">Each option covers</span>
          <span className="sw-od__value sw-od__value--token">
            <TokenIcon unit="lovelace" size={20} />
            {amt(s.unitSize, "ADA", 0)}
          </span>
          <span className="sw-od__sub">
            {held !== undefined && as === "holder" ? `You hold ${held} · ${amt(held * s.unitSize, "ADA", 0)}` : `${outstanding} outstanding`}
          </span>
        </div>
        <div className="sw-od__tile">
          <span className="sw-od__label">Settles in</span>
          <span className="sw-od__value sw-od__value--token">
            <TokenIcon unit={s.quote} size={20} />
            {quote}
          </span>
          <span className="sw-od__sub">{quote === "tUSDM" ? "Moneta's test USDM" : "Sworn's test dollar"}</span>
        </div>
        <div className="sw-od__tile">
          <span className="sw-od__label">Expires</span>
          <span className="sw-od__value">
            {new Date(Number(s.expiry)).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}
          </span>
          <ExpiryMini expiry={s.expiry} state={state} text={relText(Number(s.expiry))} />
        </div>
      </div>

      <div className="sw-od__flow" aria-label="Exercising one option">
        <span className="sw-od__flowlabel">Exercising one</span>
        <span className="sw-od__coin sw-od__coin--out">
          <TokenIcon unit={out.unit} size={22} />
          <span>
            <b>{amt(out.n, assetName(out.unit))}</b>
            <small>you hand over</small>
          </span>
        </span>
        <ChevronRight size={20} className="sw-od__arrow" />
        <span className="sw-od__coin sw-od__coin--in">
          <TokenIcon unit={into.unit} size={22} />
          <span>
            <b>{amt(into.n, assetName(into.unit))}</b>
            <small>you receive</small>
          </span>
        </span>
        {!past && (
          <span
            className={`sw-od__verdict${gain === undefined ? "" : gain > 0 ? " sw-od__verdict--up" : " sw-od__verdict--down"}`}
            title={price !== undefined ? `At today's ${usdFine(price)}` : undefined}
          >
            {gain === undefined
              ? "No live price"
              : gain > 0
                ? `▲ Worth exercising: ~$${gain.toFixed(2)} each`
                : `▼ Not worth it at ${usdFine(price!)}`}
          </span>
        )}
      </div>

      <div className="sw-od__foot">
        {!past && (
          <span className="sw-od__backed">
            <img src="/brand/logo-mark.svg" alt="" width={16} height={16} />
            Backed by <b>{amt(lockedNow, assetName(c.unit))}</b> locked on-chain
            {as === "writer" ? " · reclaim what is left after expiry" : ""}
          </span>
        )}
        <span className="sw-od__links">
          <a className="sw-btn sw-btn--ghost sw-btn--sm" href={`https://preprod.cardanoscan.io/token/${policyId}${id}`} target="_blank" rel="noreferrer">
            Option token <ArrowUpRight size={14} />
          </a>
          {ofSeries[0] && (
            <a
              className="sw-btn sw-btn--ghost sw-btn--sm"
              href={`https://preprod.cardanoscan.io/transaction/${ofSeries[0].utxo.input.txHash}`}
              target="_blank"
              rel="noreferrer"
            >
              Locked collateral <ArrowUpRight size={14} />
            </a>
          )}
        </span>
      </div>
    </div>
  );
}
