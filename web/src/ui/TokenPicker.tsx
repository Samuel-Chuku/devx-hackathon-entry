import "./token-picker.css";

import type { ReactNode } from "react";

import { assetName } from "../chain";
import { TokenIcon } from "./TokenIcon";

// The token picker: a row of pills, each a coloured coin, the token's name and
// a small figure beside it (what you hold, or a price). The chosen one is
// filled ink. Used for "Settles in", "Buyers pay in" and "Pay with".

export type TokenOption = { unit: string; label?: ReactNode; note?: ReactNode; title?: string };

export function TokenPicker({
  label,
  options,
  value,
  onChange,
  size = "md",
}: {
  label: string;
  options: TokenOption[];
  value: string;
  onChange: (unit: string) => void;
  size?: "md" | "sm";
}) {
  return (
    <div className={`sw-tpick sw-tpick--${size}`} role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button
          key={o.unit}
          type="button"
          role="radio"
          aria-checked={o.unit === value}
          className="sw-tpick__opt"
          title={o.title}
          onClick={() => onChange(o.unit)}
        >
          <TokenIcon unit={o.unit} size={size === "sm" ? 16 : 20} />
          <span className="sw-tpick__name">{o.label ?? assetName(o.unit)}</span>
          {o.note !== undefined && <span className="sw-tpick__note">{o.note}</span>}
        </button>
      ))}
    </div>
  );
}
