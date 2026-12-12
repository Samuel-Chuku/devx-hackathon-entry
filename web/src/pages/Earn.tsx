import "./pages.css";

import type { BuiltTx } from "@meshsdk/core";
import { useMemo, useState } from "react";
import { type Series, termsError } from "sworn-off-chain";

import { MIN_ORDER, QUOTE } from "../chain";
import { labelled } from "../cost";
import { amt, BASE, dayText, parse6, parseStrike, relText, strikeUsd, usd, usdFine } from "../format";
import { useMarket } from "../market";
import { useMine } from "../mine";
import { useAdaPrice } from "../price";
import { PageHead, useShell } from "../shell/Shell";
import { AmountInput, Button, Chips, Field } from "../ui/controls";
import { ChoiceCards, StatBlock } from "../ui/cards";
import { Amount, Card, KpiStrip, LoadingNum } from "../ui/display";
import { ChartPie, Check, HandCoins, Umbrella, Wallet } from "../ui/icons";
import { Ticket } from "../ui/Ticket";
import { TxAction } from "../ui/Tx";
import { useWallet } from "../wallet";

// Earn (design §0): write covered calls and list them for sale, in ONE
// transaction. The ADA is locked in a Position at the writer's own stake key,
// so it keeps staking. Buyers pay the premium to the writer, less the 10% fee.

const SPLITS = [1, 5, 10, 20] as const;
const EXPIRIES = [
  { key: "1h", ms: 3_600_000 },
  { key: "1d", ms: 86_400_000 },
  { key: "7d", ms: 7 * 86_400_000 },
  { key: "14d", ms: 14 * 86_400_000 },
  { key: "30d", ms: 30 * 86_400_000 },
] as const;
type ExpiryKey = (typeof EXPIRIES)[number]["key"];

/** Expiry for a chip: 1h to the next 5 minutes, longer ones to the next full hour. */
function expiryAt(key: ExpiryKey, from = Date.now()): number {
  const ms = EXPIRIES.find((e) => e.key === key)!.ms;
  const step = key === "1h" ? 5 * 60_000 : 3_600_000;
  return Math.ceil((from + ms) / step) * step;
}

/** Strike suggestions above the current price (calls are written out of the money). */
function strikeChoices(price: number | undefined): { value: string; sub?: string }[] {
  if (!price) return ["0.50", "0.60", "0.80", "1.00"].map((value) => ({ value }));
  return [1.1, 1.2, 1.3, 1.5].map((m) => ({
    value: (Math.ceil(price * m * 100) / 100).toFixed(2),
    sub: `+${Math.round((m - 1) * 100)}%`,
  }));
}

const ada = (n: bigint) => Number(n) / Number(BASE);

export function Earn() {
  const { contract, settings, address, hasStakeKey, balances } = useWallet();
  const { openWallet } = useShell();
  const market = useMarket();
  const mine = useMine(market);
  const price = useAdaPrice();

  const [sizeText, setSizeText] = useState("1000");
  const [split, setSplit] = useState<number>(5);
  const choices = strikeChoices(price);
  const [strikePick, setStrikePick] = useState<string>();
  const strikeText = strikePick ?? choices[1]!.value;
  const [expiryKey, setExpiryKey] = useState<ExpiryKey>("7d");
  const [expiryMs, setExpiryMs] = useState(() => expiryAt("7d"));
  const [premiumText, setPremiumText] = useState("25");
  const [locked, setLocked] = useState(false);

  const feeBps = settings?.current.feeBps ?? 1000n;
  const adaBal = balances.get("lovelace") ?? 0n;
  const n = BigInt(split);
  const size = parse6(sizeText);
  const k = parseStrike(strikeText)!;
  const premium = parse6(premiumText);
  const perOption = premium !== null ? premium / n : null;
  const total = perOption !== null ? perOption * n : null; // what is actually listed
  const net = total !== null ? total - (total * feeBps) / 10_000n : 0n;

  const series: Series | null =
    size && size > 0n && size % n === 0n
      ? { kind: "call", underlying: "lovelace", quote: QUOTE, ...k, unitSize: size / n, expiry: BigInt(expiryMs) }
      : null;

  const sizeError =
    size === null || size <= 0n
      ? "Enter how much ADA to lock."
      : size % n !== 0n
        ? `${amt(size, "ADA", 0)} does not split evenly into ${split} options. Pick another size or split.`
        : series && termsError(series)
          ? "That size and strike do not settle in whole tUSD units. Adjust the size."
          : address && size > adaBal
            ? `Not enough ADA: your wallet holds ${amt(adaBal, "ADA")}.`
            : undefined;
  const premiumError =
    premium === null || premium <= 0n
      ? "Enter the premium you ask."
      : total! < MIN_ORDER.ada
        ? `Ask at least ${amt(MIN_ORDER.ada, "ADA", 0)} in total, the minimum order.`
        : undefined;

  const reason = settings?.current.paused
    ? "Sworn is paused. Writing is off for now."
    : !hasStakeKey
      ? "This wallet address has no stake key. Writing needs one, so your ADA keeps staking to you."
      : sizeError || premiumError
        ? "Fix the highlighted field first."
        : expiryMs < Date.now() + 10 * 60_000
          ? "Pick an expiry at least 10 minutes away."
          : undefined;

  // Payoff at expiry, in ADA, against simply holding the ADA: the premium is
  // kept; above the strike the ADA is sold at the strike (upside given up).
  const K = Number(k.strikeNum) / Number(k.strikeDen);
  const sizeAda = size ? ada(size) : 0;
  const netAda = ada(net);
  const pl = (p: number) => netAda - sizeAda * Math.max(0, 1 - K / p);
  const breakeven = sizeAda > netAda ? K / (1 - netAda / sizeAda) : undefined;

  const kpis = useMemo(() => {
    const now = BigInt(Date.now());
    const calls = market.positions.filter((p) => p.position.series.kind === "call" && p.position.series.expiry > now);
    const lockedAda = calls.reduce((s, p) => s + p.position.outstanding * p.position.series.unitSize, 0n);
    const listings = market.listings.filter((l) => l.series?.kind === "call" && l.series.expiry > now).length;
    return { lockedAda, listings };
  }, [market.positions, market.listings]);

  const details = (built: BuiltTx) => {
    const position = labelled(built, "position");
    const listing = labelled(built, "listing");
    return [
      { label: "Locked in your position, still staking to you", value: amt(position.lovelace ?? 0n, "ADA") },
      { label: "Listing deposit, back when the listing closes", value: amt(listing.lovelace ?? 0n, "ADA") },
      { label: `Options listed at ${amt(perOption!, "ADA")} each`, value: split.toString() },
    ];
  };

  const sentence = (
    <>
      Get paid <b>{amt(net, "ADA")}</b> as your options sell, to sell <b>{amt(size ?? 0n, "ADA", 0)}</b> at{" "}
      <b>{strikeUsd(k.strikeNum, k.strikeDen)}</b> any time before <b>{dayText(expiryMs)}</b>.
    </>
  );

  return (
    <div className="sw-tradegrid">
      <div className="sw-col">
        <PageHead
          title="Get paid on ADA you hold"
          sub="Write a covered call: lock ADA, list options on it, and collect the premium as they sell. Your ADA keeps staking the whole time."
        />
        <ChoiceCards selected="earn" />
        <div className="sw-stats">
          <StatBlock
            icon={<ChartPie size={16} />}
            label="Locked now"
            value={
              !mine ? (
                "—"
              ) : mine.loading ? (
                <LoadingNum />
              ) : (
                // Orange only when it is collateral of this wallet's live positions.
                <Amount size="lg" value={mine.lockedAda} unit="ADA" minDec={0} promise={mine.livePositions > 0} />
              )
            }
            foot={
              !mine
                ? "Connect a wallet to see yours"
                : mine.loading
                  ? "Reading the chain…"
                  : mine.livePositions === 0
                    ? "Nothing sworn yet"
                    : `${mine.livePositions} live position${mine.livePositions === 1 ? "" : "s"}${mine.lockedTusd > 0n ? ` · ${amt(mine.lockedTusd, "tUSD", 0)} in puts` : ""}`
            }
          />
          <StatBlock
            tint="call"
            icon={<HandCoins size={16} />}
            label="Premium earned"
            value={
              !mine ? "—" : mine.loading ? <LoadingNum /> : <Amount size="lg" value={mine.earnedAda} unit="ADA" />
            }
            foot={
              !mine
                ? "Connect a wallet to see yours"
                : mine.loading
                  ? "Reading the chain…"
                  : `Paid to you by buyers${mine.earnedTusd > 0n ? ` · ${amt(mine.earnedTusd, "tUSD")}` : ""}, last 25 transactions`
            }
          />
          <StatBlock
            tint="put"
            icon={<Umbrella size={16} />}
            label="Protection held"
            value={
              !mine ? "—" : mine.loading ? <LoadingNum /> : <Amount size="lg" value={mine.putsCoverAda} unit="ADA" minDec={0} />
            }
            foot={
              !mine
                ? "Connect a wallet to see yours"
                : mine.loading
                  ? "Reading the chain…"
                  : mine.puts === 0n
                    ? "No live puts held"
                    : `${mine.puts.toString()} live put${mine.puts === 1n ? "" : "s"}`
            }
          />
        </div>
        <KpiStrip
          items={[
            { label: "ADA locked in calls", value: market.loading ? <LoadingNum /> : amt(kpis.lockedAda, "ADA", 0) },
            { label: "Call listings", value: market.loading ? <LoadingNum /> : kpis.listings.toString() },
            { label: "ADA price", value: price ? usd(price) : "Unavailable" },
            { label: "Fee", value: `${Number(feeBps) / 100}% of premium` },
          ]}
        />
        <Card title="How a covered call works">
          <ol className="sw-steps">
            <li>
              <span className="sw-steps__n">1</span>
              <div>
                <div className="sw-steps__t">Lock and list</div>
                <div className="sw-steps__b">
                  Your ADA moves into a position at your own stake key, so it keeps earning staking rewards. The
                  options go on sale in the same transaction.
                </div>
              </div>
            </li>
            <li>
              <span className="sw-steps__n">2</span>
              <div>
                <div className="sw-steps__t">Get paid as they sell</div>
                <div className="sw-steps__b">
                  Each buyer pays the premium straight to your wallet, less the {Number(feeBps) / 100}% fee. Unsold
                  options can be cancelled any time.
                </div>
              </div>
            </li>
            <li>
              <span className="sw-steps__n">3</span>
              <div>
                <div className="sw-steps__t">At expiry</div>
                <div className="sw-steps__b">
                  If ADA is above the strike, holders may buy your ADA at the strike and you are paid in tUSD.
                  Whatever is not exercised, you reclaim from Portfolio.
                </div>
              </div>
            </li>
          </ol>
        </Card>
      </div>

      <Ticket
        kind="call"
        sentence={sentence}
        heroLabel="You get paid"
        hero={{ value: net, unit: "ADA" }}
        terms={{
          strike: strikeUsd(k.strikeNum, k.strikeDen),
          expiry: dayText(expiryMs),
          size: amt(size ?? 0n, "ADA", 0),
        }}
        expiry={{ at: expiryMs, state: "quote" }}
        chart={{ pl, strike: K, now: price, breakeven, lossLabel: "Upside given up", unit: "ADA" }}
        facts={[
          { label: "Most you can lose", value: `Upside above ${strikeUsd(k.strikeNum, k.strikeDen)}` },
          { label: "Breakeven at expiry", value: breakeven ? usdFine(breakeven) : "None" },
          {
            label: "Your ADA keeps staking",
            value: (
              <>
                <Check size={16} />
                Yes, to your pool
              </>
            ),
          },
        ]}
        feeLine={`If every option sells. Buyers pay ${amt(total ?? 0n, "ADA")}; the ${Number(feeBps) / 100}% fee is already taken off.`}
        inputsLocked={locked}
        inputs={
          <>
            <AmountInput
              id="earn-size"
              label="ADA to lock"
              unit="ADA"
              value={sizeText}
              onChange={setSizeText}
              onMax={
                address
                  ? () => {
                      // Leave about 5 ADA for deposits and the network fee.
                      const room = adaBal - 5_000_000n;
                      const step = n * BASE;
                      setSizeText(room > step ? ((room / step) * step / BASE).toString() : "0");
                    }
                  : undefined
              }
              error={sizeError && sizeText !== "" ? sizeError : undefined}
              hint={address ? `Wallet: ${amt(adaBal, "ADA")}` : undefined}
            />
            <Chips
              label="Strike, in tUSD per ADA"
              value={strikeText}
              onChange={setStrikePick}
              options={choices.map((c) => ({ value: c.value, label: `$${c.value}`, sub: c.sub }))}
            />
            <Chips
              label="Expiry"
              value={expiryKey}
              onChange={(key) => {
                setExpiryKey(key);
                setExpiryMs(expiryAt(key));
              }}
              options={EXPIRIES.map((e) => {
                const at = expiryAt(e.key);
                return { value: e.key, label: dayText(at), sub: relText(at) };
              })}
            />
              <Chips
                label="Split into options"
                value={split}
                onChange={setSplit}
                options={SPLITS.map((s) => ({ value: s, label: s.toString() }))}
              />
              <Field
                id="earn-premium"
                label="Premium you ask, in total"
                unit="ADA"
                value={premiumText}
                onChange={setPremiumText}
                error={premiumError}
                hint={perOption ? `${amt(perOption, "ADA")} per option` : undefined}
              />
          </>
        }
        action={
          !address || !contract ? (
            <Button variant="ink" size="xl" block onClick={openWallet}>
              <Wallet />
              Connect wallet
            </Button>
          ) : (
            <TxAction
              label="Lock & list"
              caption="Signed in your wallet. Fully backed on-chain, no oracle."
              disabledReason={reason}
              build={() => contract.writeAndList(series!, n, "lovelace", perOption!)}
              details={details}
              onReviewing={setLocked}
              doneText={() =>
                `Sworn. ${amt(size!, "ADA", 0)} locked until ${dayText(expiryMs)}, still staking to your pool. ${split} option${split === 1 ? "" : "s"} listed at ${amt(perOption!, "ADA")} each; you are paid as they sell.`
              }
              onDone={() => void market.reload()}
            />
          )
        }
      />
    </div>
  );
}
