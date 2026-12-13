import "./cards.css";

import type { ReactNode } from "react";

import { ChartCandlestick, Check, HandCoins, Umbrella } from "./icons";
import { Illustration, type IllustrationName } from "./Illustration";
import { Pill } from "./controls";

// Illustrated choice cards (components.md §18): Earn, Protect, Trade. The
// selected card is ink, never orange: it is a choice, not a promise.

type Choice = {
  id: "earn" | "protect" | "market";
  title: string;
  meta: string;
  fact: string;
  art: IllustrationName;
  Icon: (p: { size?: 16 | 18 }) => JSX.Element;
};

export function ChoiceCards({ selected, facts }: { selected?: Choice["id"]; facts?: Partial<Record<Choice["id"], string>> }) {
  const choices: Choice[] = [
    { id: "earn", title: "Earn", meta: "Get paid on ADA you hold", fact: "ADA keeps staking", art: "earn", Icon: HandCoins },
    { id: "protect", title: "Protect", meta: "Cap your downside", fact: "Known max loss", art: "protect", Icon: Umbrella },
    { id: "market", title: "Trade", meta: "Buy options from writers", fact: "Fully backed", art: "market", Icon: ChartCandlestick },
  ];
  return (
    <nav className="sw-choices" aria-label="Ways to use Sworn">
      {choices.map((c) => (
        <a key={c.id} className={`sw-choice sw-choice--${c.id}`} href={`#${c.id}`} aria-current={c.id === selected ? "page" : undefined}>
          <Pill>{facts?.[c.id] ?? c.fact}</Pill>
          {c.id === selected && (
            <span className="sw-choice__check" aria-hidden="true">
              <Check size={14} />
            </span>
          )}
          <span className="sw-choice__text">
            <c.Icon />
            <span className="sw-choice__title">{c.title}</span>
            <span className="sw-choice__meta">{c.meta}</span>
          </span>
          <span className="sw-choice__art">
            <Illustration name={c.art} width="100%" height="100%" />
          </span>
        </a>
      ))}
    </nav>
  );
}

export function StatBlock({
  tint = "neutral",
  icon,
  label,
  value,
  foot,
}: {
  tint?: "neutral" | "call" | "put";
  icon: ReactNode;
  label: string;
  value: ReactNode;
  foot: ReactNode;
}) {
  return (
    <div className={`sw-stat sw-stat--${tint}`}>
      <div className="sw-stat__label">
        <span className="sw-stat__well">{icon}</span>
        {label}
      </div>
      <div className="sw-stat__value">{value}</div>
      <div className="sw-stat__foot">{foot}</div>
    </div>
  );
}
