import "./tx.css";

import type { BuiltTx } from "@meshsdk/core";
import { type ReactNode, type RefObject, useEffect, useRef, useState } from "react";

import { assetName, explorer, isDollar, waitConfirmed } from "../chain";
import { builtDelta } from "../cost";
import { amt } from "../format";
import { useWallet } from "../wallet";
import { Button } from "./controls";
import { type FactRow, Facts } from "./display";
import { AlertTriangle, ArrowUpRight, Check, Clock } from "./icons";
import { Illustration } from "./Illustration";
import { clearResult, putResult, useOrphanResults, useSlotResult } from "./txResults";

export type { FactRow };

// Every signing action goes through one flow (design §12, sworn-ui §12–13):
//   1. Review: build the transaction (scripts evaluated now, so a broken rule
//      fails here) and show its FULL cost to the wallet, deposits, top-ups
//      and network fee included, before anything is signed.
//   2. Sign ("Waiting for wallet…"), submit ("Submitting…").
//   3. Pending in place ("Confirming on preprod…"), polled every 20 s, then
//      Done or Failed, in the card that started it. Never a toast.
// Only one transaction at a time: until it confirms, the wallet still lists
// the coins it spends, so a second one built meanwhile would be refused.
//
// useTx gives the trigger button and the result region separately, so a
// table can put the button in its row and the region in a row beneath it.
// TxAction composes the two for tickets and panels.

type Phase =
  | { kind: "idle" }
  | { kind: "building" }
  | { kind: "review"; built: BuiltTx; epoch: number }
  | { kind: "signing"; since: number }
  | { kind: "submitting"; since: number }
  | { kind: "waiting"; txHash: string; since: number }
  | { kind: "done"; txHash: string; text: ReactNode; at: number }
  | { kind: "failed"; message: string; txHash?: string };

export type TxProps = {
  /** Verb + object: "Lock & list", "Exercise 2", "Reclaim 1,000 ADA". */
  label: string;
  icon?: ReactNode;
  variant?: "promise" | "ink" | "white";
  size?: "xl" | "lg" | "md" | "sm";
  block?: boolean;
  /** When set the action is unavailable, and this says why. */
  disabledReason?: string;
  build: () => Promise<BuiltTx>;
  /** What this transaction does, shown above the wallet totals in the review. */
  details?: (built: BuiltTx) => FactRow[];
  /** One sentence of what is now true, for the Done region. */
  doneText: (built: BuiltTx) => ReactNode;
  doneArt?: "sealed" | "exercise" | "none";
  onDone?: () => void;
  /** Called when a review opens or closes, so a ticket can lock its inputs. */
  onReviewing?: (reviewing: boolean) => void;
  /**
   * Keeps the Done result outside this component, under this name, so it
   * survives the reload that follows a confirmation (which often replaces
   * the row or ticket that started it). See txResults.ts.
   */
  slot?: string;
};

export function useTx(props: TxProps) {
  const { addresses, refresh, pending, epoch, begin, settle } = useWallet();
  const [own, setPhase] = useState<Phase>({ kind: "idle" });
  const kept = useSlotResult(props.slot);
  const phase: Phase = own.kind === "idle" && kept ? { kind: "done", ...kept } : own;
  const set = (p: Phase) => {
    setPhase(p);
    props.onReviewing?.(p.kind === "review" || p.kind === "building");
  };

  const review = async () => {
    if (props.slot) clearResult(props.slot);
    set({ kind: "building" });
    try {
      const b = await props.build();
      set({ kind: "review", built: b, epoch });
    } catch (e) {
      set({ kind: "failed", message: errorText(e) });
    }
  };

  const sign = async (b: BuiltTx) => {
    const since = Date.now();
    set({ kind: "signing", since });
    begin(props.label);
    let submitted = false;
    try {
      await b.sign();
      set({ kind: "submitting", since });
      await b.submit();
      submitted = true;
      set({ kind: "waiting", txHash: b.txHash, since });
      await waitConfirmed(b.txHash);
      await refresh();
      // The chain service can lag the confirmation by a few seconds for the
      // wallet's addresses: read again shortly, so no row stays stale.
      for (const ms of [5_000, 15_000])
        setTimeout(() => {
          void refresh();
          props.onDone?.();
        }, ms);
      settle();
      const result = { txHash: b.txHash, text: props.doneText(b), art: props.doneArt, at: Date.now() };
      if (props.slot) {
        putResult(props.slot, result);
        set({ kind: "idle" });
      } else set({ kind: "done", ...result });
      props.onDone?.();
    } catch (e) {
      // A submitted transaction may still land: the lock is held until the
      // confirmation wait gives up, which is when we get here.
      settle();
      set({ kind: "failed", message: errorText(e, submitted), txHash: submitted ? b.txHash : undefined });
    }
  };

  const mine = phase.kind === "signing" || phase.kind === "submitting" || phase.kind === "waiting";
  const blocked = pending !== undefined && !mine;
  const variant = props.variant ?? "promise";
  const size = props.size ?? "xl";
  const pairSize = size === "xl" ? "lg" : size;
  const reason = blocked ? "Your last transaction is still confirming. This unlocks when it lands." : props.disabledReason;
  const busy = phase.kind === "building" || mine;

  const label =
    phase.kind === "building"
      ? "Checking…"
      : phase.kind === "signing"
        ? "Waiting for wallet…"
        : phase.kind === "submitting"
          ? "Submitting…"
          : phase.kind === "waiting"
            ? "Confirming…"
            : props.label;

  const button = (
    <Button
      variant={variant}
      size={size}
      block={props.block ?? true}
      busy={busy}
      disabled={busy || !!reason || phase.kind === "review"}
      title={reason}
      onClick={review}
    >
      {!busy && props.icon}
      {label}
    </Button>
  );

  let region: ReactNode = null;
  if (phase.kind === "review") {
    const stale = phase.epoch !== epoch;
    region = (
      <Reveal className="sw-tx">
        <div className="sw-txr sw-txr--review" aria-live="polite">
          <div className="sw-txr__title">Before you sign: {props.label}</div>
          <Facts rows={[...(props.details?.(phase.built) ?? []), ...totals(phase.built, addresses)]} />
        </div>
        <div className="sw-pair">
          <Button size={pairSize} onClick={() => set({ kind: "idle" })}>
            Cancel
          </Button>
          {stale ? (
            <Button variant="ink" size={pairSize} onClick={review}>
              Review again
            </Button>
          ) : (
            <Button variant={variant} size={pairSize} disabled={blocked} onClick={() => sign(phase.built)}>
              Sign in wallet
            </Button>
          )}
        </div>
        {stale && <div className="sw-tx__caption">Your wallet changed since this review was built.</div>}
      </Reveal>
    );
  } else if (phase.kind === "signing" || phase.kind === "submitting" || phase.kind === "waiting") {
    // Something is happening: a sliding bar and a running count of seconds,
    // so the page never looks stuck.
    region = (
      <Region kind="pending" txHash={phase.kind === "waiting" ? phase.txHash : undefined} busySince={phase.since}>
        {phase.kind === "signing"
          ? "Waiting for your wallet to sign…"
          : phase.kind === "submitting"
            ? "Submitting to preprod…"
            : "Confirming on preprod… usually 20–40s."}
      </Region>
    );
  } else if (phase.kind === "done") {
    region = (
      <Region
        kind="done"
        txHash={phase.txHash}
        art={props.doneArt ?? "sealed"}
        onClose={() => {
          if (props.slot) clearResult(props.slot);
          set({ kind: "idle" });
        }}
        meterMs={DONE_MS}
        shownAt={phase.at}
      >
        {phase.text}
      </Region>
    );
  } else if (phase.kind === "failed") {
    region = (
      <Region kind="failed" txHash={phase.txHash} onClose={() => set({ kind: "idle" })}>
        {phase.message}
      </Region>
    );
  }

  return { phase: phase.kind, button, region, reason, reviewing: phase.kind === "review" };
}

/** Button, then the review / result region or a caption, stacked (tickets, panels). */
export function TxAction(props: TxProps & { caption?: ReactNode }) {
  const tx = useTx(props);
  if (tx.reviewing) return <div className="sw-tx">{tx.region}</div>;
  return (
    <div className="sw-tx">
      {tx.button}
      {tx.region ??
        (tx.reason ? (
          <div className="sw-tx__caption">{tx.reason}</div>
        ) : props.caption ? (
          <div className="sw-tx__caption">{props.caption}</div>
        ) : null)}
    </div>
  );
}

/**
 * Results whose row or ticket is gone after the reload (a fully exercised
 * option, a cancelled listing): shown here, at the top of the same table.
 */
export function TxResults({ prefixes }: { prefixes: string[] }) {
  const orphans = useOrphanResults(prefixes);
  if (!orphans.length) return null;
  return (
    <div className="sw-tx sw-tx--orphans">
      {orphans.map(([slot, r]) => (
        <Region
          key={slot}
          kind="done"
          txHash={r.txHash}
          art="none"
          onClose={() => clearResult(slot)}
          meterMs={DONE_MS}
          shownAt={r.at}
        >
          {r.text}
        </Region>
      ))}
    </div>
  );
}

/**
 * Brings what just appeared into view: a review, a transaction in flight or
 * its result often opens below the fold (a row's detail, the foot of a
 * ticket), and the next step must not need a hunt.
 */
function useScrollIntoView(ref: RefObject<HTMLElement>, key: unknown) {
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    if (r.top < 0 || r.bottom > window.innerHeight) el.scrollIntoView({ block: "nearest", behavior: reducedMotion() ? "auto" : "smooth" });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
}

function Reveal({ className, children }: { className: string; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useScrollIntoView(ref, true);
  return (
    <div className={className} ref={ref}>
      {children}
    </div>
  );
}

/** How long a success message stays before it clears itself (hover pauses it). */
export const DONE_MS = 12_000;

const reducedMotion = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;

/** Seconds since `since`, updated every second. */
function Elapsed({ since }: { since: number }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  return <span className="sw-txr__elapsed">{Math.max(0, Math.floor((now - since) / 1000))}s</span>;
}

function Region({
  kind,
  txHash,
  art,
  onClose,
  busySince,
  meterMs,
  shownAt,
  children,
}: {
  kind: "pending" | "done" | "failed";
  txHash?: string;
  art?: "sealed" | "exercise" | "none";
  onClose?: () => void;
  /** Pending: when it started, for the running seconds. */
  busySince?: number;
  /** Done: clear after this long; a bar along the bottom runs down meanwhile. */
  meterMs?: number;
  /** Done: when the result first appeared, so a re-mounted box carries on its meter rather than restarting it. */
  shownAt?: number;
  children: ReactNode;
}) {
  const box = useRef<HTMLDivElement>(null);
  useScrollIntoView(box, kind);
  // The meter counts from when this message first appeared, never from
  // when its box was mounted.
  const [gone] = useState(() => (shownAt ? Math.min(Math.max(0, Date.now() - shownAt), meterMs ?? 0) : 0));
  // With motion reduced the meter bar does not move, so a plain timer clears it.
  useEffect(() => {
    if (!meterMs || !onClose || !reducedMotion()) return;
    const t = setTimeout(onClose, meterMs - gone);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [meterMs]);
  return (
    <div ref={box} className={`sw-txr sw-txr--${kind}${meterMs ? " sw-txr--metered" : ""}`} role="status" aria-live="polite">
      <div className="sw-txr__row">
        {kind === "done" && art && art !== "none" ? (
          <Illustration name={art} width={96} height={72} />
        ) : kind === "pending" ? (
          <Clock size={16} />
        ) : kind === "done" ? (
          <Check size={16} />
        ) : (
          <AlertTriangle size={16} />
        )}
        <div className="sw-txr__body">
          {children}
          {busySince !== undefined && (
            <>
              {" "}
              <Elapsed since={busySince} />
            </>
          )}
          {(txHash || onClose) && (
            <div className="sw-txr__links">
              {txHash && (
                <a className="sw-btn sw-btn--ghost sw-btn--sm" href={explorer(txHash)} target="_blank" rel="noreferrer">
                  View tx <ArrowUpRight size={14} />
                </a>
              )}
              {onClose && (
                <button type="button" className="sw-btn sw-btn--ghost sw-btn--sm" onClick={onClose}>
                  Dismiss
                </button>
              )}
            </div>
          )}
        </div>
      </div>
      {busySince !== undefined && <div className="sw-txr__bar" aria-hidden="true" />}
      {meterMs && (
        <div className="sw-txr__meter" aria-hidden="true">
          <div
            className="sw-txr__meterfill"
            style={{ animationDuration: `${meterMs}ms`, animationDelay: `-${gone}ms` }}
            onAnimationEnd={() => onClose?.()}
          />
        </div>
      )}
    </div>
  );
}

/** The wallet's full change, from the built transaction: fee and deposits included. */
function totals(built: BuiltTx, addresses: Set<string>): FactRow[] {
  const d = builtDelta(built, (a) => addresses.has(a));
  const rows: FactRow[] = [{ label: "Network fee (included below)", value: amt(built.fee, "ADA") }];
  const name = (u: string) => (u === "lovelace" || isDollar(u) ? assetName(u) : null);
  for (const [unit, n] of d) {
    const nm = name(unit);
    const v = nm ? amt(n < 0n ? -n : n, nm) : `${(n < 0n ? -n : n).toString()} option${n === 1n || n === -1n ? "" : "s"}`;
    rows.push({ label: n < 0n ? "Leaves your wallet" : "Arrives in your wallet", value: v, total: true });
  }
  return rows;
}

export function errorText(e: unknown, submitted = false): string {
  const m = (e as { info?: string; message?: string })?.info ?? (e as Error)?.message ?? String(e);
  if (/user (declined|rejected|canceled)|declined|rejected/i.test(m)) return "Your wallet rejected the signature. Nothing was sent.";
  if (/insufficient|not enough|balance/i.test(m) && !submitted) {
    return "Not enough in your wallet for this, deposits and network fee included. Nothing was sent.";
  }
  if (/ledger refused|BadInputs|already spent/i.test(m)) {
    return "The network refused this transaction: its coins were already spent by one that had not confirmed yet. Nothing was sent. Try again.";
  }
  if (/provider unavailable/i.test(m)) return "Demeter did not answer in time. Nothing was sent. Try again.";
  const first = m.split("\n")[0]!.slice(0, 240);
  if (submitted) return `${first.slice(0, 160)} It may still confirm: check the explorer before trying again.`;
  return `${first}${/[.!?]$/.test(first) ? "" : "."} Nothing was sent.`;
}
