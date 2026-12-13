import { collateral, delivery, type PositionUtxo, type Series, seriesId, strikePay } from "sworn-off-chain";

import { assetName } from "../chain";
import { amt, dayText, relText, strikeUsd, usdFine } from "../format";
import { useAdaPrice } from "../price";
import { ArrowUpRight } from "../ui/icons";

// The details of one option series, opened from a Portfolio row: the terms in
// full, what one exercise moves, whether it is worth exercising at today's
// price, what backs it, and links. Display only.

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
  /** A past event (Exercised, Closed tabs): what happened, in one sentence; live-only rows are left out. */
  past?: string;
}) {
  const price = useAdaPrice();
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

  // Worth exercising now: a call pays K for ADA worth P; a put gets K for ADA worth P.
  const gain = price === undefined ? undefined : (call ? price - K : K - price) * sizeAda;
  const worth =
    price === undefined
      ? "No live price right now."
      : gain! > 0
        ? `Yes, at today's ${usdFine(price)}: each option is worth about $${gain!.toFixed(2)} if exercised now.`
        : `Not at today's ${usdFine(price)}: ${call ? "buying" : "selling"} at the strike would be worse than the market.`;

  const rows: [string, string][] = [
    ["What it is", call ? `A call: the right to buy ADA at ${strikeUsd(s.strikeNum, s.strikeDen)}` : `A put: the right to sell ADA at ${strikeUsd(s.strikeNum, s.strikeDen)}`],
    ["Settles in", quote],
    ["Each option covers", amt(s.unitSize, "ADA", 0)],
    [
      "Exercising one",
      call
        ? `You pay ${amt(d.perToken, quote)} and receive ${amt(c.perToken, "ADA")}`
        : `You hand over ${amt(d.perToken, "ADA")} and receive ${amt(strikePay(s), quote)}`,
    ],
    ["Expires", `${new Date(Number(s.expiry)).toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" })} (${relText(Number(s.expiry))})`],
    ["Worth exercising now?", worth],
    ["Backed by", `${amt(lockedNow, assetName(c.unit))} locked on-chain, for ${outstanding} option${outstanding === 1n ? "" : "s"} still outstanding`],
  ];
  if (past) {
    const live = new Set(["Worth exercising now?", "Backed by"]);
    for (let i = rows.length - 1; i >= 0; i--) if (live.has(rows[i]![0])) rows.splice(i, 1);
    rows.unshift(["What happened", past]);
  }
  if (held !== undefined && as === "holder") rows.splice(3, 0, ["You hold", `${held} option${held === 1n ? "" : "s"}, covering ${amt(held * s.unitSize, "ADA", 0)}`]);
  if (as === "writer")
    rows.push(["If nobody exercises", `After ${dayText(s.expiry)} you reclaim what is left from this page.`]);

  return (
    <div className="sw-odetail">
      <dl className="sw-odetail__grid">
        {rows.map(([k, v]) => (
          <div key={k} className="sw-odetail__row">
            <dt>{k}</dt>
            <dd>{v}</dd>
          </div>
        ))}
      </dl>
      <div className="sw-odetail__links">
        <a className="sw-btn sw-btn--ghost sw-btn--sm" href={`https://preprod.cardanoscan.io/token/${policyId}${id}`} target="_blank" rel="noreferrer">
          Option token on Cardanoscan <ArrowUpRight size={14} />
        </a>
        {ofSeries[0] && (
          <a
            className="sw-btn sw-btn--ghost sw-btn--sm"
            href={`https://preprod.cardanoscan.io/transaction/${ofSeries[0].utxo.input.txHash}`}
            target="_blank"
            rel="noreferrer"
          >
            The locked collateral <ArrowUpRight size={14} />
          </a>
        )}
      </div>
    </div>
  );
}
