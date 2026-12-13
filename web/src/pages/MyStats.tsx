import { DOLLARS, dollarsText } from "../chain";
import { amt } from "../format";
import type { Mine } from "../mine";
import { StatBlock } from "../ui/cards";
import { Amount, LoadingNum } from "../ui/display";
import { ChartPie, HandCoins, Umbrella, Wallet } from "../ui/icons";
import { useWallet } from "../wallet";

// The stat blocks (components.md §6): Locked now, Premium earned, Protection
// held, and on Portfolio the Wallet. "Locked now" is orange only when it is
// this wallet's live collateral, read from unspent Positions.

const NO_WALLET = "Connect a wallet to see yours";

export function MyStats({ mine, wallet }: { mine: Mine | undefined; wallet?: boolean }) {
  const { balances } = useWallet();
  const v = (node: () => JSX.Element) => (!mine ? "—" : mine.loading ? <LoadingNum /> : node());
  const foot = (text: () => string) => (!mine ? NO_WALLET : mine.loading ? "Reading the chain…" : text());
  return (
    <div className={`sw-stats${wallet ? " sw-stats--4" : ""}`}>
      <StatBlock
        icon={<ChartPie size={16} />}
        label="Locked now"
        value={v(() => (
          <Amount size="lg" value={mine!.lockedAda} unit="ADA" minDec={0} promise={mine!.livePositions > 0} />
        ))}
        foot={foot(() =>
          mine!.livePositions === 0
            ? "Nothing sworn yet"
            : `${mine!.livePositions} live position${mine!.livePositions === 1 ? "" : "s"}${
                dollarsText(mine!.lockedDollars, 0) ? ` · ${dollarsText(mine!.lockedDollars, 0)} in puts` : ""
              }`,
        )}
      />
      <StatBlock
        tint="call"
        icon={<HandCoins size={16} />}
        label="Premium earned"
        value={v(() => <Amount size="lg" value={mine!.earnedAda} unit="ADA" />)}
        foot={foot(
          () =>
            `Paid to you by buyers${dollarsText(mine!.earnedDollars) ? ` · ${dollarsText(mine!.earnedDollars)}` : ""}, last 25 transactions`,
        )}
      />
      <StatBlock
        tint="put"
        icon={<Umbrella size={16} />}
        label="Protection held"
        value={v(() => <Amount size="lg" value={mine!.putsCoverAda} unit="ADA" minDec={0} />)}
        foot={foot(() => (mine!.puts === 0n ? "No live puts held" : `${mine!.puts} live put${mine!.puts === 1n ? "" : "s"}`))}
      />
      {wallet && (
        <StatBlock
          icon={<Wallet size={16} />}
          label="Wallet"
          value={!mine ? "—" : <Amount size="lg" value={balances.get("lovelace") ?? 0n} unit="ADA" />}
          foot={!mine ? NO_WALLET : DOLLARS.map((d) => amt(balances.get(d.unit) ?? 0n, d.name)).join(" · ")}
        />
      )}
    </div>
  );
}
