import { BlockfrostProvider, type BrowserWallet } from "@meshsdk/core";

import { show } from "./format";
import deployment from "@sworn/deployment";
import {
  type SettingsState,
  settingsRefFor,
  SwornContract,
  tusdUnit,
} from "sworn-off-chain";

// Chain access for the web app: preprod through Demeter's Blockfrost-
// compatible API, the key in the hostname (never blockfrost.io).
// Design §8 and §10–11: every read times out after 10 s and the UI shows
// "provider unavailable" with a retry, never a transaction built from stale
// data; confirmations are polled no faster than every 20 s.

export const NETWORK = "preprod" as const;
export const NETWORK_ID = 0;

const key = (import.meta.env.DEMETER_API_KEY ?? "").trim();
export const keyMissing = key === "";

export const provider = new BlockfrostProvider(
  `https://${key || "missing-key"}.cardano-preprod.blockfrost-m1.demeter.run/api/v0`,
);

export const settingsRef = settingsRefFor(deployment.settings, NETWORK_ID);
export const QUOTE = deployment.quote;
if (QUOTE !== tusdUnit()) console.warn("deployment quote is not the bundled tUSD faucet unit");

/** The minimum order (design §2.4): premium below this is refused. */
export const MIN_ORDER = { ada: 20_000_000n, tusd: 20_000_000n };

export const TIMEOUT_MS = 10_000;
export const CONFIRM_POLL_MS = 20_000;

export class ProviderUnavailable extends Error {
  constructor(cause?: unknown) {
    super("Provider unavailable (Demeter did not answer in time). Try again.");
    this.cause = cause;
  }
}

// Reads go to Demeter at most MAX_READS at a time: a page asks for a lot at
// once (positions, listings, each option's history, transaction times), and a
// burst past the key's rate limit gets some requests turned away.
const MAX_READS = 6;
let active = 0;
const waiting: (() => void)[] = [];
async function slot(): Promise<void> {
  if (active >= MAX_READS) await new Promise<void>((r) => waiting.push(r));
  active++;
}
function release() {
  active--;
  waiting.shift()?.();
}

/** Attempts per read; between them a short pause (0.6 s, then 1.2 s). */
const ATTEMPTS = 3;

/**
 * Run a provider read: queued behind at most MAX_READS others, 10 s per
 * attempt, retried on any failure (a timeout, a rate limit, a dropped
 * connection). Only when every attempt fails is it ProviderUnavailable.
 */
export async function read<T>(f: () => Promise<T>): Promise<T> {
  let last: unknown;
  for (let i = 0; i < ATTEMPTS; i++) {
    if (i) await new Promise((r) => setTimeout(r, 600 * 2 ** (i - 1)));
    await slot();
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      return await Promise.race([
        f(),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new ProviderUnavailable()), TIMEOUT_MS);
        }),
      ]);
    } catch (e) {
      last = e;
    } finally {
      clearTimeout(timer);
      release();
    }
  }
  throw last instanceof ProviderUnavailable ? last : new ProviderUnavailable(last);
}

/** A contract bound to a wallet, or read-only (browsing before connecting). */
export function contractFor(wallet?: BrowserWallet): SwornContract {
  return new SwornContract({
    provider,
    network: NETWORK,
    wallet: (wallet ?? undefined) as never,
    settings: settingsRef,
    refScripts: deployment.refScripts,
  });
}

export const readOnly = contractFor();

export async function readSettings(): Promise<SettingsState> {
  return (await read(() => readOnly.readSettings())).state;
}

/** Poll every 20 s until the transaction's outputs are visible (max ~5 min). */
export async function waitConfirmed(txHash: string): Promise<void> {
  for (let i = 0; i < 15; i++) {
    await new Promise((r) => setTimeout(r, i === 0 ? 5_000 : CONFIRM_POLL_MS));
    try {
      if ((await provider.fetchUTxOs(txHash)).length > 0) return;
    } catch {
      // not indexed yet
    }
  }
  throw new Error("Not confirmed after 5 minutes; check the explorer.");
}

export function explorer(txHash: string): string {
  return `https://preprod.cardanoscan.io/transaction/${txHash}`;
}

export function unitName(unit: string, optionPolicy: string): string {
  if (unit === "lovelace") return "ADA";
  if (unit === QUOTE) return "tUSD";
  if (unit.startsWith(optionPolicy)) return `option ${unit.slice(56, 64)}…`;
  return unit.slice(0, 12) + "…";
}

/** ADA and tUSD in decimals; option tokens and anything else as whole units. */
export function amountText(unit: string, n: bigint): string {
  if (unit === "lovelace" || unit === QUOTE) return show(n);
  return n.toString();
}
