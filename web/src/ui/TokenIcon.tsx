import "./token-icon.css";

import { assetName } from "../chain";

// Token marks for ADA and the dollars: a coloured coin with a white glyph,
// so each token is told apart at a glance in the pickers. ADA in Cardano blue
// with ₳, tUSDM in Moneta navy with M, tUSD (Sworn's own test dollar) in slate
// with $. Drawn here; not the issuers' logo files.

const COIN: Record<string, { fill: string; glyph: string }> = {
  ADA: { fill: "#0033AD", glyph: "M7.5 17.5 12 6.5l4.5 11M8 11.5h8M7 14h10" },
  tUSDM: { fill: "#1F3C88", glyph: "M7.5 16.5v-9l4.5 6 4.5-6v9" },
  tUSD: { fill: "#4A5565", glyph: "M15 8.6c-.6-1-1.7-1.5-3-1.5-1.7 0-3 .9-3 2.3 0 3 6 1.6 6 4.6 0 1.4-1.3 2.4-3 2.4-1.3 0-2.5-.6-3.1-1.6M12 5.5v13" },
};

export function TokenIcon({ unit, size = 16, title }: { unit: string; size?: number; title?: string }) {
  const name = assetName(unit);
  const coin = COIN[name];
  if (!coin) return null;
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" role="img" aria-label={title ?? name} className="sw-token">
      <circle cx="12" cy="12" r="12" fill={coin.fill} />
      <path d={coin.glyph} className="sw-token__glyph" />
    </svg>
  );
}
