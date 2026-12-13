import { resolveRewardAddress } from "@meshsdk/core";
import { useEffect, useState } from "react";
import type { PositionUtxo } from "sworn-off-chain";

import { provider, read } from "../chain";
import { amt, shortAddr } from "../format";
import { Pill } from "../ui/controls";
import { Card, Facts, LoadingNum, Notice } from "../ui/display";
import { ArrowUpRight } from "../ui/icons";
import { useWallet } from "../wallet";

// "Your stake": proof that locked ADA keeps staking. Cardano counts stake by
// the stake key in each address, and every Position sits at (sworn_option,
// the writer's stake key), so the ADA it locks is part of this wallet's
// stake. Read from the chain: the stake account (pool, total counted under
// the key) next to the ADA this wallet's Positions hold.

type Account = { active: boolean; pool_id: string | null; controlled_amount: string };

const lovelaceIn = (p: PositionUtxo) => BigInt(p.utxo.output.amount.find((a) => a.unit === "lovelace")?.quantity ?? "0");

export function StakeCard({ positions }: { positions: PositionUtxo[] }) {
  const { address, epoch } = useWallet();
  const [account, setAccount] = useState<Account | null>();
  const [pool, setPool] = useState<string>();
  const [error, setError] = useState<string>();
  const stake = address ? safeStake(address) : undefined;

  useEffect(() => {
    if (!stake) return;
    let live = true;
    setError(undefined);
    read(() => provider.get(`accounts/${stake}`) as Promise<Account>)
      .catch((e: Error) => {
        // A stake key the chain has never seen: nothing counted under it yet.
        const c = (e as { cause?: unknown }).cause;
        if (/404|not been found|not found/i.test(typeof c === "string" ? c : JSON.stringify(c ?? e.message))) return null;
        throw e;
      })
      .then(async (a) => {
        if (!live) return;
        setAccount(a);
        if (a?.pool_id) {
          const m = (await read(() => provider.get(`pools/${a.pool_id}/metadata`)).catch(() => null)) as { ticker?: string } | null;
          if (live) setPool(m?.ticker ?? undefined);
        }
      })
      .catch((e: Error) => live && setError(e.message));
    return () => {
      live = false;
    };
  }, [stake, epoch]);

  if (!address) return null;
  if (!stake) {
    return (
      <Card title="Your stake">
        <Notice>This wallet address has no stake key, so nothing it holds is staked. Writing needs one.</Notice>
      </Card>
    );
  }

  const locked = positions.reduce((n, p) => n + lovelaceIn(p), 0n);
  const total = account ? BigInt(account.controlled_amount) : undefined;
  const delegated = !!account?.pool_id;
  const loading = account === undefined && !error;

  return (
    <Card
      title="Your stake"
      right={loading ? undefined : <Pill tone={delegated ? "neutral" : "closed"}>{delegated ? "Delegated" : "Not delegated"}</Pill>}
    >
      <p className="sw-stake__lead">
        Cardano counts stake by the stake key in each address. Your positions sit at your own stake key, so the ADA they
        lock is part of your stake: it earns your rewards and counts toward your vote.
      </p>
      {error ? (
        <Notice>{error}</Notice>
      ) : (
        <Facts
          rows={[
            {
              label: "Stake key",
              value: (
                <a className="sw-stake__link" href={`https://preprod.cardanoscan.io/stakekey/${stake}`} target="_blank" rel="noreferrer">
                  {shortAddr(stake)} <ArrowUpRight size={14} />
                </a>
              ),
            },
            {
              label: "Delegated to",
              value: loading ? <LoadingNum /> : delegated ? (pool ?? shortAddr(account!.pool_id!)) : "No pool yet",
            },
            {
              label: (
                <span className="sw-stake__sworn">
                  <img src="/brand/logo-mark.svg" alt="" width={16} height={16} />
                  ADA locked in your Sworn positions
                </span>
              ),
              value: amt(locked, "ADA"),
            },
            {
              label: "All ADA counted under this stake key",
              value: loading ? <LoadingNum /> : amt(total ?? 0n, "ADA"),
              total: true,
            },
          ]}
        />
      )}
      {!loading && !error && !delegated && (
        <p className="sw-stake__note">
          Delegate this wallet to a pool in your wallet app to earn rewards on all of it, the locked ADA included. Sworn
          never needs to touch your delegation.
        </p>
      )}
    </Card>
  );
}

function safeStake(address: string): string | undefined {
  try {
    return resolveRewardAddress(address) || undefined;
  } catch {
    return undefined;
  }
}
