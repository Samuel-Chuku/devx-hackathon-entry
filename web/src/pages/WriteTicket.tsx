import "./write.css";

import type { BuiltTx } from "@meshsdk/core";
import { useState } from "react";
import { type OptionKind, type Series, strikePay, termsError } from "sworn-off-chain";

import { allowedDollars, assetName, DOLLARS } from "../chain";
import { labelled } from "../cost";
import { amt, BASE, dayText, parse6, parseStrike, relText, shortAmount, strikeUsd, usd, usdFine } from "../format";
import { minOrder, writerPayoff } from "../payoff";
import { MIN_UNIT, nextCount, splits as splitsInto, strikeTooPrecise } from "../terms";
import { useShell } from "../shell/Shell";
import { AmountInput, Button, Chips } from "../ui/controls";
import { BadgeDollarSign, Check, Plug } from "../ui/icons";
import { Ticket } from "../ui/Ticket";
import { PriceNow } from "../ui/PriceNow";
import { TokenIcon } from "../ui/TokenIcon";
import { TxAction } from "../ui/Tx";
import { useWallet } from "../wallet";

// The Payoff ticket for writing options and listing them in ONE transaction:
// a covered call on Earn (locks ADA, which keeps staking to the writer) or a
// cash-secured put on Protect (locks tUSD at the strike). Buyers pay the
// premium, in ADA, to the writer as they buy, less the 10% fee.
//
// The terms (components.md §5, §8.7): strike chips plus a custom price, expiry
// chips plus a custom date, how many options to sell the size as, and the
// premium per option, each row saying in one line what was picked.

const EXPIRIES = [
  { key: "1h", ms: 3_600_000, label: "1 hour" },
  { key: "1d", ms: 86_400_000, label: "1 day" },
  { key: "7d", ms: 7 * 86_400_000, label: "1 week" },
  { key: "30d", ms: 30 * 86_400_000, label: "1 month" },
] as const;
type ExpiryKey = (typeof EXPIRIES)[number]["key"] | "custom";

/** Expiry for a chip: 1 hour to the next 5 minutes, longer ones to the next full hour. */
function expiryAt(key: Exclude<ExpiryKey, "custom">, from = Date.now()): number {
  const ms = EXPIRIES.find((e) => e.key === key)!.ms;
  const step = key === "1h" ? 5 * 60_000 : 3_600_000;
  return Math.ceil((from + ms) / step) * step;
}

/** A local date-time for <input type="datetime-local">. */
const localInput = (ms: number) => new Date(ms - new Date(ms).getTimezoneOffset() * 60_000).toISOString().slice(0, 16);

/** Strike suggestions out of the money: above the price for calls, below it for puts. */
function strikeChoices(kind: OptionKind, price: number | undefined): { value: string; sub?: string }[] {
  if (!price) return (kind === "call" ? ["0.50", "0.60", "0.80", "1.00"] : ["0.20", "0.15", "0.12", "0.10"]).map((value) => ({ value }));
  const ms = kind === "call" ? [1.1, 1.2, 1.3, 1.5] : [0.9, 0.8, 0.7, 0.5];
  return ms.map((m) => {
    const x = kind === "call" ? Math.ceil(price * m * 100) / 100 : Math.max(0.01, Math.floor(price * m * 100) / 100);
    return { value: x.toFixed(2), sub: `${m > 1 ? "+" : "−"}${Math.round(Math.abs(m - 1) * 100)}%` };
  });
}

const num = (n: bigint) => Number(n) / Number(BASE);

export function WriteTicket({ kind, price, onDone }: { kind: OptionKind; price?: number; onDone: () => void }) {
  const { contract, settings, address, hasStakeKey, balances } = useWallet();
  const { openWallet, openFaucet } = useShell();
  const call = kind === "call";

  const [sizeText, setSizeText] = useState("1000");
  const [count, setCount] = useState(5n);
  const choices = strikeChoices(kind, price);
  const [strikePick, setStrikePick] = useState<string>(); // a chip's value, or "custom"
  const [customStrike, setCustomStrike] = useState("");
  const [expiryKey, setExpiryKey] = useState<ExpiryKey>("7d");
  const [expiryMs, setExpiryMs] = useState(() => expiryAt("7d"));
  const [customExpiry, setCustomExpiry] = useState("");
  const [premiumText, setPremiumText] = useState("4");
  const [locked, setLocked] = useState(false);
  // What the option settles in (the series' quote): the dollars Settings allow, tUSDM first.
  const dollars = allowedDollars(settings?.current.quoteAssets);
  const [settlePick, setSettlePick] = useState<string>();
  const settle = dollars.find((d) => d.unit === settlePick) ?? dollars[0]!;
  // What buyers pay the premium in: any dollar or ADA (a listing may be priced in any asset).
  const [payUnit, setPayUnit] = useState<string>(DOLLARS[0]!.unit);
  const payName = assetName(payUnit);

  const feeBps = settings?.current.feeBps ?? 1000n;
  const adaBal = balances.get("lovelace") ?? 0n;
  const usdBal = balances.get(settle.unit) ?? 0n;
  const n = count;
  const size = parse6(sizeText);

  // Strike: a chip, or a typed price.
  const custom = strikePick === "custom";
  const strikeText = custom ? customStrike : (strikePick ?? choices[1]!.value);
  const tooPrecise = strikeTooPrecise(strikeText);
  const parsed = tooPrecise ? null : parseStrike(strikeText);
  const k = parsed ?? { strikeNum: 1n, strikeDen: 5n };
  const strikeError = tooPrecise
    ? `Use at most 6 decimals: ${settle.name}, like USDC, has 6.`
    : !parsed
      ? custom && customStrike === ""
        ? "Type a strike price, like 0.18."
        : "Enter a price above 0, like 0.18."
      : undefined;
  const strike = parsed ? strikeUsd(k.strikeNum, k.strikeDen) : "—";
  const K = Number(k.strikeNum) / Number(k.strikeDen);

  // Expiry: a chip, or a picked date.
  const expiryError =
    expiryKey === "custom" && (!Number.isFinite(expiryMs) || expiryMs < Date.now() + 10 * 60_000)
      ? "Pick a date and time at least 10 minutes from now."
      : undefined;

  const perOption = parse6(premiumText);
  const total = perOption !== null ? perOption * n : null;
  const net = total !== null ? total - (total * feeBps) / 10_000n : 0n;

  const splits = size !== null && splitsInto(size, n);
  const series: Series | null =
    parsed && splits && size ? { kind, underlying: "lovelace", quote: settle.unit, ...k, unitSize: size / n, expiry: BigInt(expiryMs) } : null;
  // What the Position locks: the ADA itself (call) or the strike in dollars (put).
  const lockedUsd = series && !termsError(series) ? strikePay(series) * n : 0n;

  const sizeError =
    size === null || size <= 0n
      ? `Enter how much ADA to ${call ? "lock" : "cover"}.`
      : address && call && size > adaBal
        ? `Not enough ADA: your wallet holds ${amt(adaBal, "ADA")}.`
        : address && !call && lockedUsd > usdBal
          ? `Not enough ${settle.name}: backing this put locks ${amt(lockedUsd, settle.name)}, and your wallet holds ${amt(usdBal, settle.name)}.`
          : undefined;
  const countError =
    size === null || size <= 0n
      ? undefined
      : !splits
        ? size / n < MIN_UNIT
          ? `Each option must cover at least ${amt(MIN_UNIT, "ADA", 0)}. Sell it as fewer options.`
          : `${amt(size, "ADA", 0)} does not split evenly into ${n} options. Use − or + to pick a count that does.`
        : series && termsError(series)
          ? `At ${strike}, ${amt(size / n, "ADA")} per option does not settle in whole ${settle.name} units. Change the count, the size or the strike.`
          : undefined;
  const premiumError =
    perOption === null || perOption <= 0n
      ? "Enter the premium you ask for each option."
      : total! < minOrder(payUnit)
        ? `Ask at least ${amt(minOrder(payUnit), payName, 0)} in total, the minimum order: ${amt((minOrder(payUnit) + n - 1n) / n, payName)} per option or more.`
        : undefined;

  const reason = settings?.current.paused
    ? "Sworn is paused. Writing is off for now."
    : !hasStakeKey
      ? "This wallet address has no stake key. Writing needs one: your position sits at your own stake key."
      : sizeError || strikeError || expiryError || countError || premiumError
        ? "Fix the highlighted term first."
        : expiryMs < Date.now() + 10 * 60_000
          ? "Pick an expiry at least 10 minutes away."
          : undefined;

  // Payoff at expiry, in ADA (see payoff.ts). A premium in dollars is counted
  // in ADA at today's price (the strike when no price is available).
  const sizeAda = size ? num(size) : 0;
  const netAda = payUnit === "lovelace" ? num(net) : num(net) / (price ?? K);
  const { pl, breakeven } = writerPayoff(kind, sizeAda, netAda, K);

  const details = (built: BuiltTx) => {
    const position = labelled(built, "position");
    const listing = labelled(built, "listing");
    return [
      ...(call
        ? [{ label: "Locked in your position, still staking to you", value: amt(position.lovelace ?? 0n, "ADA") }]
        : [
            { label: "Locked in your position", value: amt(position[settle.unit] ?? 0n, settle.name) },
            { label: "Position deposit, back when it ends", value: amt(position.lovelace ?? 0n, "ADA") },
          ]),
      { label: "Listing deposit, back when the listing closes", value: amt(listing.lovelace ?? 0n, "ADA") },
      { label: `Options listed at ${amt(perOption!, payName)} each`, value: n.toString() },
    ];
  };

  const sentence = (
    <>
      Get paid <b>{amt(net, payName)}</b> as your options sell, to {call ? "sell" : "buy"} <b>{amt(size ?? 0n, "ADA", 0)}</b> at{" "}
      <b>{strike}</b> any time before <b>{dayText(expiryMs)}</b>.
    </>
  );

  const vsToday =
    price && parsed
      ? (() => {
          const pct = Math.round((K / price - 1) * 100);
          return pct === 0 ? `at today's ${usd(price)}` : `${Math.abs(pct)}% ${pct > 0 ? "above" : "below"} today's ${usd(price)}`;
        })()
      : undefined;
  const expiresText = Number.isFinite(expiryMs)
    ? `${new Date(expiryMs).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })} (${relText(expiryMs)})`
    : undefined;

  const noUsd = !call && address && usdBal === 0n;
  const id = `write-${kind}`;

  return (
    <Ticket
      quoteName={settle.name}
      kind={kind}
      sentence={sentence}
      heroLabel="You get paid"
      hero={{ value: net, unit: payName }}
      terms={{ strike, expiry: Number.isFinite(expiryMs) ? dayText(expiryMs) : "–", size: amt(size ?? 0n, "ADA", 0) }}
      expiry={{ at: Number.isFinite(expiryMs) ? expiryMs : Date.now(), state: "quote" }}
      chart={{ pl, strike: K, now: price, breakeven, lossLabel: call ? "Upside given up" : "Below the strike", unit: "ADA" }}
      facts={[
        { label: "Most you can lose", value: call ? `Upside above ${strike}` : `ADA bought at ${strike} if it falls` },
        { label: "Breakeven at expiry", value: breakeven ? usdFine(breakeven) : "None" },
        call
          ? {
              label: "Your ADA keeps staking",
              value: (
                <>
                  <Check size={16} />
                  Yes, to your pool
                </>
              ),
            }
          : { label: "If exercised", value: `You buy ${amt(size ?? 0n, "ADA", 0)} for ${amt(lockedUsd, settle.name, 0)}` },
      ]}
      inputsLocked={locked}
      inputs={
        <>
          <AmountInput
            id={`${id}-size`}
            label={call ? "ADA to lock" : "ADA to cover"}
            unit="ADA"
            value={sizeText}
            onChange={setSizeText}
            onMax={
              address
                ? () => {
                    const step = n * BASE;
                    // Calls leave about 5 ADA for deposits and the fee; puts are capped by the dollars they lock.
                    const room = call ? adaBal - 5_000_000n : (usdBal * k.strikeDen) / k.strikeNum;
                    setSizeText(room > step ? (((room / step) * step) / BASE).toString() : "0");
                  }
                : undefined
            }
            error={sizeError && sizeText !== "" ? sizeError : undefined}
            hint={
              call
                ? address
                  ? `Wallet: ${amt(adaBal, "ADA")}`
                  : undefined
                : `Locks ${amt(lockedUsd, settle.name)}${address ? ` · Wallet: ${amt(usdBal, settle.name)}` : ""}`
            }
          />

          <div className="sw-wform" role="group" aria-label="Your terms">
            <div className="sw-wform__title">Your terms</div>
            <div className="sw-wform__row sw-wform__row--price">
              <PriceNow />
            </div>

            {dollars.length > 1 && (
              <div className="sw-wform__row">
                <span className="sw-wform__label">Settles in</span>
                <Chips
                  label="Settles in"
                  labelHidden
                  grid={dollars.length}
                  value={settle.unit}
                  onChange={(v) => setSettlePick(v)}
                  options={dollars.map((d) => ({
                    value: d.unit,
                    label: (
                      <span className="sw-tokenlabel">
                        <TokenIcon unit={d.unit} />
                        {d.name}
                      </span>
                    ),
                    sub: address
                      ? `you hold ${shortAmount(balances.get(d.unit) ?? 0n)}`
                      : d.name === "tUSDM"
                        ? "Moneta's test USDM"
                        : "Sworn's test dollar",
                  }))}
                />
                <div className="sw-wform__hint">
                  {call
                    ? `If exercised, the strike is paid to you in ${settle.name}.`
                    : `Your put is backed by ${settle.name}, locked at the strike.`}
                </div>
              </div>
            )}

            <div className="sw-wform__row">
              <span className="sw-wform__label">Strike, in {settle.name} per ADA</span>
              <Chips
                label="Strike"
                labelHidden
                grid={5}
                value={custom ? "custom" : strikeText}
                onChange={(v) => setStrikePick(v)}
                options={[
                  ...choices.map((c) => ({ value: c.value, label: `$${c.value}`, sub: c.sub })),
                  { value: "custom", label: "Custom", sub: "your price" },
                ]}
              />
              {custom && (
                <div className="sw-wform__custom">
                  <label className="sw-visually-hidden" htmlFor={`${id}-strike`}>
                    Custom strike, in {settle.name} per ADA
                  </label>
                  <div className={`sw-field${strikeError ? " sw-field--invalid" : ""}`}>
                    <span className="sw-field__prefix">$</span>
                    <input
                      id={`${id}-strike`}
                      inputMode="decimal"
                      autoComplete="off"
                      autoFocus
                      placeholder="0.18"
                      value={customStrike}
                      onChange={(e) => setCustomStrike(e.target.value.replace(/[$,\s]/g, ""))}
                    />
                    <span className="sw-field__unit">per ADA</span>
                  </div>
                </div>
              )}
              {strikeError ? (
                <div className="sw-wform__error">{strikeError}</div>
              ) : (
                <div className="sw-wform__hint">
                  <b>{strike}</b>
                  {vsToday ? ` · ${vsToday}` : " per ADA"}
                </div>
              )}
            </div>

            <div className="sw-wform__row">
              <span className="sw-wform__label">Expiry</span>
              <Chips
                label="Expiry"
                labelHidden
                grid={5}
                value={expiryKey}
                onChange={(key) => {
                  setExpiryKey(key);
                  if (key === "custom") {
                    const start = customExpiry ? Date.parse(customExpiry) : expiryMs;
                    setCustomExpiry(localInput(start));
                    setExpiryMs(start);
                  } else setExpiryMs(expiryAt(key));
                }}
                options={[...EXPIRIES.map((e) => ({ value: e.key as ExpiryKey, label: e.label })), { value: "custom" as ExpiryKey, label: "Pick…" }]}
              />
              {expiryKey === "custom" && (
                <div className="sw-wform__custom">
                  <label className="sw-visually-hidden" htmlFor={`${id}-expiry`}>
                    Expiry date and time
                  </label>
                  <div className={`sw-field${expiryError ? " sw-field--invalid" : ""}`}>
                    <input
                      id={`${id}-expiry`}
                      type="datetime-local"
                      min={localInput(Date.now() + 10 * 60_000)}
                      value={customExpiry}
                      onChange={(e) => {
                        setCustomExpiry(e.target.value);
                        setExpiryMs(Date.parse(e.target.value));
                      }}
                    />
                  </div>
                </div>
              )}
              {expiryError ? (
                <div className="sw-wform__error">{expiryError}</div>
              ) : (
                expiresText && (
                  <div className="sw-wform__hint">
                    Expires <b>{expiresText}</b>
                  </div>
                )
              )}
            </div>

            <div className="sw-wform__row">
              <span className="sw-wform__label">Sell as</span>
              <div className="sw-count">
                <button
                  type="button"
                  aria-label="Fewer options"
                  disabled={!size || nextCount(size, n, -1n) === undefined}
                  onClick={() => size && setCount(nextCount(size, n, -1n) ?? n)}
                >
                  −
                </button>
                <div className="sw-count__value" aria-live="polite">
                  <b>{n.toString()}</b> option{n === 1n ? "" : "s"}
                  {splits && size ? ` of ${amt(size / n, "ADA", 0)}` : ""}
                </div>
                <button
                  type="button"
                  aria-label="More options"
                  disabled={!size || nextCount(size, n, 1n) === undefined}
                  onClick={() => size && setCount(nextCount(size, n, 1n) ?? n)}
                >
                  +
                </button>
              </div>
              {countError ? (
                <div className="sw-wform__error">{countError}</div>
              ) : (
                <div className="sw-wform__hint">Buyers can buy them one at a time, or all together.</div>
              )}
            </div>

            <div className="sw-wform__row">
              <span className="sw-wform__label">Buyers pay in</span>
              <Chips
                label="Buyers pay in"
                labelHidden
                grid={DOLLARS.length + 1}
                value={payUnit}
                onChange={(v) => setPayUnit(v)}
                options={[...DOLLARS.map((d) => d.unit), "lovelace"].map((u) => ({
                  value: u,
                  label: (
                    <span className="sw-tokenlabel">
                      <TokenIcon unit={u} />
                      {assetName(u)}
                    </span>
                  ),
                  sub: address ? `you hold ${shortAmount(balances.get(u) ?? 0n)}` : undefined,
                }))}
              />
              <label className="sw-wform__label sw-wform__label--gap" htmlFor={`${id}-premium`}>
                Premium you ask, per option
              </label>
              <div className={`sw-field${premiumError ? " sw-field--invalid" : ""}`}>
                <input
                  id={`${id}-premium`}
                  inputMode="decimal"
                  autoComplete="off"
                  value={premiumText}
                  onChange={(e) => setPremiumText(e.target.value.replace(/,/g, ""))}
                />
                <span className="sw-field__unit">{payName}</span>
              </div>
              {premiumError ? (
                <div className="sw-wform__error">{premiumError}</div>
              ) : (
                <div className="sw-wform__hint">
                  {n.toString()} × {amt(perOption!, payName)} = <b>{amt(total!, payName)}</b> · you get <b>{amt(net, payName)}</b>{" "}
                  after the {Number(feeBps) / 100}% fee
                </div>
              )}
            </div>
          </div>
        </>
      }
      action={
        !address || !contract ? (
          <Button variant="ink" size="xl" block onClick={openWallet}>
            <Plug />
            Connect wallet
          </Button>
        ) : noUsd ? (
          settle.get ? (
            <a className="sw-btn sw-btn--ink sw-btn--xl sw-btn--block" href={settle.get} target="_blank" rel="noreferrer">
              <BadgeDollarSign />
              {settle.getLabel}
            </a>
          ) : (
            <Button variant="ink" size="xl" block onClick={openFaucet}>
              <BadgeDollarSign />
              Get test dollars
            </Button>
          )
        ) : (
          <TxAction
            slot={`write:${kind}`}
            label="Lock & list"
            caption="Signed in your wallet. Fully backed on-chain, no oracle."
            disabledReason={reason}
            build={() => contract.writeAndList(series!, n, payUnit, perOption!)}
            details={details}
            onReviewing={setLocked}
            doneText={() =>
              call
                ? `Sworn. ${amt(size!, "ADA", 0)} locked until ${dayText(expiryMs)}, still staking to your pool. ${n} option${n === 1n ? "" : "s"} listed at ${amt(perOption!, payName)} each; you are paid as they sell.`
                : `Sworn. ${amt(lockedUsd, settle.name)} locked until ${dayText(expiryMs)}. ${n} option${n === 1n ? "" : "s"} listed at ${amt(perOption!, payName)} each; you are paid as they sell.`
            }
            onDone={onDone}
          />
        )
      }
    />
  );
}
