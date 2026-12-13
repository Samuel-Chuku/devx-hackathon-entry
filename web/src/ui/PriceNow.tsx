import "./price-now.css";

import { useEffect, useState } from "react";

import { usdFine } from "../format";
import { useAdaQuote } from "../price";

// "ADA now $0.1312 ▲2.1% 24h · updated 40 s ago": the live reference price
// beside every choice of strike and every purchase, so the decision is an
// informed one. Display only; the contracts read no price.

function ago(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return `${s} s ago`;
  const m = Math.round(s / 60);
  return m < 60 ? `${m} min ago` : `${Math.round(m / 60)} h ago`;
}

export function PriceNow({ compact }: { compact?: boolean }) {
  const q = useAdaQuote();
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 10_000);
    return () => clearInterval(id);
  }, []);
  const ch = q?.change24h;
  return (
    <div className={`sw-pricenow${compact ? " sw-pricenow--compact" : ""}`} aria-live="polite">
      <span className="sw-pricenow__label">ADA now</span>
      {q ? (
        <>
          <span className="sw-pricenow__price">{usdFine(q.price)}</span>
          {ch !== undefined && (
            <span className={`sw-pricenow__chg sw-pricenow__chg--${ch >= 0 ? "up" : "down"}`}>
              {ch >= 0 ? "▲" : "▼"}
              {Math.abs(ch).toFixed(1)}% 24h
            </span>
          )}
          <span className="sw-pricenow__meta">CoinGecko · updated {ago(now - q.at)}</span>
        </>
      ) : (
        <span className="sw-pricenow__meta">Price unavailable right now. Sworn's contracts never need it.</span>
      )}
    </div>
  );
}
