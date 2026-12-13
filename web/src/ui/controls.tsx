import "./controls.css";

import type { ButtonHTMLAttributes, ReactNode } from "react";

// Buttons, segmented control, pills, chips and inputs (components.md §3–5).

type Variant = "promise" | "ink" | "white" | "ghost";
type Size = "xl" | "lg" | "md" | "sm";

export function Button({
  variant = "white",
  size = "md",
  block,
  busy,
  className = "",
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: Size; block?: boolean; busy?: boolean }) {
  return (
    <button
      type="button"
      aria-busy={busy || undefined}
      className={`sw-btn sw-btn--${variant} sw-btn--${size}${block ? " sw-btn--block" : ""} ${className}`}
      {...rest}
    />
  );
}

/** "View tx ↗" and the like: a ghost link. */
export function GhostLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a className="sw-btn sw-btn--ghost sw-btn--sm" href={href} target="_blank" rel="noreferrer">
      {children}
    </a>
  );
}

export function Segmented<T extends string>({
  options,
  value,
  onChange,
  label,
}: {
  options: { value: T; label: ReactNode; aria?: string; icon?: boolean }[];
  value: T;
  onChange: (v: T) => void;
  label: string;
}) {
  return (
    <div className="sw-seg" role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={o.value === value}
          aria-label={o.aria}
          title={o.aria}
          className={`sw-seg__item${o.icon ? " sw-seg__item--icon" : ""}`}
          onClick={() => onChange(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export type PillTone = "neutral" | "call" | "put" | "live" | "exercised" | "closed" | "pending";

export function Pill({ tone = "neutral", children }: { tone?: PillTone; children: ReactNode }) {
  return <span className={`sw-pill sw-pill--${tone}`}>{children}</span>;
}

export function Chips<T extends string | number>({
  options,
  value,
  onChange,
  label,
  grid,
  labelHidden,
}: {
  options: { value: T; label: ReactNode; sub?: ReactNode }[];
  value: T | undefined;
  onChange: (v: T) => void;
  label: string;
  /** Equal-width columns on one row (no ragged wrapping). */
  grid?: number;
  /** The label is shown by the surrounding form row instead. */
  labelHidden?: boolean;
}) {
  return (
    <div>
      <span className={labelHidden ? "sw-visually-hidden" : "sw-label"}>{label}</span>
      <div
        className={`sw-chips${grid ? " sw-chips--grid" : ""}`}
        style={grid ? ({ "--sw-cols": grid } as React.CSSProperties) : undefined}
        role="radiogroup"
        aria-label={label}
      >
        {options.map((o) => (
          <button
            key={String(o.value)}
            type="button"
            role="radio"
            aria-checked={o.value === value}
            className="sw-chip"
            onClick={() => onChange(o.value)}
          >
            <span>{o.label}</span>
            {o.sub !== undefined && <span className="sw-chip__sub">{o.sub}</span>}
          </button>
        ))}
      </div>
    </div>
  );
}

/** The big amount input (§5): label, 36/800 value, unit, optional Max, hint or error below. */
export function AmountInput({
  label,
  value,
  onChange,
  unit,
  onMax,
  hint,
  error,
  id,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  unit: string;
  onMax?: () => void;
  hint?: ReactNode;
  error?: string;
  id: string;
}) {
  return (
    <div>
      <div className={`sw-amount-in${error ? " sw-amount-in--invalid" : ""}`}>
        <div className="sw-amount-in__main">
          <label className="sw-amount-in__label" htmlFor={id}>
            {label}
          </label>
          <div className="sw-amount-in__row">
            <input
              id={id}
              inputMode="decimal"
              autoComplete="off"
              value={value}
              aria-invalid={!!error}
              style={{ width: `${Math.max(1, value.length) + 0.5}ch` }}
              onChange={(e) => onChange(e.target.value.replace(/,/g, ""))}
            />
            <span className="sw-amount-in__unit">{unit}</span>
          </div>
        </div>
        {onMax && (
          <Button size="sm" onClick={onMax}>
            Max
          </Button>
        )}
      </div>
      {error ? <div className="sw-invalid">{error}</div> : hint ? <div className="sw-hint">{hint}</div> : null}
    </div>
  );
}

/** A plain field (§5): label above, 48px well, unit suffix. */
export function Field({
  label,
  value,
  onChange,
  unit,
  error,
  hint,
  id,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  unit?: string;
  error?: string;
  hint?: ReactNode;
  id: string;
}) {
  return (
    <div>
      <label className="sw-label" htmlFor={id}>
        {label}
      </label>
      <div className={`sw-field${error ? " sw-field--invalid" : ""}`}>
        <input
          id={id}
          inputMode="decimal"
          autoComplete="off"
          value={value}
          aria-invalid={!!error}
          onChange={(e) => onChange(e.target.value.replace(/,/g, ""))}
        />
        {unit && <span className="sw-field__unit">{unit}</span>}
      </div>
      {error ? <div className="sw-invalid">{error}</div> : hint ? <div className="sw-hint">{hint}</div> : null}
    </div>
  );
}

/** Quantity stepper: − / value / + (Market ticket). */
export function Stepper({
  value,
  onChange,
  min,
  max,
  label,
}: {
  value: bigint;
  onChange: (v: bigint) => void;
  min: bigint;
  max: bigint;
  label: string;
}) {
  return (
    <div>
      <span className="sw-label">{label}</span>
      <div className="sw-stepper">
        <button type="button" aria-label="Fewer" disabled={value <= min} onClick={() => onChange(value - 1n)}>
          −
        </button>
        <input
          aria-label={label}
          inputMode="numeric"
          value={value.toString()}
          onChange={(e) => {
            const v = /^\d+$/.test(e.target.value) ? BigInt(e.target.value) : min;
            onChange(v < min ? min : v > max ? max : v);
          }}
        />
        <button type="button" aria-label="More" disabled={value >= max} onClick={() => onChange(value + 1n)}>
          +
        </button>
      </div>
    </div>
  );
}

export function FilterPills<T extends string>({
  options,
  value,
  onChange,
  label,
}: {
  options: { value: T; label: ReactNode }[];
  value: T;
  onChange: (v: T) => void;
  label: string;
}) {
  return (
    <div className="sw-fpills" role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button key={o.value} type="button" role="radio" aria-checked={o.value === value} className="sw-fpill" onClick={() => onChange(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function SearchField({ value, onChange, placeholder, icon }: { value: string; onChange: (v: string) => void; placeholder: string; icon: ReactNode }) {
  return (
    <label className="sw-search">
      {icon}
      <input type="search" value={value} placeholder={placeholder} aria-label={placeholder} onChange={(e) => onChange(e.target.value)} />
    </label>
  );
}
