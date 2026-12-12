import "./tx.css";

import type { BuiltTx } from "@meshsdk/core";
import { type ReactNode, useState } from "react";

import { explorer, QUOTE, waitConfirmed } from "../chain";
import { builtDelta } from "../cost";
import { amt } from "../format";
import { useWallet } from "../wallet";
import { Button } from "./controls";
import { type FactRow, Facts } from "./display";

export type { FactRow };
import { AlertTriangle, Check, Clock } from "./icons";
import { Illustration } from "./Illustration";

// Every signing action goes through one flow (design §12, sworn-ui §12–13):
//   1. Review: build the transaction (scripts evaluated now, so a broken rule
//      fails here) and show its FULL cost to the wallet, deposits, top-ups
//      and network fee included, before anything is signed.
//   2. Sign ("Waiting for wallet…"), submit ("Submitting…").
//   3. Pending in place ("Confirming on preprod…"), polled every 20 s, then
//      Done or Failed, in the card that started it. Never a toast.
// Only one transaction at a time: until it confirms, the wallet still lists
// the coins it spends, so a second one built meanwhile would be refused.


type Phase =
  | { kind: "idle" }
  | { kind: "building" }
  | { kind: "review"; built: BuiltTx; epoch: number }
  | { kind: "signing" }
  | { kind: "submitting" }
  | { kind: "waiting"; txHash: string }
  | { kind: "done"; txHash: string; text: ReactNode }
  | { kind: "failed"; message: string; txHash?: string };

export function TxAction(props: {
  /** Verb + object: "Lock & list", "Get test dollars". */
  label: string;
  icon?: ReactNode;
  variant?: "promise" | "ink" | "white";
  size?: "xl" | "lg" | "md" | "sm";
  block?: boolean;
  /** Under the button while idle (ticket: "Signed in your wallet…"). */
  caption?: ReactNode;
  /** When set the action is unavailable; shown as the caption. */
  disabledReason?: string;
  build: () => Promise<BuiltTx>;
  /** What this transaction does, shown above the wallet totals in the review. */
  details?: (built: BuiltTx) => FactRow[];
  /** One sentence of what is now true, for the Done region. */
  doneText: (built: BuiltTx) => ReactNode;
  /** Illustration for the Done region (sealed by default, exercise for exercises). */
  doneArt?: "sealed" | "exercise" | "none";
  onDone?: () => void;
  /** Called when a review opens or closes, so a ticket can lock its inputs. */
  onReviewing?: (reviewing: boolean) => void;
}) {
  const { addresses, refresh, pending, epoch, begin, settle } = useWallet();
  const [phase, setPhase] = useState<Phase>({ kind: "idle" });
  const set = (p: Phase) => {
    setPhase(p);
    props.onReviewing?.(p.kind === "review" || p.kind === "building");
  };

  const review = async () => {
    set({ kind: "building" });
    try {
      const b = await props.build();
      set({ kind: "review", built: b, epoch });
    } catch (e) {
      set({ kind: "failed", message: errorText(e) });
    }
  };

  const sign = async (b: BuiltTx) => {
    set({ kind: "signing" });
    begin(props.label);
    let submitted = false;
    try {
      await b.sign();
      set({ kind: "submitting" });
      await b.submit();
      submitted = true;
      set({ kind: "waiting", txHash: b.txHash });
      await waitConfirmed(b.txHash);
      await refresh();
      settle();
      set({ kind: "done", txHash: b.txHash, text: props.doneText(b) });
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
  const block = props.block ?? true;

  // Review: the full cost, then the split pair (Cancel | Sign).
  if (phase.kind === "review") {
    const stale = phase.epoch !== epoch;
    return (
      <div className="sw-tx">
        <div className="sw-txr sw-txr--review" aria-live="polite">
          <div className="sw-txr__title">Before you sign</div>
          <Facts rows={[...(props.details?.(phase.built) ?? []), ...totals(phase.built, addresses)]} />
        </div>
        <div className="sw-pair">
          <Button size={size === "xl" ? "lg" : size} onClick={() => set({ kind: "idle" })}>
            Cancel
          </Button>
          {stale ? (
            <Button variant="ink" size={size === "xl" ? "lg" : size} onClick={review}>
              Review again
            </Button>
          ) : (
            <Button variant={variant} size={size === "xl" ? "lg" : size} disabled={blocked} onClick={() => sign(phase.built)}>
              Sign in wallet
            </Button>
          )}
        </div>
        {stale && <div className="sw-tx__caption">Your wallet changed since this review was built.</div>}
      </div>
    );
  }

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
  const busy = phase.kind === "building" || mine;
  const reason = blocked ? "Your last transaction is still confirming. This unlocks when it lands." : props.disabledReason;

  return (
    <div className="sw-tx">
      <Button
        variant={variant}
        size={size}
        block={block}
        busy={busy}
        disabled={busy || !!reason}
        onClick={review}
      >
        {!busy && props.icon}
        {label}
      </Button>
      {phase.kind === "waiting" ? (
        <Region kind="pending" txHash={phase.txHash}>
          Confirming on preprod… usually 20–40s.
        </Region>
      ) : phase.kind === "done" ? (
        <Region kind="done" txHash={phase.txHash} art={props.doneArt ?? "sealed"}>
          {phase.text}
        </Region>
      ) : phase.kind === "failed" ? (
        <Region kind="failed" txHash={phase.txHash}>
          {phase.message}
        </Region>
      ) : reason ? (
        <div className="sw-tx__caption">{reason}</div>
      ) : props.caption ? (
        <div className="sw-tx__caption">{props.caption}</div>
      ) : null}
    </div>
  );
}

function Region({
  kind,
  txHash,
  art,
  children,
}: {
  kind: "pending" | "done" | "failed";
  txHash?: string;
  art?: "sealed" | "exercise" | "none";
  children: ReactNode;
}) {
  return (
    <div className={`sw-txr sw-txr--${kind}`} role="status" aria-live="polite">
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
          {txHash && (
            <div className="sw-txr__links">
              <a className="sw-btn sw-btn--ghost sw-btn--sm" href={explorer(txHash)} target="_blank" rel="noreferrer">
                View tx ↗
              </a>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

/** The wallet's full change, from the built transaction: fee and deposits included. */
function totals(built: BuiltTx, addresses: Set<string>): FactRow[] {
  const d = builtDelta(built, (a) => addresses.has(a));
  const rows: FactRow[] = [{ label: "Network fee (included below)", value: amt(built.fee, "ADA") }];
  const name = (u: string) => (u === "lovelace" ? "ADA" : u === QUOTE ? "tUSD" : null);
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
  if (submitted) return `${m.split("\n")[0]!.slice(0, 160)} It may still confirm: check the explorer before trying again.`;
  return `${m.split("\n")[0]!.slice(0, 240)}${/[.!?]$/.test(m.split("\n")[0]!.slice(0, 240)) ? "" : "."} Nothing was sent.`;
}
