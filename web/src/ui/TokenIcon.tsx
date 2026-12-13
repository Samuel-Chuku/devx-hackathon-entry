import "./token-icon.css";

import { assetName } from "../chain";

// Token marks for ADA and the dollars, drawn in the design system's own
// neutrals (never orange: a token is not a promise). Each is a 24-unit circle:
// ADA filled ink with ₳; tUSDM an outlined circle with M; tUSD a light circle
// with $. Not the issuers' logos.

export function TokenIcon({ unit, size = 16, title }: { unit: string; size?: number; title?: string }) {
  const name = assetName(unit);
  const label = title ?? name;
  const common = { width: size, height: size, viewBox: "0 0 24 24", role: "img", "aria-label": label, className: "sw-token" } as const;
  if (name === "ADA") {
    return (
      <svg {...common}>
        <circle cx="12" cy="12" r="11" className="sw-token__solid" />
        <path d="M7.5 17.5 12 6.5l4.5 11M8 11.5h8M7 14h10" className="sw-token__on-solid" />
      </svg>
    );
  }
  if (name === "tUSDM") {
    return (
      <svg {...common}>
        <circle cx="12" cy="12" r="10.25" className="sw-token__ring" />
        <path d="M7.5 16.5v-9l4.5 6 4.5-6v9" className="sw-token__line" />
      </svg>
    );
  }
  if (name === "tUSD") {
    return (
      <svg {...common}>
        <circle cx="12" cy="12" r="11" className="sw-token__soft" />
        <path d="M15 8.6c-.6-1-1.7-1.5-3-1.5-1.7 0-3 .9-3 2.3 0 3 6 1.6 6 4.6 0 1.4-1.3 2.4-3 2.4-1.3 0-2.5-.6-3.1-1.6M12 5.5v13" className="sw-token__line" />
      </svg>
    );
  }
  return null;
}
