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
  | { kind: "review"; built: BuiltTx; rows: Row[] }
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
  const { addresses, contract, refresh } = useWallet();
  const [phase, setPhase] = useState<Phase>({ kind: "idle" });
  const policy = contract?.policyId ?? "";

  const review = async () => {
    setPhase({ kind: "building" });
    try {
      const built = await props.build();
      setPhase({ kind: "review", built, rows: props.details?.(built) ?? [] });
    } catch (e) {
      setPhase({ kind: "error", message: errorText(e) });
    }
  };

  const sign = async (built: BuiltTx) => {
    setPhase({ kind: "signing" });
    try {
      await built.sign();
      await built.submit();
      setPhase({ kind: "waiting", txHash: built.txHash });
      await waitConfirmed(built.txHash);
      setPhase({ kind: "done", txHash: built.txHash });
      await refresh();
      props.onDone?.();
    } catch (e) {
      setPhase({ kind: "error", message: errorText(e) });
    }
  };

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
          <button onClick={() => sign(phase.built)}>Sign and submit</button>{" "}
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

function errorText(e: unknown): string {
  const m = (e as { info?: string; message?: string })?.info ?? (e as Error)?.message ?? String(e);
  if (/user (declined|rejected|canceled)|declined/i.test(m)) return "You declined to sign.";
  return m.split("\n")[0]!.slice(0, 300);
}
