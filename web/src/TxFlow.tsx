import type { BuiltTx } from "@meshsdk/core";
import { useState } from "react";

import { amountText, explorer, unitName, waitConfirmed } from "./chain";
import { builtDelta } from "./cost";
import { show } from "./format";
import { useWallet } from "./wallet";

// Every action goes through the same three steps (design §12, BRIEF D):
//   1. Review: build the transaction (scripts are evaluated here, so a rule the
//      validators would reject fails now) and show its FULL cost to the wallet,
//      deposits, top-ups and network fee included, before anything is signed;
//   2. Sign and submit, the button disabled until the transaction is settled;
//   3. Wait for confirmation (polled every 20 s), then refresh.

export type Row = [label: string, value: string];

type Phase =
  | { kind: "idle" }
  | { kind: "building" }
  | { kind: "review"; built: BuiltTx; rows: Row[]; epoch: number }
  | { kind: "signing" }
  | { kind: "waiting"; txHash: string }
  | { kind: "done"; txHash: string }
  | { kind: "error"; message: string };

export function TxFlow(props: {
  label: string;
  build: () => Promise<BuiltTx>;
  /** What the transaction does, from the built transaction (shown above the cost). */
  details?: (built: BuiltTx) => Row[];
  /** When set, the action is unavailable and this says why. */
  disabledReason?: string;
  onDone?: () => void;
}) {
  const { addresses, contract, refresh, pending, epoch, begin, settle } = useWallet();
  const [phase, setPhase] = useState<Phase>({ kind: "idle" });
  const policy = contract?.policyId ?? "";

  const review = async () => {
    setPhase({ kind: "building" });
    try {
      const built = await props.build();
      setPhase({ kind: "review", built, rows: props.details?.(built) ?? [], epoch });
    } catch (e) {
      setPhase({ kind: "error", message: errorText(e) });
    }
  };

  const sign = async (built: BuiltTx) => {
    setPhase({ kind: "signing" });
    begin(props.label);
    let submitted = false;
    try {
      await built.sign();
      await built.submit();
      submitted = true;
      setPhase({ kind: "waiting", txHash: built.txHash });
      await waitConfirmed(built.txHash);
      await refresh();
      settle();
      setPhase({ kind: "done", txHash: built.txHash });
      props.onDone?.();
    } catch (e) {
      // A submitted transaction may still land: keep the lock until the
      // confirmation wait gives up, which is when we get here.
      settle();
      setPhase({ kind: "error", message: errorText(e, submitted) });
    }
  };

  const mine = phase.kind === "signing" || phase.kind === "waiting";
  const blocked = pending !== undefined && !mine;

  if (blocked && phase.kind !== "done" && phase.kind !== "error") {
    return (
      <p>
        <button disabled>{props.label}</button> Wait for your pending transaction ({pending}) to confirm: until
        then your wallet still lists the coins it spends.
      </p>
    );
  }

  if (props.disabledReason) {
    return (
      <p>
        <button disabled>{props.label}</button> {props.disabledReason}
      </p>
    );
  }

  switch (phase.kind) {
    case "idle":
      return (
        <p>
          <button onClick={review}>{props.label}</button>
        </p>
      );
    case "building":
      return <p>Building the transaction…</p>;
    case "review": {
      const delta = builtDelta(phase.built, (a) => addresses.has(a));
      return (
        <fieldset>
          <legend>Review: {props.label}</legend>
          {phase.rows.length > 0 && (
            <table>
              <tbody>
                {phase.rows.map(([k, v]) => (
                  <tr key={k}>
                    <td>{k}</td>
                    <td>{v}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          <p>
            <strong>Full change to your wallet</strong> (deposits, top-ups and network fee included):
          </p>
          <ul>
            {[...delta].map(([unit, n]) => (
              <li key={unit}>
                {n < 0n ? "You pay" : "You receive"} {amountText(unit, n < 0n ? -n : n)} {unitName(unit, policy)}
              </li>
            ))}
          </ul>
          <p>Network fee (already in the above): {show(phase.built.fee)} ADA</p>
          {phase.epoch === epoch ? (
            <button onClick={() => sign(phase.built)}>Sign and submit</button>
          ) : (
            <button onClick={review}>Your wallet changed since this review: review again</button>
          )}{" "}
          <button onClick={() => setPhase({ kind: "idle" })}>Cancel</button>
        </fieldset>
      );
    }
    case "signing":
      return <p>Waiting for your wallet to sign…</p>;
    case "waiting":
      return (
        <p>
          Submitted. Waiting for confirmation (about 20–60 s):{" "}
          <a href={explorer(phase.txHash)} target="_blank" rel="noreferrer">
            {phase.txHash.slice(0, 12)}…
          </a>
        </p>
      );
    case "done":
      return (
        <p>
          Confirmed:{" "}
          <a href={explorer(phase.txHash)} target="_blank" rel="noreferrer">
            {phase.txHash.slice(0, 12)}…
          </a>{" "}
          <button onClick={() => setPhase({ kind: "idle" })}>OK</button>
        </p>
      );
    case "error":
      return (
        <p>
          <strong>Could not complete:</strong> {phase.message}{" "}
          <button onClick={() => setPhase({ kind: "idle" })}>Back</button>
        </p>
      );
  }
}

function errorText(e: unknown, submitted = false): string {
  const m = (e as { info?: string; message?: string })?.info ?? (e as Error)?.message ?? String(e);
  if (/user (declined|rejected|canceled)|declined/i.test(m)) return "You declined to sign.";
  if (/ledger refused/i.test(m)) {
    return "The network refused this transaction, most often because its coins were already spent by another transaction that had not confirmed yet. Nothing was sent; review it again.";
  }
  if (submitted) return `${m.split("\n")[0]!.slice(0, 200)} It may still confirm: check the explorer before retrying.`;
  return m.split("\n")[0]!.slice(0, 300);
}
