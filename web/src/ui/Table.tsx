import "./table.css";

import type { ReactNode } from "react";
import type { Series } from "sworn-off-chain";

import { amt, dayText, strikeUsd } from "../format";
import { LoadingNum, Reading } from "./display";

// Table building blocks (components.md §11): the card with its toolbar, the
// loading rows, the series cell with its C/P lead, and a row whose actions put
// their review and result in a detail row right under it.

/** "ADA Call · $0.80 · 19 Dec"; with `time`, the expiry time too: "19 Dec 09:23". */
export function seriesLabel(s: Series, time = false): string {
  const when = time
    ? new Date(Number(s.expiry)).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }).replace(",", "")
    : dayText(s.expiry);
  return `ADA ${s.kind === "call" ? "Call" : "Put"} · ${strikeUsd(s.strikeNum, s.strikeDen)} · ${when}`;
}

export function TableCard({ title, loading, right, children }: { title: string; loading?: boolean; right?: ReactNode; children: ReactNode }) {
  return (
    <section className="sw-tcard">
      <div className="sw-tcard__bar">
        <h2 className="sw-tcard__title">{title}</h2>
        {loading ? <Reading /> : right}
      </div>
      <div className="sw-tcard__scroll">{children}</div>
    </section>
  );
}

export function LoadingRows({ cols }: { cols: number }) {
  return (
    <>
      {[0, 1, 2].map((i) => (
        <tr key={i}>
          {Array.from({ length: cols }, (_, j) => (
            <td key={j} className={j ? "sw-num" : undefined}>
              <LoadingNum />
            </td>
          ))}
        </tr>
      ))}
    </>
  );
}

export function SeriesCell({ s, closed }: { s: Series; closed?: boolean }) {
  return (
    <div className="sw-series">
      <span className={`sw-lead sw-lead--${s.kind}`}>{s.kind === "call" ? "C" : "P"}</span>
      <div>
        <span className="sw-series__name">{seriesLabel(s)}</span>
        <span className="sw-sub">
          {amt(s.unitSize, "ADA", 0)} per option{closed ? " · expired" : ""}
        </span>
      </div>
    </div>
  );
}

/** A row plus, under it, the review or result of whichever of its actions is running. */
export function RowWithDetail({ cols, closed, cells, regions }: { cols: number; closed?: boolean; cells: ReactNode; regions: ReactNode[] }) {
  const shown = regions.filter(Boolean);
  return (
    <>
      <tr className={`sw-row${closed ? " sw-row--closed" : ""}${shown.length ? " sw-detail-owner" : ""}`}>{cells}</tr>
      {shown.length > 0 && (
        <tr className="sw-detail">
          <td colSpan={cols}>
            <div className="sw-detail__inner">{shown}</div>
          </td>
        </tr>
      )}
    </>
  );
}
