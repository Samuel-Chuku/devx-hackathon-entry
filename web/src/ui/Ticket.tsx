import "./ticket.css";

import { type ReactNode, useEffect, useRef, useState } from "react";

import { Pill, type PillTone } from "./controls";
import { Amount, ExpiryBar, type FactRow, Facts, type PromiseState } from "./display";
import { ChevronDown } from "./icons";
import { PayoffChart, type PayoffProps } from "./PayoffChart";

export type { FactRow } from "./display";

// The Payoff ticket (components.md §8), the product's signature. One card:
// kind + pair, the promise sentence, the premium in huge type, the terms, the
// expiry bar, the payoff chart, the facts, the inputs and the promise action.
// Used by Earn (write a call), Protect (buy a put) and Market (buy a listing).

export function Ticket(props: {
  kind: "call" | "put";
  /** The dollar the option settles in, for the pair label: "ADA / tUSDM". Default tUSD. */
  quoteName?: string;
  /** Live / Expiring pill on the right of the header; nothing before signing. */
  status?: { tone: PillTone; text: ReactNode };
  /** The promise, as a sentence with its key numbers in <b>. */
  sentence: ReactNode;
  heroLabel: "You earn, as buyers take your options" | "You pay";
  hero: { value: bigint; unit: string };
  /** Only true when the premium is read back from a live UTxO (never on a quote). */
  heroLive?: boolean;
  terms: { strike: string; expiry: string; size: string };
  expiry: { from?: number; at: bigint | number; state: PromiseState };
  chart: PayoffProps;
  facts: FactRow[];
  feeLine?: string;
  /** Inputs, in a fieldset that is disabled while a review is open. */
  inputs?: ReactNode;
  inputsLocked?: boolean;
  /** The promise action (a TxAction), or Connect wallet. None on an example ticket. */
  action?: ReactNode;
  /** "Example" etc. for a non-interactive ticket. */
  label?: string;
  /** Where this ticket comes from (Market: the selected listing), under the header. */
  source?: ReactNode;
}) {
  // The body scrolls inside the ticket. While there is more below, a fade at
  // its foot and a "More terms" pill say so; the pill scrolls down a step.
  const body = useRef<HTMLDivElement>(null);
  const [more, setMore] = useState(false);
  useEffect(() => {
    const el = body.current;
    if (!el) return;
    const check = () => setMore(el.scrollHeight - el.scrollTop - el.clientHeight > 12);
    check();
    el.addEventListener("scroll", check, { passive: true });
    const ro = new ResizeObserver(check);
    ro.observe(el);
    for (const c of Array.from(el.children)) ro.observe(c);
    return () => {
      el.removeEventListener("scroll", check);
      ro.disconnect();
    };
  }, []);

  return (
    <section className="sw-ticket" data-tour="ticket" aria-label={props.label ?? "Payoff ticket"}>
      <div className={`sw-ticket__body${more ? " sw-ticket__body--more" : ""}`} ref={body}>
        <div className="sw-ticket__head">
          <Pill tone={props.kind}>{props.kind === "call" ? "Call" : "Put"}</Pill>
          <span className="sw-ticket__pair">ADA / {props.quoteName ?? "tUSD"}</span>
          {props.status && <Pill tone={props.status.tone}>{props.status.text}</Pill>}
        </div>

        {props.source && <div className="sw-ticket__source">{props.source}</div>}

        <p className="sw-ticket__sentence">{props.sentence}</p>

        <div>
          <div className="sw-ticket__herolabel">{props.heroLabel}</div>
          <Amount size="hero" value={props.hero.value} unit={props.hero.unit} promise={props.heroLive} />
        </div>

        <div>
          <div className="sw-terms">
            <div>
              <div className="sw-terms__label">Strike</div>
              <div className="sw-terms__value">{props.terms.strike}</div>
            </div>
            <div>
              <div className="sw-terms__label">Expiry</div>
              <div className="sw-terms__value">{props.terms.expiry}</div>
            </div>
            <div>
              <div className="sw-terms__label">Size</div>
              <div className="sw-terms__value">{props.terms.size}</div>
            </div>
          </div>
          <ExpiryBar from={props.expiry.from} expiry={props.expiry.at} state={props.expiry.state} />
        </div>

        <div className="sw-ticket__well">
          <PayoffChart {...props.chart} />
        </div>

        <div>
          <Facts rows={props.facts} />
          {props.feeLine && <div className="sw-ticket__fee">{props.feeLine}</div>}
        </div>

        {props.inputs && (
          <fieldset className="sw-ticket__inputs" disabled={props.inputsLocked}>
            {props.inputs}
          </fieldset>
        )}
      </div>

      <div className="sw-ticket__morewrap">
        {more && (
          <button
            type="button"
            className="sw-ticket__more"
            onClick={() => body.current?.scrollBy({ top: body.current.clientHeight * 0.7, behavior: "smooth" })}
          >
            More terms <ChevronDown size={14} />
          </button>
        )}
      </div>

      {/* Pinned: the promise action is always reachable without scrolling the page. */}
      {props.action && <div className="sw-ticket__foot">{props.action}</div>}
    </section>
  );
}
