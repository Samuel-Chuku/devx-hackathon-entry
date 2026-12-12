import "./table.css";

import { type ReactNode, useLayoutEffect, useRef } from "react";
import type { Series } from "sworn-off-chain";

import { amt, seriesLabel } from "../format";
import { LoadingNum, Reading } from "./display";

// Table building blocks (components.md §11): the card with its toolbar, the
// loading rows, the series cell with its C/P lead, and a row whose actions put
// their review and result in a detail row right under it.

export { seriesLabel };

export function TableCard({ title, loading, right, children }: { title: string; loading?: boolean; right?: ReactNode; children: ReactNode }) {
  return (
    <section className="sw-tcard" ref={useStackLabels()}>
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

/**
 * On a narrow table each row stacks into a small card (table.css); every cell
 * then shows its column's name, copied here from the header so it is never
 * written twice.
 */
function useStackLabels() {
  const ref = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    for (const table of el.querySelectorAll("table")) {
      const heads = [...table.querySelectorAll("thead th")].map((th) => th.textContent?.trim() ?? "");
      for (const tr of table.querySelectorAll("tbody tr.sw-row")) {
        [...tr.children].forEach((td, i) => ((td as HTMLElement).dataset.label = heads[i] ?? ""));
      }
    }
  });
  return ref;
}
