import "./pages.css";

import { useEffect, useState } from "react";
import { paymentKeyHashOf } from "sworn-off-chain";

import { explorer } from "../chain";
import { amt, seriesLabel } from "../format";
import { type Activity as Entry, activityFrom, HISTORY, recentTxs } from "../history";
import { PageHead, useShell } from "../shell/Shell";
import { Button, Pill, type PillTone } from "../ui/controls";
import { Empty, Notice } from "../ui/display";
import { ArrowUpRight, Wallet } from "../ui/icons";
import { Illustration } from "../ui/Illustration";
import { LoadingRows, TableCard } from "../ui/Table";
import { useWallet } from "../wallet";

// Activity: the connected wallet's transactions, newest first, each in plain
// words with what it changed in the wallet and a link to it. Read from the
// wallet's history on Demeter; refreshed after every transaction it signs.

const plural = (n: bigint | undefined, one: string, many = `${one}s`) => `${n ?? 0n} ${n === 1n ? one : many}`;

function describe(a: Entry): { pill: string; tone: PillTone; text: string } {
  const kind = a.series?.kind;
  switch (a.kind) {
    case "wrote":
      return { pill: "Wrote", tone: kind ?? "neutral", text: `Wrote and listed ${plural(a.units, kind === "put" ? "put" : "call")}` };
    case "listed":
      return { pill: "Listed", tone: "neutral", text: `Listed ${plural(a.units, "option")} for sale` };
    case "bought":
      return { pill: "Bought", tone: "neutral", text: `Bought ${plural(a.units, "option")}` };
    case "sold":
      return { pill: "Sold", tone: "neutral", text: `Sold ${plural(a.units, "option")}; the premium was paid to you` };
    case "cancelled":
      return { pill: "Cancelled", tone: "closed", text: `Cancelled a listing; ${plural(a.units, "option")} back to you` };
    case "exercised":
      return { pill: "Exercised ✓", tone: "exercised", text: `You exercised ${plural(a.units, "option")}` };
    case "exercised-yours":
      return { pill: "Exercised ✓", tone: "exercised", text: `A holder exercised ${plural(a.units, "option")} you wrote` };
    case "closed":
      return { pill: "Closed", tone: "closed", text: `Closed ${plural(a.units, "option")} early` };
    case "reclaimed":
      return { pill: "Reclaimed", tone: "closed", text: "Reclaimed the collateral after expiry" };
    case "fee":
      return { pill: "Fee", tone: "neutral", text: `Received the protocol fee on a sale of ${plural(a.units, "option")}` };
    case "faucet":
      return { pill: "Test dollars", tone: "neutral", text: "Got test dollars from the faucet" };
    default:
      return { pill: "Other", tone: "neutral", text: "Another transaction from this wallet" };
  }
}

/** "−18.28 ADA · +2 options": the wallet's net change, fee and deposits included. */
function change(a: Entry): string {
  const sign = (n: bigint) => (n > 0n ? "+" : "−");
  const abs = (n: bigint) => (n < 0n ? -n : n);
  const parts: string[] = [];
  if (a.ada !== 0n) parts.push(`${sign(a.ada)}${amt(abs(a.ada), "ADA")}`);
  if (a.tusd !== 0n) parts.push(`${sign(a.tusd)}${amt(abs(a.tusd), "tUSD")}`);
  if (a.options !== 0n) parts.push(`${sign(a.options)}${plural(abs(a.options), "option")}`);
  return parts.join(" · ") || "No change";
}

const when = (ms: number) =>
  new Date(ms).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

export function Activity() {
  const { address, addresses, contract, epoch } = useWallet();
  const { openWallet } = useShell();
  const [rows, setRows] = useState<Entry[]>();
  const [error, setError] = useState<string>();
  const [tick, setTick] = useState(0);

  useEffect(() => {
    if (!address || !contract) return;
    let live = true;
    setError(undefined);
    // Fresh on open, and again whenever this wallet's transactions settle.
    recentTxs(address, true)
      .then((txs) => live && setRows(activityFrom(txs, addresses, paymentKeyHashOf(address), contract.policyId, contract.listingAddress())))
      .catch((e: Error) => live && setError(e.message));
    return () => {
      live = false;
    };
  }, [address, addresses, contract, epoch, tick]);

  const head = (
    <PageHead
      title="Your activity"
      sub="Every transaction from this wallet, newest first: what it did, what it changed in your wallet, and a link to it."
    />
  );

  if (!address || !contract) {
    return (
      <div className="sw-col">
        {head}
        <Empty
          art={<Illustration name="wallet" width={160} height={120} />}
          title="Connect a wallet to see your activity."
          body="Your transactions are read from the chain: writes, purchases, sales, exercises, closes, reclaims and test dollars."
          action={
            <Button variant="ink" size="lg" onClick={openWallet}>
              <Wallet />
              Connect wallet
            </Button>
          }
        />
      </div>
    );
  }

  return (
    <div className="sw-col">
      {head}
      {error && (
        <Notice>
          {error}{" "}
          <Button size="sm" onClick={() => setTick((t) => t + 1)}>
            Try again
          </Button>
        </Notice>
      )}
      {rows && rows.length === 0 ? (
        <Empty
          art={<Illustration name="empty" width={160} height={120} />}
          title="No activity yet."
          body="Get test dollars from the sidebar, then write a call on Earn or buy one on Market. Every transaction shows up here."
          action={
            <a className="sw-btn sw-btn--ink sw-btn--lg" href="#earn">
              Go to Earn
            </a>
          }
        />
      ) : (
        <TableCard title="Transactions" loading={!rows && !error} right={<Pill>Last {HISTORY} transactions</Pill>}>
          <table className="sw-table">
            <thead>
              <tr>
                <th>When</th>
                <th>What happened</th>
                <th className="sw-num">Change to your wallet</th>
                <th className="sw-act">
                  <span className="sw-visually-hidden">Transaction</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {!rows ? (
                <LoadingRows cols={4} />
              ) : (
                rows.map((a) => {
                  const d = describe(a);
                  return (
                    <tr key={a.hash} className={`sw-row${d.tone === "closed" ? " sw-row--closed" : ""}`}>
                      <td>
                        <span className="sw-series__name">{when(a.time)}</span>
                      </td>
                      <td>
                        <div className="sw-activity">
                          <Pill tone={d.tone}>{d.pill}</Pill>
                          <div>
                            <span className="sw-activity__text">{d.text}</span>
                            {a.series && <span className="sw-sub">{seriesLabel(a.series)}</span>}
                          </div>
                        </div>
                      </td>
                      <td className="sw-num">{change(a)}</td>
                      <td className="sw-act">
                        <a className="sw-btn sw-btn--ghost sw-btn--sm" href={explorer(a.hash)} target="_blank" rel="noreferrer">
                          View tx <ArrowUpRight size={14} />
                        </a>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </TableCard>
      )}
    </div>
  );
}
