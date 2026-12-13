import "./display.css";

import { type ReactNode, useEffect, useState } from "react";

import { amountParts, dayText, leftText } from "../format";
import { Info } from "./icons";

// Cards, amounts, KPI strip, expiry bar, notices and empty states.

export function Card({
  title,
  right,
  children,
  className = "",
  style,
}: {
  title?: ReactNode;
  right?: ReactNode;
  children?: ReactNode;
  className?: string;
  style?: React.CSSProperties;
}) {
  return (
    <section className={`sw-card ${className}`} style={style}>
      {(title || right) && (
        <div className="sw-card__head">
          {title && <h2 className="sw-card__title">{title}</h2>}
          {right}
        </div>
      )}
      {children}
    </section>
  );
}

/**
 * A balance (§7). `promise` turns it orange: only for a value read from a
 * live Position or Listing UTxO in this session (sworn-ui, the one idea).
 */
export function Amount({
  value,
  unit,
  size = "md",
  promise,
  pending,
  closed,
  minDec = 2,
}: {
  value: bigint;
  unit: string;
  size?: "hero" | "xl" | "lg" | "md";
  promise?: boolean;
  pending?: boolean;
  /** Expired or reclaimed: the orange goes out, ink-3. */
  closed?: boolean;
  minDec?: number;
}) {
  const p = amountParts(value, minDec);
  return (
    <span className={`sw-amt sw-amt--${size}${promise ? " sw-amt--promise" : ""}${pending ? " sw-amt--pending" : ""}${closed ? " sw-amt--closed" : ""}`}>
      <span className="sw-amt__int">
        {p.neg ? "−" : ""}
        {p.int}
      </span>
      {p.dec && <span className="sw-amt__dec">{p.dec}</span>}
      <span className="sw-amt__unit">{unit}</span>
    </span>
  );
}

/** A number that is still being read from the chain (§12). */
export function LoadingNum() {
  return <span className="sw-loading-num" aria-label="Reading the chain" />;
}

export function Reading() {
  return <span className="sw-reading">Reading the chain…</span>;
}

export function KpiStrip({ items }: { items: { label: string; value: ReactNode }[] }) {
  return (
    <div className="sw-card sw-kpis">
      {items.map((i) => (
        <div className="sw-kpi" key={i.label}>
          <div className="sw-kpi__label">{i.label}</div>
          <div className="sw-kpi__value">{i.value}</div>
        </div>
      ))}
    </div>
  );
}

/** Re-render once a minute (countdowns have minute resolution, no seconds). */
export function useMinute(): number {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(t);
  }, []);
  return now;
}

export type PromiseState = "quote" | "pending" | "live" | "expiring" | "exercised" | "closed";

/** Live → Expiring under 24h, Closed after expiry. */
export function liveState(expiry: bigint | number, now: number): "live" | "expiring" | "closed" {
  const left = Number(expiry) - now;
  return left <= 0 ? "closed" : left < 86_400_000 ? "expiring" : "live";
}

/**
 * Expiry bar (§9). `from` is the write time; without it (a quote, before
 * signing) the bar is empty and reads "Starts when signed".
 */
export function ExpiryBar({ from, expiry, state }: { from?: number; expiry: bigint | number; state: PromiseState }) {
  const now = useMinute();
  const end = Number(expiry);
  const frac = from === undefined ? 0 : Math.min(1, Math.max(0, (now - from) / Math.max(1, end - from)));
  const [shown, setShown] = useState(0);
  useEffect(() => {
    // Ease the width in once the data is there (one of the allowed motions).
    const t = requestAnimationFrame(() => setShown(frac));
    return () => cancelAnimationFrame(t);
  }, [frac]);
  const left =
    state === "exercised" ? "Exercised" : state === "closed" ? "Expired" : leftText(end, now);
  return (
    <div className="sw-expiry">
      <div className={`sw-expiry__row${state === "expiring" ? " sw-expiry__row--expiring" : ""}`}>
        <span>{from === undefined ? "Starts when signed" : `Written ${dayText(from)}`}</span>
        <span className="sw-expiry__left">{left}</span>
      </div>
      <div
        className="sw-expiry__track"
        role="progressbar"
        aria-label="Time to expiry"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(frac * 100)}
      >
        <div className={`sw-expiry__fill sw-expiry__fill--${state}`} style={{ width: `${shown * 100}%` }} />
      </div>
    </div>
  );
}

/** Table-size expiry bar (§11): 120px track, countdown under it. */
export function ExpiryMini({ from, expiry, state, text: override }: { from?: number; expiry: bigint | number; state: PromiseState; text?: string }) {
  const now = useMinute();
  const end = Number(expiry);
  const frac =
    state === "exercised" || state === "closed"
      ? 1
      : from === undefined
        ? 0
        : Math.min(1, Math.max(0, (now - from) / Math.max(1, end - from)));
  const text = override ?? (state === "closed" ? `Expired ${dayText(end)}` : state === "exercised" ? "Exercised" : leftText(end, now));
  return (
    <div className="sw-expiry-mini">
      <div className="sw-expiry__track" role="progressbar" aria-label="Time to expiry" aria-valuenow={Math.round(frac * 100)}>
        <div className={`sw-expiry__fill sw-expiry__fill--${state}`} style={{ width: `${frac * 100}%` }} />
      </div>
      <div className={`sw-expiry-mini__text${state === "expiring" ? " sw-expiry-mini__text--expiring" : ""}`}>{text}</div>
    </div>
  );
}

export function Notice({ children }: { children: ReactNode }) {
  return (
    <div className="sw-notice" role="status">
      <Info />
      <div>{children}</div>
    </div>
  );
}

export function Empty({
  art,
  title,
  body,
  action,
}: {
  art: ReactNode;
  title: string;
  body: string;
  action?: ReactNode;
}) {
  return (
    <div className="sw-card sw-empty">
      {art}
      <div className="sw-empty__text">
        <h2 className="sw-empty__title">{title}</h2>
        <p className="sw-empty__body">{body}</p>
        {action}
      </div>
    </div>
  );
}

export type FactRow = { label: ReactNode; value: ReactNode; total?: boolean };

export function Facts({ rows }: { rows: FactRow[] }) {
  return (
    <ul className="sw-facts">
      {rows.map((r, i) => (
        <li key={i} className={r.total ? "sw-facts__total" : undefined}>
          <span>{r.label}</span>
          <span>{r.value}</span>
        </li>
      ))}
    </ul>
  );
}
