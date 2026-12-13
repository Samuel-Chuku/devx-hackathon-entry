import "./pages.css";

import { type ReactNode, useState } from "react";
import { collateral, delivery, type PositionUtxo, type Series, seriesId } from "sworn-off-chain";

import { assetName, explorer } from "../chain";
import { amt, dayText } from "../format";
import { type PromiseEvent, useTxTimes } from "../history";
import { type MarketListing, useMarket } from "../market";
import { type Mine, useMine } from "../mine";
import { PageHead, useShell } from "../shell/Shell";
import { Button, Pill, Segmented } from "../ui/controls";
import { Amount, Empty, ExpiryMini, liveState, Notice, useMinute } from "../ui/display";
import { ArrowUpRight, ChevronDown, Plug } from "../ui/icons";
import { Illustration } from "../ui/Illustration";
import { LoadingRows, RowWithDetail, SeriesCell, TableCard } from "../ui/Table";
import { TxResults, useTx } from "../ui/Tx";
import { useWallet } from "../wallet";
import { MyStats } from "./MyStats";
import { OptionDetails } from "./OptionDetails";
import { StakeCard } from "./StakeCard";

// Portfolio: what this wallet has sworn (positions it wrote), the options it
// holds, and its listings, read from unspent UTxOs; plus what already happened
// (exercises, closes, reclaims) from its recent history. Exercise, Close,
// Reclaim and Cancel work even while Sworn is paused: a pause never freezes
// anyone's funds (design §2.5).

type Tab = "open" | "exercised" | "closed";

const key = (u: { utxo: { input: { txHash: string; outputIndex: number } } }) =>
  `${u.utxo.input.txHash}#${u.utxo.input.outputIndex}`;

export function Portfolio() {
  const { address, contract } = useWallet();
  const { openWallet } = useShell();
  const market = useMarket();
  const mine = useMine(market);
  const [tab, setTab] = useState<Tab>("open");
  const now = BigInt(useMinute());

  const head = (
    <PageHead
      title="Your promises"
      sub="What you have sworn, bought and listed, read from the chain. Exercising, closing and reclaiming work even while Sworn is paused."
      right={
        address ? (
          <Segmented
            label="Show"
            value={tab}
            onChange={setTab}
            options={[
              { value: "open", label: "Open" },
              { value: "exercised", label: "Exercised" },
              { value: "closed", label: "Closed" },
            ]}
          />
        ) : undefined
      }
    />
  );

  if (!address || !contract || !mine) {
    return (
      <div className="sw-col">
        {head}
        <Empty
          art={<Illustration name="wallet" width={160} height={120} />}
          title="Connect a wallet to see your promises."
          body="Your positions, the options you hold and your listings are read straight from the chain."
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

  const positions = market.positions.filter((p) => p.position.writer === mine.me);
  const listings = market.listings.filter((l) => l.listing.seller === mine.me);
  const heldLive: [Series, bigint][] = [];
  const heldExpired: [Series, bigint][] = [];
  for (const [id, n] of mine.held) {
    const s = market.series.get(id);
    if (!s) continue;
    (s.expiry > now ? heldLive : heldExpired).push([s, n]);
  }
  const exercised = mine.events.filter((e) => e.kind === "exercised-yours" || e.kind === "you-exercised");
  const closed = mine.events.filter((e) => e.kind === "closed" || e.kind === "reclaimed");
  const nothing =
    !mine.loading &&
    positions.length === 0 &&
    listings.length === 0 &&
    mine.held.size === 0 &&
    mine.events.length === 0;

  return (
    <div className="sw-col">
      {head}
      <MyStats mine={mine} wallet />
      <StakeCard positions={positions} />
      {mine.error && (
        <Notice>
          {mine.error}{" "}
          <Button size="sm" onClick={mine.reload}>
            Try again
          </Button>
        </Notice>
      )}

      {nothing ? (
        <Empty
          art={<Illustration name="empty" width={160} height={120} />}
          title="Nothing sworn yet."
          body="Write a call on Earn to get paid for ADA you already hold, or buy protection on Protect."
          action={
            <a className="sw-btn sw-btn--ink sw-btn--lg" href="#earn">
              Go to Earn
            </a>
          }
        />
      ) : tab === "open" ? (
        <>
          <PromisesTable positions={positions} mine={mine} loading={mine.loading} />
          <OptionsTable held={heldLive} mine={mine} market={market.positions} loading={mine.loading} />
          <ListingsTable listings={listings} mine={mine} loading={market.loading} />
        </>
      ) : tab === "exercised" ? (
        <EventsTable
          title="Exercised"
          events={exercised}
          positions={market.positions}
          loading={mine.loading}
          empty="No exercises in your last 25 transactions. When a holder exercises your options, or you exercise theirs, it shows here."
        />
      ) : (
        <>
          <EventsTable
            title="Closed and reclaimed"
            events={closed}
            positions={market.positions}
            loading={mine.loading}
            empty="Nothing closed or reclaimed in your last 25 transactions."
          />
          {heldExpired.length > 0 && <ExpiredHeldTable held={heldExpired} />}
        </>
      )}
    </div>
  );
}

// ------------------------------------------------------------ Your promises ---

function PromisesTable({ positions, mine, loading }: { positions: PositionUtxo[]; mine: Mine; loading: boolean }) {
  const times = useTxTimes(positions.map((p) => p.utxo.input.txHash));
  return (
    <TableCard title="Your promises" loading={loading} right={<Pill>{positions.length} position{positions.length === 1 ? "" : "s"}</Pill>}>
      <TxResults prefixes={["portfolio:pos:"]} />
      <table className="sw-table">
        <thead>
          <tr>
            <th>Series</th>
            <th className="sw-num">Locked</th>
            <th className="sw-num">Outstanding</th>
            <th className="sw-num">Expiry</th>
            <th className="sw-act">
              <span className="sw-visually-hidden">Actions</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {loading && positions.length === 0 ? (
            <LoadingRows cols={5} />
          ) : positions.length === 0 ? (
            <tr>
              <td colSpan={5} className="sw-tcard__empty">
                No positions. Write a call on Earn.
              </td>
            </tr>
          ) : (
            positions.map((p) => (
              <PositionRow
                key={key(p)}
                p={p}
                held={mine.held.get(seriesId(p.position.series)) ?? 0n}
                from={times.get(p.utxo.input.txHash)}
                onDone={mine.reload}
              />
            ))
          )}
        </tbody>
      </table>
    </TableCard>
  );
}

function PositionRow({ p, held, from, onDone }: { p: PositionUtxo; held: bigint; from?: number; onDone: () => void }) {
  const { contract } = useWallet();
  const [open, setOpen] = useState(false);
  const now = useMinute();
  const { series, outstanding } = p.position;
  const c = collateral(series);
  const name = assetName(c.unit);
  const locked = outstanding * c.perToken;
  const expired = BigInt(now) >= series.expiry;
  const state = outstanding === 0n || expired ? "closed" : liveState(series.expiry, now);
  const reclaimable = outstanding === 0n || expired;
  const units = held < outstanding ? held : outstanding;

  const reclaim = useTx({
    label: locked > 0n ? `Reclaim ${amt(locked, name, 0)}` : "Reclaim deposit",
    variant: "ink",
    size: "sm",
    block: false,
    build: () => contract!.reclaim([p]),
    details: () => [
      { label: "Collateral back to you", value: amt(locked, name) },
      { label: "Options still outstanding", value: `${outstanding} (worthless after expiry)` },
    ],
    doneText: () => `Reclaimed. ${amt(locked, name)} is back in your wallet.`,
    doneArt: "none",
    onDone,
    slot: `portfolio:pos:reclaim:${seriesId(series)}`,
  });
  const close = useTx({
    label: "Close early",
    variant: "white",
    size: "sm",
    block: false,
    disabledReason:
      units === 0n ? "You hold none of this series. Cancel its listing first to get your options back." : undefined,
    build: () => contract!.close(p, units),
    details: () => [
      { label: "Your options burned", value: units.toString() },
      { label: "Collateral released to you", value: amt(units * c.perToken, name) },
    ],
    doneText: () =>
      `Closed early. ${units} option${units === 1n ? "" : "s"} burned and ${amt(units * c.perToken, name)} released to your wallet.`,
    doneArt: "none",
    onDone,
    slot: `portfolio:pos:close:${seriesId(series)}`,
  });

  return (
    <RowWithDetail
      cols={5}
      closed={state === "closed"}
      regions={[
        open && <OptionDetails key="details" s={series} positions={[p]} policyId={contract!.policyId} as="writer" />,
        reclaim.region,
        close.region,
      ]}
      cells={
        <>
          <td>
            <DetailsToggle open={open} onToggle={() => setOpen(!open)}>
              <SeriesCell s={series} closed={expired} />
            </DetailsToggle>
          </td>
          <td className="sw-num">
            <Amount value={locked} unit={name} promise={state === "live" || state === "expiring"} closed={state === "closed"} />
            {state === "expiring" && (
              <span className="sw-sub">
                <Pill tone="live">Expiring</Pill>
              </span>
            )}
          </td>
          <td className="sw-num">
            {outstanding.toString()}
            <span className="sw-sub">{held > 0n ? `${held} held by you` : "options"}</span>
          </td>
          <td className="sw-num">
            <ExpiryMini
              from={from}
              expiry={series.expiry}
              state={state}
              text={outstanding === 0n && !expired ? `None outstanding · ends ${dayText(series.expiry)}` : undefined}
            />
          </td>
          <td className="sw-act">{reclaimable ? reclaim.button : close.button}</td>
        </>
      }
    />
  );
}

// ------------------------------------------------------------- Your options ---

function OptionsTable({
  held,
  mine,
  market,
  loading,
}: {
  held: [Series, bigint][];
  mine: Mine;
  market: PositionUtxo[];
  loading: boolean;
}) {
  const firstTx = (s: Series) => market.find((p) => seriesId(p.position.series) === seriesId(s))?.utxo.input.txHash;
  const times = useTxTimes(held.map(([s]) => firstTx(s) ?? "").filter(Boolean));
  return (
    <TableCard title="Your options" loading={loading}>
      {/* A cancelled listing's options come back here, so its result does too. */}
      <TxResults prefixes={["portfolio:held:", "portfolio:listing:"]} />
      <table className="sw-table">
        <thead>
          <tr>
            <th>Series</th>
            <th className="sw-num">Held</th>
            <th className="sw-num">Exercise cost</th>
            <th className="sw-num">Expiry</th>
            <th className="sw-act">
              <span className="sw-visually-hidden">Actions</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {loading && held.length === 0 ? (
            <LoadingRows cols={5} />
          ) : held.length === 0 ? (
            <tr>
              <td colSpan={5} className="sw-tcard__empty">
                No live options. Buy some on Market, or protection on Protect.
              </td>
            </tr>
          ) : (
            held.map(([s, n]) => {
              const id = seriesId(s);
              const maxOut = market
                .filter((p) => seriesId(p.position.series) === id)
                .reduce((m, p) => (p.position.outstanding > m ? p.position.outstanding : m), 0n);
              const tx = firstTx(s);
              return (
                <HeldRow key={id} s={s} held={n} maxOut={maxOut} from={tx ? times.get(tx) : undefined} onDone={mine.reload} positions={market} />
              );
            })
          )}
        </tbody>
      </table>
    </TableCard>
  );
}

function HeldRow({
  s,
  held,
  maxOut,
  from,
  onDone,
  positions,
}: {
  s: Series;
  held: bigint;
  maxOut: bigint;
  from?: number;
  onDone: () => void;
  positions: PositionUtxo[];
}) {
  const { contract, balances } = useWallet();
  const [open, setOpen] = useState(false);
  const now = useMinute();
  const d = delivery(s);
  const c = collateral(s);
  // One Position per exercise: at most what the fullest Position of the series still has outstanding.
  const units = held < maxOut ? held : maxOut;
  const pay = units * d.perToken;
  const get = units * c.perToken;
  const state = liveState(s.expiry, now);

  const exercise = useTx({
    label: `Exercise ${units}`,
    variant: "promise",
    size: "sm",
    block: false,
    disabledReason:
      state === "closed"
        ? `This option expired at ${dayText(s.expiry)}. You can't exercise it any more.`
        : units === 0n
          ? "No position of this series has options outstanding."
          : (balances.get(d.unit) ?? 0n) < pay
            ? `Not enough ${assetName(d.unit)}: exercising ${units} needs ${amt(pay, assetName(d.unit))}.`
            : undefined,
    build: async () => {
      const pos = await contract!.positionFor(s, units);
      if (!pos) throw new Error("No position of this series has that many options outstanding. Try fewer.");
      return contract!.exercise(pos, units);
    },
    details: () => [
      { label: "You pay the writer", value: amt(pay, assetName(d.unit)) },
      { label: "You receive from the locked collateral", value: amt(get, assetName(c.unit)) },
      { label: "Options burned", value: units.toString() },
    ],
    doneText: () => `Exercised ${units}. You paid ${amt(pay, assetName(d.unit))} and received ${amt(get, assetName(c.unit))}.`,
    doneArt: "exercise",
    onDone,
    slot: `portfolio:held:exercise:${seriesId(s)}`,
  });

  return (
    <RowWithDetail
      cols={5}
      regions={[
        open && <OptionDetails key="details" s={s} held={held} positions={positions} policyId={contract!.policyId} as="holder" />,
        exercise.region,
      ]}
      cells={
        <>
          <td>
            <DetailsToggle open={open} onToggle={() => setOpen(!open)}>
              <SeriesCell s={s} />
            </DetailsToggle>
          </td>
          <td className="sw-num">
            {held.toString()}
            <span className="sw-sub">covers {amt(held * s.unitSize, "ADA", 0)}</span>
          </td>
          <td className="sw-num">
            {amt(held * d.perToken, assetName(d.unit))}
            <span className="sw-sub">gets you {amt(held * c.perToken, assetName(c.unit))}</span>
          </td>
          <td className="sw-num">
            <ExpiryMini from={from} expiry={s.expiry} state={state} />
          </td>
          <td className="sw-act">
            {state === "closed" ? null : units === 0n ? <span className="sw-sub">Nothing left to exercise</span> : exercise.button}
          </td>
        </>
      }
    />
  );
}

// ------------------------------------------------------------ Your listings ---

function ListingsTable({ listings, mine, loading }: { listings: MarketListing[]; mine: Mine; loading: boolean }) {
  if (!loading && listings.length === 0) return null;
  return (
    <TableCard title="Your listings" loading={loading}>
      <table className="sw-table">
        <thead>
          <tr>
            <th>Series</th>
            <th className="sw-num">Options</th>
            <th className="sw-num">Price each</th>
            <th className="sw-num">Total</th>
            <th className="sw-act">
              <span className="sw-visually-hidden">Actions</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {loading && listings.length === 0 ? (
            <LoadingRows cols={5} />
          ) : (
            listings.map((l) => <ListingRow key={key(l)} l={l} onDone={mine.reload} />)
          )}
        </tbody>
      </table>
    </TableCard>
  );
}

function ListingRow({ l, onDone }: { l: MarketListing; onDone: () => void }) {
  const { contract } = useWallet();
  const price = assetName(l.listing.priceAsset);
  const cancel = useTx({
    label: "Cancel listing",
    variant: "white",
    size: "sm",
    block: false,
    build: () => contract!.cancel(l),
    details: () => [{ label: "Options back to your wallet", value: l.units.toString() }],
    doneText: () => `Listing cancelled. ${l.units} option${l.units === 1n ? " is" : "s are"} back in your wallet.`,
    doneArt: "none",
    onDone,
    slot: `portfolio:listing:cancel:${key(l)}`,
  });
  return (
    <RowWithDetail
      cols={5}
      regions={[cancel.region]}
      cells={
        <>
          <td>
            {l.series ? <SeriesCell s={l.series} /> : <span className="sw-mono">{l.listing.option.slice(56, 68)}…</span>}
          </td>
          <td className="sw-num">{l.units.toString()}</td>
          <td className="sw-num">{amt(l.listing.pricePerUnit, price)}</td>
          <td className="sw-num">{amt(l.listing.pricePerUnit * l.units, price)}</td>
          <td className="sw-act">{cancel.button}</td>
        </>
      }
    />
  );
}

// ------------------------------------------------------------------ history ---

const EVENT_TEXT: Record<PromiseEvent["kind"], { text: string; pill: ReactNode; tone: "exercised" | "closed" }> = {
  "exercised-yours": { text: "A holder exercised your options", pill: "Exercised ✓", tone: "exercised" },
  "you-exercised": { text: "You exercised", pill: "Exercised ✓", tone: "exercised" },
  closed: { text: "You closed early", pill: "Closed", tone: "closed" },
  reclaimed: { text: "You reclaimed the collateral", pill: "Reclaimed", tone: "closed" },
};

function EventsTable({
  title,
  events,
  positions,
  loading,
  empty,
}: {
  title: string;
  events: PromiseEvent[];
  positions: PositionUtxo[];
  loading: boolean;
  empty: string;
}) {
  return (
    <TableCard title={title} loading={loading} right={<Pill>Last 25 transactions</Pill>}>
      <table className="sw-table">
        <thead>
          <tr>
            <th>Series</th>
            <th>What happened</th>
            <th className="sw-num">Options</th>
            <th className="sw-num">Collateral moved</th>
            <th className="sw-num">When</th>
            <th className="sw-act">
              <span className="sw-visually-hidden">Transaction</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {loading && events.length === 0 ? (
            <LoadingRows cols={6} />
          ) : events.length === 0 ? (
            <tr>
              <td colSpan={6} className="sw-tcard__empty">
                {empty}
              </td>
            </tr>
          ) : (
            events.map((e, i) => <EventRow key={`${e.txHash}-${i}`} e={e} positions={positions} />)
          )}
        </tbody>
      </table>
    </TableCard>
  );
}

function ExpiredHeldTable({ held }: { held: [Series, bigint][] }) {
  return (
    <TableCard title="Expired options you hold">
      <table className="sw-table">
        <thead>
          <tr>
            <th>Series</th>
            <th className="sw-num">Held</th>
            <th className="sw-num">Status</th>
          </tr>
        </thead>
        <tbody>
          {held.map(([s, n]) => (
            <tr key={seriesId(s)} className="sw-row sw-row--closed">
              <td>
                <SeriesCell s={s} closed />
              </td>
              <td className="sw-num">{n.toString()}</td>
              <td className="sw-num">
                <Pill tone="closed">Expired</Pill>
                <span className="sw-sub">Not exercised. They can no longer be used.</span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </TableCard>
  );
}

/** The series cell as a button that opens the row's details (OptionDetails). */
function DetailsToggle({ open, onToggle, children }: { open: boolean; onToggle: () => void; children: ReactNode }) {
  return (
    <button type="button" className="sw-rowtoggle" aria-expanded={open} onClick={onToggle} title={open ? "Hide details" : "Show details"}>
      {children}
      <ChevronDown size={16} className="sw-rowtoggle__chev" />
    </button>
  );
}

/** One past event (exercised, closed, reclaimed); its series opens the option's details. */
function EventRow({ e, positions }: { e: PromiseEvent; positions: PositionUtxo[] }) {
  const { contract } = useWallet();
  const [open, setOpen] = useState(false);
  const t = EVENT_TEXT[e.kind];
  return (
    <RowWithDetail
      cols={6}
      closed={t.tone === "closed"}
      regions={[
        open && (
          <OptionDetails
            key="details"
            s={e.series}
            positions={positions}
            policyId={contract!.policyId}
            as="holder"
            past={`${t.text}: ${e.units} option${e.units === 1n ? "" : "s"}, ${amt(e.amount, assetName(e.unit))} of collateral moved, ${dayText(e.time)}.`}
          />
        ),
      ]}
      cells={
        <>
          <td>
            <DetailsToggle open={open} onToggle={() => setOpen(!open)}>
              <SeriesCell s={e.series} />
            </DetailsToggle>
          </td>
          <td>
            <Pill tone={t.tone}>{t.pill}</Pill>
            <span className="sw-sub">{t.text}</span>
          </td>
          <td className="sw-num">{e.units.toString()}</td>
          <td className="sw-num">{amt(e.amount, assetName(e.unit))}</td>
          <td className="sw-num">{dayText(e.time)}</td>
          <td className="sw-act">
            <a className="sw-btn sw-btn--ghost sw-btn--sm" href={explorer(e.txHash)} target="_blank" rel="noreferrer">
              View tx <ArrowUpRight size={14} />
            </a>
          </td>
        </>
      }
    />
  );
}
