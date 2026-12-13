import "./pages.css";

import { useEffect, useRef, useState } from "react";
import { paymentKeyHashOf } from "sworn-off-chain";

import { dollarsText, explorer } from "../chain";
import { amt, seriesLabel } from "../format";
import {
  type Activity as Entry,
  ACTIVITY_PAGE,
  type ActivityFilter,
  activityFrom,
  ALL_ACTIVITY,
  matchesActivity,
  txPage,
} from "../history";
import { useMarket } from "../market";
import { PageHead, useShell } from "../shell/Shell";
import { Button, FilterPills, Pill, type PillTone } from "../ui/controls";
import { Empty, Notice } from "../ui/display";
import { ArrowUpRight, ChevronLeft, ChevronRight, Filter, Plug } from "../ui/icons";
import { Illustration } from "../ui/Illustration";
import { LoadingRows, TableCard } from "../ui/Table";
import { useWallet } from "../wallet";

// Activity: the connected wallet's transactions, newest first, each in plain
// words with what it changed in the wallet and a link to it. Read from the
// wallet's history on Demeter, ACTIVITY_PAGE transactions at a time as the
// user pages back; read afresh after every transaction it signs.

/** Chain pages read per click at most, so a narrow filter cannot read the whole history in one go. */
const MAX_READS = 4;

const OPTION_FILTERS: { value: ActivityFilter["option"]; label: string }[] = [
  { value: "all", label: "All options" },
  { value: "call", label: "Calls" },
  { value: "put", label: "Puts" },
];

const WHAT_FILTERS: { value: ActivityFilter["what"]; label: string }[] = [
  { value: "all", label: "Everything" },
  { value: "written", label: "Written" },
  { value: "bought", label: "Bought" },
  { value: "sold", label: "Sold" },
  { value: "exercised", label: "Exercised" },
  { value: "closed", label: "Closed, reclaimed, cancelled" },
  { value: "fee", label: "Fees" },
  { value: "faucet", label: "Test dollars" },
];

type Loaded = { entries: Entry[]; pages: number; end: boolean };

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
      return { pill: "Test dollars", tone: "neutral", text: `Received test dollars: ${dollarsText(a.dollars)}` };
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
  if (dollarsText(a.dollars)) parts.push(dollarsText(a.dollars, 2, true));
  if (a.options !== 0n) parts.push(`${sign(a.options)}${plural(abs(a.options), "option")}`);
  return parts.join(" · ") || "No change";
}

const when = (ms: number) =>
  new Date(ms).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

export function Activity() {
  const { address, addresses, contract, epoch } = useWallet();
  const { openWallet } = useShell();
  const [loaded, setLoaded] = useState<Loaded>();
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [tick, setTick] = useState(0);
  const [page, setPage] = useState(0);
  const [filter, setFilter] = useState<ActivityFilter>(ALL_ACTIVITY);
  const [filtering, setFiltering] = useState(false);
  // Bumped on every fresh start, so a read that finishes late is ignored.
  const run = useRef(0);
  // Listing transactions carry only the series id; the terms come from the market.
  const market = useMarket();
  const withSeries = (a: Entry): Entry => (a.series || !a.seriesId ? a : { ...a, series: market.series.get(a.seriesId) });
  const passes = (a: Entry, f: ActivityFilter) => matchesActivity(withSeries(a), f);

  const shown = (l: Loaded | undefined) => (l ? l.entries.map(withSeries).filter((a) => matchesActivity(a, filter)) : []);

  // Reads older chain pages until `want` entries pass the filter, or the
  // history ends, or MAX_READS pages have been read.
  const more = async (from: Loaded, want: number, f: ActivityFilter): Promise<Loaded> => {
    let l = from;
    for (let i = 0; i < MAX_READS && !l.end && l.entries.filter((a) => passes(a, f)).length < want; i++) {
      const txs = await txPage(address!, l.pages + 1);
      const seen = new Set(l.entries.map((a) => a.hash));
      const fresh = activityFrom(txs, addresses, paymentKeyHashOf(address!), contract!.policyId, contract!.listingAddress());
      l = { entries: [...l.entries, ...fresh.filter((a) => !seen.has(a.hash))], pages: l.pages + 1, end: txs.length < ACTIVITY_PAGE };
    }
    return l;
  };

  const load = async (from: Loaded, want: number, f: ActivityFilter) => {
    const id = run.current;
    setBusy(true);
    setError(undefined);
    try {
      const l = await more(from, want, f);
      if (id === run.current) setLoaded(l);
      return l;
    } catch (e) {
      if (id === run.current) setError((e as Error).message);
    } finally {
      if (id === run.current) setBusy(false);
    }
  };

  // Fresh on open, and again whenever this wallet's transactions settle.
  useEffect(() => {
    if (!address || !contract) return;
    run.current++;
    setLoaded(undefined);
    setPage(0);
    // One more than a page, so Next knows whether there is anything after it.
    void load({ entries: [], pages: 0, end: false }, ACTIVITY_PAGE + 1, filter);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [address, addresses, contract, epoch, tick]);

  const applyFilter = (f: ActivityFilter) => {
    setFilter(f);
    setPage(0);
    if (loaded) void load(loaded, ACTIVITY_PAGE + 1, f);
  };

  const next = async () => {
    if (!loaded) return;
    const l = await load(loaded, (page + 2) * ACTIVITY_PAGE + 1, filter);
    if (l && l.entries.filter((a) => passes(a, filter)).length > (page + 1) * ACTIVITY_PAGE) setPage(page + 1);
  };

  const rows = loaded ? shown(loaded) : undefined;
  const view = rows?.slice(page * ACTIVITY_PAGE, (page + 1) * ACTIVITY_PAGE);
  const hasNext = !!rows && (rows.length > (page + 1) * ACTIVITY_PAGE || !loaded!.end);
  const active = (filter.option !== "all" ? 1 : 0) + (filter.what !== "all" ? 1 : 0);
  const unfiltered = active === 0;

  const head = (
    <PageHead
      title="Your activity"
      sub="Every transaction from this wallet, newest first: what it did, what it changed in your wallet, and a link to it. Twelve to a page."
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
              <Plug />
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
      {rows && rows.length === 0 && unfiltered && loaded!.end ? (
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
        <TableCard
          title="Transactions"
          loading={!rows && !error}
          right={
            <Button
              size="sm"
              variant={filtering || active ? "ink" : "white"}
              aria-expanded={filtering}
              aria-controls="sw-activity-filter"
              onClick={() => setFiltering((v) => !v)}
            >
              <Filter size={16} />
              {active ? `Filter · ${active}` : "Filter"}
            </Button>
          }
        >
          {filtering && (
            <div className="sw-afilter" id="sw-activity-filter">
              <FilterPills label="Options" options={OPTION_FILTERS} value={filter.option} onChange={(option) => applyFilter({ ...filter, option })} />
              <FilterPills label="What happened" options={WHAT_FILTERS} value={filter.what} onChange={(what) => applyFilter({ ...filter, what })} />
              {!unfiltered && (
                <button type="button" className="sw-btn sw-btn--ghost sw-btn--sm" onClick={() => applyFilter(ALL_ACTIVITY)}>
                  Clear filter
                </button>
              )}
            </div>
          )}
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
              {!view ? (
                <LoadingRows cols={4} />
              ) : view.length === 0 ? (
                <tr>
                  <td colSpan={4} className="sw-tcard__empty">
                    {busy
                      ? "Reading older transactions…"
                      : `Nothing matches this filter in the ${loaded!.entries.length} transactions read so far.${loaded!.end ? "" : " Next reads further back."}`}
                  </td>
                </tr>
              ) : (
                view.map((a) => {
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
          {rows && (rows.length > 0 || !loaded!.end) && (
            <div className="sw-pager">
              <span className="sw-pager__where">
                {view && view.length > 0
                  ? `${page * ACTIVITY_PAGE + 1}–${page * ACTIVITY_PAGE + view.length}${loaded!.end ? ` of ${rows.length}` : ""}`
                  : "—"}
                {busy && <> · Reading…</>}
              </span>
              <div className="sw-pager__btns">
                <Button size="sm" disabled={page === 0 || busy} onClick={() => setPage(page - 1)}>
                  <ChevronLeft size={16} />
                  Previous
                </Button>
                <Button size="sm" disabled={!hasNext || busy} onClick={() => void next()}>
                  Next
                  <ChevronRight size={16} />
                </Button>
              </div>
            </div>
          )}
        </TableCard>
      )}
    </div>
  );
}
