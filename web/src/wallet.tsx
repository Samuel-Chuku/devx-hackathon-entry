import { BrowserWallet, deserializeAddress } from "@meshsdk/core";
import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useState } from "react";
import type { SettingsState, SwornContract } from "sworn-off-chain";

import { contractFor, NETWORK_ID, provider, read, readSettings } from "./chain";

// The connected CIP-30 wallet and what the pages need from it: its address,
// its stake key (Positions keep the collateral's stake with the writer), its
// balances, and a SwornContract bound to it. Plus the Settings value.

type Installed = { id: string; name: string; icon: string };

export type WalletState = {
  installed: Installed[];
  wallet?: BrowserWallet;
  /** The connected wallet's display name (Eternl, Lace, …). */
  walletName?: string;
  address?: string;
  /** Every address of the wallet, for the "full cost" calculation. */
  addresses: Set<string>;
  hasStakeKey: boolean;
  balances: Map<string, bigint>;
  contract?: SwornContract;
  settings?: SettingsState;
  error?: string;
  /**
   * The transaction in flight, from signing until it is confirmed. Only one at
   * a time: until it confirms, the wallet still lists the coins it spends, so a
   * second transaction built meanwhile would spend them again and be refused.
   */
  pending?: string;
  /** Bumped whenever a transaction goes out or settles: reviews built before are stale. */
  epoch: number;
  begin: (label: string) => void;
  settle: () => void;
  connect: (id: string) => Promise<void>;
  disconnect: () => void;
  refresh: () => Promise<void>;
};

const Ctx = createContext<WalletState | null>(null);

export function useWallet(): WalletState {
  const v = useContext(Ctx);
  if (!v) throw new Error("useWallet outside WalletProvider");
  return v;
}

export function WalletProvider({ children }: { children: ReactNode }) {
  const [installed, setInstalled] = useState<Installed[]>([]);
  const [wallet, setWallet] = useState<BrowserWallet>();
  const [walletName, setWalletName] = useState<string>();
  const [address, setAddress] = useState<string>();
  const [addresses, setAddresses] = useState<Set<string>>(new Set());
  const [balances, setBalances] = useState<Map<string, bigint>>(new Map());
  const [settings, setSettings] = useState<SettingsState>();
  const [error, setError] = useState<string>();
  const [pending, setPending] = useState<string>();
  const [epoch, setEpoch] = useState(0);
  const begin = useCallback((label: string) => {
    setPending(label);
    setEpoch((e) => e + 1);
  }, []);
  const settle = useCallback(() => {
    setPending(undefined);
    setEpoch((e) => e + 1);
  }, []);

  useEffect(() => {
    // Wallet extensions inject themselves shortly after load.
    const t = setTimeout(() => setInstalled(BrowserWallet.getInstalledWallets()), 300);
    return () => clearTimeout(t);
  }, []);

  const refresh = useCallback(async () => {
    setError(undefined);
    try {
      setSettings(await readSettings());
      if (!wallet) return;
      // The wallet's account may have changed inside the extension (Eternl's
      // account switch): follow it.
      const change = await wallet.getChangeAddress();
      let addrs = addresses;
      if (change !== address) {
        const used = await wallet.getUsedAddresses().catch(() => [] as string[]);
        addrs = new Set([change, ...used]);
        setAddresses(addrs);
        setAddress(change);
      }
      // Balances from the chain itself, for every address of the wallet: an
      // extension's own view can lag minutes behind after a transaction.
      // The wallet's answer is the fallback.
      const b = await chainBalances([...addrs]).catch(async () => {
        const utxos = await read(() => wallet.getUtxos());
        const m = new Map<string, bigint>();
        for (const u of utxos) for (const a of u.output.amount) m.set(a.unit, (m.get(a.unit) ?? 0n) + BigInt(a.quantity));
        return m;
      });
      setBalances(b);
    } catch (e) {
      setError((e as Error).message);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wallet, address]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  // Keep up with the chain and with account switches: every 20 s while
  // connected and the tab is visible, and whenever the tab comes back.
  useEffect(() => {
    if (!wallet) return;
    const tick = () => document.visibilityState === "visible" && void refresh();
    const id = setInterval(tick, 20_000);
    document.addEventListener("visibilitychange", tick);
    window.addEventListener("focus", tick);
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", tick);
      window.removeEventListener("focus", tick);
    };
  }, [wallet, refresh]);

  const connect = useCallback(async (id: string) => {
    setError(undefined);
    try {
      const w = await BrowserWallet.enable(id);
      if ((await w.getNetworkId()) !== NETWORK_ID) {
        throw new Error("Switch your wallet to a test network (preprod) and connect again.");
      }
      const change = await w.getChangeAddress();
      const used = await w.getUsedAddresses().catch(() => [] as string[]);
      setAddresses(new Set([change, ...used]));
      setAddress(change);
      setWalletName(BrowserWallet.getInstalledWallets().find((x) => x.id === id)?.name ?? id);
      setWallet(w);
    } catch (e) {
      setError((e as Error).message ?? String(e));
    }
  }, []);

  const disconnect = useCallback(() => {
    setWallet(undefined);
    setWalletName(undefined);
    setAddress(undefined);
    setAddresses(new Set());
    setBalances(new Map());
  }, []);

  const hasStakeKey = address ? /^[0-9a-f]{56}$/.test(deserializeAddress(address).stakeCredentialHash ?? "") : false;
  const contract = useMemo(() => (wallet ? contractFor(wallet) : undefined), [wallet]);

  return (
    <Ctx.Provider
      value={{ installed, wallet, walletName, address, addresses, hasStakeKey, balances, contract, settings, error, pending, epoch, begin, settle, connect, disconnect, refresh }}
    >
      {children}
    </Ctx.Provider>
  );
}

/** Every unit held across the wallet's addresses, read from the chain (an address never used reads as empty). */
async function chainBalances(addrs: string[]): Promise<Map<string, bigint>> {
  const b = new Map<string, bigint>();
  for (const a of addrs) {
    for (let page = 1; page < 20; page++) {
      let list: { amount: { unit: string; quantity: string }[] }[];
      try {
        list = (await provider.get(`addresses/${a}/utxos?count=100&page=${page}`)) as typeof list;
      } catch (e) {
        // An address the chain has never seen answers 404: nothing there.
        if (/404|not been found|not found/i.test(JSON.stringify(e) + String(e))) break;
        throw e;
      }
      if (!Array.isArray(list)) break;
      for (const u of list) for (const x of u.amount) b.set(x.unit, (b.get(x.unit) ?? 0n) + BigInt(x.quantity));
      if (list.length < 100) break;
    }
  }
  return b;
}
