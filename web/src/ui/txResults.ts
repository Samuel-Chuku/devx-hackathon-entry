import type { ReactNode } from "react";
import { useEffect, useSyncExternalStore } from "react";

// Finished transactions, kept outside the component that started them.
//
// A confirmed transaction reloads the page's chain data, and that usually
// replaces the very row or ticket that showed the result (a bought listing
// is gone, an exercised row has a new UTxO). Kept here under a slot name,
// the result shows in whichever component holds that slot now; if none
// does, a page can show it with <TxResults prefix="…">.

export type TxResult = { txHash: string; text: ReactNode; art?: "sealed" | "exercise" | "none"; at: number };

const results = new Map<string, TxResult>();
const owners = new Map<string, number>();
const subs = new Set<() => void>();
let version = 0;

function emit() {
  version++;
  for (const s of subs) s();
}

function subscribe(fn: () => void) {
  subs.add(fn);
  return () => subs.delete(fn);
}

export function putResult(slot: string, r: TxResult) {
  results.set(slot, r);
  emit();
}

export function clearResult(slot: string) {
  if (results.delete(slot)) emit();
}

/** Marks one owner of `slot` on screen; returns the release. */
export function takeOwner(slot: string): () => void {
  owners.set(slot, (owners.get(slot) ?? 0) + 1);
  emit();
  return () => {
    owners.set(slot, (owners.get(slot) ?? 1) - 1);
    emit();
  };
}

/** Results under any of `prefixes` whose owner is no longer on screen. */
export function orphansOf(prefixes: string[]): [string, TxResult][] {
  return [...results].filter(([slot]) => prefixes.some((p) => slot.startsWith(p)) && !(owners.get(slot) ?? 0));
}

/** The slot's result, if any, and registers the caller as the slot's owner. */
export function useSlotResult(slot: string | undefined): TxResult | undefined {
  useSyncExternalStore(subscribe, () => version);
  useEffect(() => (slot ? takeOwner(slot) : undefined), [slot]);
  return slot ? results.get(slot) : undefined;
}

export function useOrphanResults(prefixes: string[]): [string, TxResult][] {
  useSyncExternalStore(subscribe, () => version);
  return orphansOf(prefixes);
}
