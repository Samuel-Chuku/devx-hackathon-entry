import type { BuiltTx } from "@meshsdk/core";
import { useState } from "react";
import { type OptionKind, type Series, strikePay, termsError } from "sworn-off-chain";

import { MIN_ORDER, QUOTE } from "../chain";
import { labelled } from "../cost";
import { amt, BASE, dayText, parse6, parseStrike, relText, strikeUsd, usdFine } from "../format";
import { useShell } from "../shell/Shell";
import { AmountInput, Button, Chips, Field } from "../ui/controls";
import { BadgeDollarSign, Check, Wallet } from "../ui/icons";
import { Ticket } from "../ui/Ticket";
import { TxAction } from "../ui/Tx";
import { useWallet } from "../wallet";

// The Payoff ticket for writing options and listing them in ONE transaction:
// a covered call on Earn (locks ADA, which keeps staking to the writer) or a
// cash-secured put on Protect (locks tUSD at the strike). Buyers pay the
// premium, in ADA, to the writer as they buy, less the 10% fee.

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
  const [split, setSplit] = useState<number>(5);
  const choices = strikeChoices(kind, price);
  const [strikePick, setStrikePick] = useState<string>();
  const strikeText = strikePick ?? choices[1]!.value;
  const [expiryKey, setExpiryKey] = useState<ExpiryKey>("7d");
  const [expiryMs, setExpiryMs] = useState(() => expiryAt("7d"));
  const [premiumText, setPremiumText] = useState("25");
  const [locked, setLocked] = useState(false);

  const feeBps = settings?.current.feeBps ?? 1000n;
  const adaBal = balances.get("lovelace") ?? 0n;
  const tusdBal = balances.get(QUOTE) ?? 0n;
  const n = BigInt(split);
  const size = parse6(sizeText);
  const k = parseStrike(strikeText)!;
  const strike = strikeUsd(k.strikeNum, k.strikeDen);
  const premium = parse6(premiumText);
  const perOption = premium !== null ? premium / n : null;
  const total = perOption !== null ? perOption * n : null; // what is actually listed
  const net = total !== null ? total - (total * feeBps) / 10_000n : 0n;

  const series: Series | null =
    size && size > 0n && size % n === 0n
      ? { kind, underlying: "lovelace", quote: QUOTE, ...k, unitSize: size / n, expiry: BigInt(expiryMs) }
      : null;
  // What the Position locks: the ADA itself (call) or the strike in tUSD (put).
  const lockedTusd = series && !termsError(series) ? strikePay(series) * n : 0n;

  const sizeError =
    size === null || size <= 0n
      ? `Enter how much ADA to ${call ? "lock" : "cover"}.`
      : size % n !== 0n
        ? `${amt(size, "ADA", 0)} does not split evenly into ${split} options. Pick another size or split.`
        : series && termsError(series)
          ? "That size and strike do not settle in whole tUSD units. Adjust the size."
          : address && call && size > adaBal
            ? `Not enough ADA: your wallet holds ${amt(adaBal, "ADA")}.`
            : address && !call && lockedTusd > tusdBal
              ? `Not enough tUSD: backing this put locks ${amt(lockedTusd, "tUSD")}, and your wallet holds ${amt(tusdBal, "tUSD")}.`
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
      ? "This wallet address has no stake key. Writing needs one: your position sits at your own stake key."
      : sizeError || premiumError
        ? "Fix the highlighted field first."
        : expiryMs < Date.now() + 10 * 60_000
          ? "Pick an expiry at least 10 minutes away."
          : undefined;

  // Payoff at expiry, in ADA. Call writer, against holding the ADA: keeps the
  // premium, gives up the upside above the strike. Put writer: keeps the
  // premium, and below the strike buys ADA at the strike, above its price.
  const K = Number(k.strikeNum) / Number(k.strikeDen);
  const sizeAda = size ? num(size) : 0;
  const netAda = num(net);
  const pl = call
    ? (p: number) => netAda - sizeAda * Math.max(0, 1 - K / p)
    : (p: number) => netAda - sizeAda * Math.max(0, K / p - 1);
  const breakeven = call ? (sizeAda > netAda ? K / (1 - netAda / sizeAda) : undefined) : sizeAda > 0 ? K / (1 + netAda / sizeAda) : undefined;

  const details = (built: BuiltTx) => {
    const position = labelled(built, "position");
    const listing = labelled(built, "listing");
    return [
      ...(call
        ? [{ label: "Locked in your position, still staking to you", value: amt(position.lovelace ?? 0n, "ADA") }]
        : [
            { label: "Locked in your position", value: amt(position[QUOTE] ?? 0n, "tUSD") },
            { label: "Position deposit, back when it ends", value: amt(position.lovelace ?? 0n, "ADA") },
          ]),
      { label: "Listing deposit, back when the listing closes", value: amt(listing.lovelace ?? 0n, "ADA") },
      { label: `Options listed at ${amt(perOption!, "ADA")} each`, value: split.toString() },
    ];
  };

  const sentence = (
    <>
      Get paid <b>{amt(net, "ADA")}</b> as your options sell, to {call ? "sell" : "buy"} <b>{amt(size ?? 0n, "ADA", 0)}</b> at{" "}
      <b>{strike}</b> any time before <b>{dayText(expiryMs)}</b>.
    </>
  );

  const noTusd = !call && address && tusdBal === 0n;

  return (
    <Ticket
      kind={kind}
      sentence={sentence}
      heroLabel="You get paid"
      hero={{ value: net, unit: "ADA" }}
      terms={{ strike, expiry: dayText(expiryMs), size: amt(size ?? 0n, "ADA", 0) }}
      expiry={{ at: expiryMs, state: "quote" }}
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
          : { label: "If exercised", value: `You buy ${amt(size ?? 0n, "ADA", 0)} for ${amt(lockedTusd, "tUSD", 0)}` },
      ]}
      feeLine={`If every option sells. Buyers pay ${amt(total ?? 0n, "ADA")}; the ${Number(feeBps) / 100}% fee is already taken off.`}
      inputsLocked={locked}
      inputs={
        <>
          <AmountInput
            id={`write-${kind}-size`}
            label={call ? "ADA to lock" : "ADA to cover"}
            unit="ADA"
            value={sizeText}
            onChange={setSizeText}
            onMax={
              address
                ? () => {
                    const step = n * BASE;
                    // Calls leave about 5 ADA for deposits and the fee; puts are capped by the tUSD they lock.
                    const room = call ? adaBal - 5_000_000n : (tusdBal * k.strikeDen) / k.strikeNum;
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
                : `Locks ${amt(lockedTusd, "tUSD")}${address ? ` · Wallet: ${amt(tusdBal, "tUSD")}` : ""}`
            }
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
            id={`write-${kind}-premium`}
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
        ) : noTusd ? (
          <Button variant="ink" size="xl" block onClick={openFaucet}>
            <BadgeDollarSign />
            Get test dollars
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
              call
                ? `Sworn. ${amt(size!, "ADA", 0)} locked until ${dayText(expiryMs)}, still staking to your pool. ${split} option${split === 1 ? "" : "s"} listed at ${amt(perOption!, "ADA")} each; you are paid as they sell.`
                : `Sworn. ${amt(lockedTusd, "tUSD")} locked until ${dayText(expiryMs)}. ${split} option${split === 1 ? "" : "s"} listed at ${amt(perOption!, "ADA")} each; you are paid as they sell.`
            }
            onDone={onDone}
          />
        )
      }
    />
  );
}
