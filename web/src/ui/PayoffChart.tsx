import "./ticket.css";

import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";

import { usd, usdFine } from "../format";

// The payoff chart (components.md §10.1): x = ADA price at expiry, from 0.5×
// to 1.5× the strike; y = profit or loss in the ticket's unit. Inline SVG, no
// chart library. Profit is washed in promise orange, loss is hatched.

const H = 136; // 160 well − 2 × 12 padding
const M = { top: 32, right: 8, bottom: 20, left: 8 };

export type PayoffProps = {
  /** Profit/loss at expiry for an ADA price, in `unit`. */
  pl: (price: number) => number;
  strike: number;
  /** Current ADA price, when known. */
  now?: number;
  breakeven?: number;
  /** Label inside the hatched loss area ("Max loss 18 ADA", "Upside given up"). */
  lossLabel: string;
  unit: string;
};

function plText(v: number, unit: string): string {
  const a = Math.abs(v);
  const s = a >= 100 ? a.toFixed(0) : a >= 10 ? a.toFixed(1) : a.toFixed(2);
  return `${v > 0 ? "+" : v < 0 ? "−" : ""}${s} ${unit}`;
}

/** Width of a value tag for its text (12px/700 Manrope ≈ 7px per char). */
const tagW = (t: string) => Math.round(t.length * 6.8) + 16;

export function PayoffChart({ pl, strike, now, breakeven, lossLabel, unit }: PayoffProps) {
  const wrap = useRef<HTMLDivElement>(null);
  const [W, setW] = useState(368);
  const [hover, setHover] = useState<number>();
  const id = useId().replace(/:/g, "");

  useLayoutEffect(() => {
    const el = wrap.current;
    if (!el) return;
    setW(Math.max(240, Math.round(el.clientWidth)));
    const ro = new ResizeObserver(([e]) => setW(Math.max(240, Math.round(e!.contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Draw the line once when the ticket first opens (600 ms), then stay.
  const [drawn, setDrawn] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setDrawn(true), 650);
    return () => clearTimeout(t);
  }, []);

  let x0 = strike * 0.5;
  let x1 = strike * 1.5;
  if (now !== undefined && now > 0) {
    x0 = Math.min(x0, now * 0.9);
    x1 = Math.max(x1, now * 1.1);
  }
  const N = 120;
  const xs = Array.from({ length: N + 1 }, (_, i) => x0 + ((x1 - x0) * i) / N);
  const ys = xs.map(pl);
  let lo = Math.min(0, ...ys);
  let hi = Math.max(0, ...ys);
  const pad = (hi - lo) * 0.12 || 1;
  lo -= pad;
  hi += pad;

  const px = (x: number) => M.left + ((x - x0) / (x1 - x0)) * (W - M.left - M.right);
  const py = (y: number) => M.top + ((hi - y) / (hi - lo)) * (H - M.top - M.bottom);
  const zero = py(0);
  const line = xs.map((x, i) => `${i ? "L" : "M"}${px(x).toFixed(1)},${py(ys[i]!).toFixed(1)}`).join("");
  const area = `${line}L${px(x1).toFixed(1)},${zero.toFixed(1)}L${px(x0).toFixed(1)},${zero.toFixed(1)}Z`;
  const grid = [0, 1, 2, 3].map((i) => M.top + ((H - M.top - M.bottom) * i) / 3);

  // Where the loss is deepest: the hatch label sits there.
  let worst = 0;
  ys.forEach((y, i) => {
    if (y < ys[worst]!) worst = i;
  });
  const hasLoss = ys[worst]! < 0;
  // The label sits inside the hatch, midway between the zero line and the
  // curve, part-way into the loss stretch.
  const firstLoss = ys.findIndex((y) => y < 0);
  let lastLoss = firstLoss;
  ys.forEach((y, i) => {
    if (y < 0) lastLoss = i;
  });
  // Keep the label away from the breakeven tag: toward the end of the loss
  // stretch that is far from where the line crosses zero.
  const crossesAtEnd = firstLoss === 0; // loss on the left, crossing on its right
  const lossIdx =
    firstLoss < 0 ? worst : Math.round(firstLoss + (lastLoss - firstLoss) * (crossesAtEnd ? 0.3 : 0.75));
  const lossY = Math.max(zero + 14, zero + (py(ys[lossIdx] ?? 0) - zero) * 0.6 + 4);
  // Clear of the "Now" tag too: if they would meet, the label moves past it.
  const lossHalf = lossLabel.length * 3.4;
  let lossX = Math.min(Math.max(px(xs[lossIdx] ?? 0), lossHalf + 6), W - lossHalf - 6);
  if (now !== undefined && now > x0 && now < x1) {
    const nowHalf = tagW(`Now ${usd(now)}`) / 2;
    // The tag is clamped inside the chart, so its centre can sit off the dot.
    const nowX = Math.min(Math.max(px(now), nowHalf), W - nowHalf);
    if (Math.abs(lossX - nowX) < nowHalf + lossHalf + 8) {
      const right = nowX + nowHalf + lossHalf + 8;
      lossX = right + lossHalf + 6 <= W ? right : Math.max(lossHalf + 6, nowX - nowHalf - lossHalf - 8);
    }
  }

  // ...and clear of the breakeven tag (on the zero line): below it if there is
  // room, otherwise not drawn at all (the facts list states the same thing).
  let lossLabelY: number | undefined = Math.min(lossY, H - M.bottom - 4);
  if (breakeven !== undefined && breakeven > x0 && breakeven < x1) {
    const beW = tagW(`Breakeven ${usdFine(breakeven)}`);
    const beL = Math.min(Math.max(px(breakeven) - beW / 2, 0), W - beW);
    const meetsX = lossX + lossHalf > beL - 4 && lossX - lossHalf < beL + beW + 4;
    const meetsY = lossLabelY > zero - 2 && lossLabelY - 11 < zero + 24;
    if (meetsX && meetsY) lossLabelY = zero + 38 <= H - M.bottom - 4 ? zero + 38 : undefined;
  }

  const sx = px(strike);
  const strikeTag = `Strike ${usd(strike)}`;
  const clampX = (x: number, w: number) => Math.min(Math.max(x - w / 2, 0), W - w);

  const onMove = (e: React.MouseEvent<SVGSVGElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - r.left;
    if (x < M.left || x > W - M.right) return setHover(undefined);
    setHover(x0 + ((x - M.left) / (W - M.left - M.right)) * (x1 - x0));
  };

  return (
    <div className="sw-payoff" ref={wrap}>
      <svg
        width="100%"
        height={H}
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        aria-label={`Payoff at expiry. Strike ${usd(strike)}.${breakeven ? ` Breakeven ${usdFine(breakeven)}.` : ""} ${lossLabel}.`}
        onMouseMove={onMove}
        onMouseLeave={() => setHover(undefined)}
      >
        <defs>
          <pattern id={`h${id}`} width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(135)">
            <rect width="1" height="7" style={{ fill: "var(--sw-line)" }} />
          </pattern>
          <clipPath id={`up${id}`}>
            <rect x="0" y="0" width={W} height={Math.max(0, zero)} />
          </clipPath>
          <clipPath id={`dn${id}`}>
            <rect x="0" y={zero} width={W} height={Math.max(0, H - zero)} />
          </clipPath>
        </defs>

        {grid.map((y) => (
          <line key={y} x1={M.left} x2={W - M.right} y1={y} y2={y} className="sw-payoff__grid" />
        ))}

        <path d={area} clipPath={`url(#up${id})`} className="sw-payoff__profit" />
        <path d={area} clipPath={`url(#dn${id})`} fill={`url(#h${id})`} />

        <line x1={M.left} x2={W - M.right} y1={zero} y2={zero} className="sw-payoff__zero" />
        <line x1={sx} x2={sx} y1={M.top - 4} y2={H - M.bottom} className="sw-payoff__strike" />

        <path d={line} pathLength={1} className={`sw-payoff__line${drawn ? "" : " sw-payoff__line--draw"}`} />

        {hasLoss && lossLabelY !== undefined && (
          <text
            x={lossX}
            y={lossLabelY}
            textAnchor="middle"
            className="sw-payoff__loss"
          >
            {lossLabel}
          </text>
        )}

        {breakeven !== undefined && breakeven > x0 && breakeven < x1 && (
          <g transform={`translate(${clampX(px(breakeven), tagW(`Breakeven ${usdFine(breakeven)}`))},${zero + 4})`}>
            <rect width={tagW(`Breakeven ${usdFine(breakeven)}`)} height="18" rx="9" className="sw-payoff__be" />
            <text x={tagW(`Breakeven ${usdFine(breakeven)}`) / 2} y="13" textAnchor="middle" className="sw-payoff__betext">
              Breakeven {usdFine(breakeven)}
            </text>
          </g>
        )}

        {/* strike tag at the top */}
        <g transform={`translate(${clampX(sx, tagW(strikeTag))},2)`}>
          <rect width={tagW(strikeTag)} height="24" rx="12" className="sw-tagbg" />
          <text x={tagW(strikeTag) / 2} y="16" textAnchor="middle" className="sw-tagtext">
            {strikeTag}
          </text>
        </g>

        {now !== undefined && now > x0 && now < x1 && hover === undefined && (
          <g>
            <circle cx={px(now)} cy={py(pl(now))} r="5" className="sw-payoff__dot" />
            {(() => {
              const t = `Now ${usd(now)}`;
              const y = Math.max(py(pl(now)) - 30, 30);
              return (
                <g transform={`translate(${clampX(px(now), tagW(t))},${y})`}>
                  <rect width={tagW(t)} height="24" rx="12" className="sw-tagbg" />
                  <text x={tagW(t) / 2} y="16" textAnchor="middle" className="sw-tagtext">
                    {t}
                  </text>
                </g>
              );
            })()}
          </g>
        )}

        {hover !== undefined && (
          <g>
            <line x1={px(hover)} x2={px(hover)} y1={M.top - 4} y2={H - M.bottom} className="sw-payoff__cross" />
            <circle cx={px(hover)} cy={py(pl(hover))} r="4" className="sw-payoff__dot" />
            {(() => {
              const t = `${usd(hover)}: ${plText(pl(hover), unit)}`;
              return (
                <g transform={`translate(${clampX(px(hover), tagW(t))},${H - M.bottom - 28})`}>
                  <rect width={tagW(t)} height="24" rx="12" className="sw-tagbg" />
                  <text x={tagW(t) / 2} y="16" textAnchor="middle" className="sw-tagtext">
                    {t}
                  </text>
                </g>
              );
            })()}
          </g>
        )}

        <text x={M.left} y={H - 4} className="sw-payoff__axis">
          {usd(x0)}
        </text>
        <text x={W - M.right} y={H - 4} textAnchor="end" className="sw-payoff__axis">
          {usd(x1)}
        </text>
        <text x={(M.left + W - M.right) / 2} y={H - 4} textAnchor="middle" className="sw-payoff__axis">
          ADA PRICE AT EXPIRY
        </text>
      </svg>
    </div>
  );
}
