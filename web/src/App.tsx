import { useEffect, useState } from "react";
import { mintTestDollars } from "sworn-off-chain";

import { keyMissing, NETWORK, provider, QUOTE } from "./chain";
import { show } from "./format";
import { Earn } from "./pages/Earn";
import { Market } from "./pages/Market";
import { Portfolio } from "./pages/Portfolio";
import { Protect } from "./pages/Protect";
import { TxFlow } from "./TxFlow";
import { useWallet } from "./wallet";

// Plain, unstyled shell (BRIEF D: the visual design comes later from a
// separate design system). Four pages, a wallet bar and the test faucet.

const PAGES = { Earn, Protect, Market, Portfolio } as const;
type Page = keyof typeof PAGES;

/** The page named by the URL hash (#earn, #protect, #market, #portfolio). */
function pageFromHash(): Page {
  const h = window.location.hash.slice(1).toLowerCase();
  return (Object.keys(PAGES) as Page[]).find((p) => p.toLowerCase() === h) ?? "Earn";
}

export function App() {
  const [page, setPageState] = useState<Page>(pageFromHash);
  const setPage = (p: Page) => {
    window.location.hash = p.toLowerCase();
    setPageState(p);
  };
  useEffect(() => {
    const onHash = () => setPageState(pageFromHash());
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);
  const Current = PAGES[page];
  return (
    <main>
      <h1>Sworn</h1>
      <p>Fully collateralised options on Cardano. They cannot default, need no oracle and never liquidate. Preprod test network.</p>
      {keyMissing && (
        <p>
          <strong>Setup:</strong> DEMETER_API_KEY is missing. Put it in web/.env and restart <code>just web</code>.
        </p>
      )}
      <WalletBar />
      <nav>
        {(Object.keys(PAGES) as Page[]).map((p) => (
          <button key={p} onClick={() => setPage(p)} disabled={p === page}>
            {p}
          </button>
        ))}
      </nav>
      <hr />
      <Current />
    </main>
  );
}

function WalletBar() {
  const { installed, wallet, address, balances, connect, disconnect, settings, error, hasStakeKey } = useWallet();
  return (
    <section>
      {settings?.current.paused && (
        <p>
          <strong>Sworn is paused.</strong> Writing and buying are off; exercising, closing, reclaiming and cancelling
          always work.
        </p>
      )}
      {error && <p>{error}</p>}
      {!wallet ? (
        <p>
          {installed.length === 0
            ? "No Cardano wallet found. Install Eternl or Lace, set it to preprod, and reload."
            : installed.map((w) => (
                <button key={w.id} onClick={() => connect(w.id)}>
                  Connect {w.name}
                </button>
              ))}
        </p>
      ) : (
        <>
          <p>
            {address?.slice(0, 20)}…{address?.slice(-8)} · {show(balances.get("lovelace") ?? 0n)} ADA ·{" "}
            {show(balances.get(QUOTE) ?? 0n)} tUSD <button onClick={disconnect}>Disconnect</button>
          </p>
          {!hasStakeKey && <p>This address has no stake key: you can buy and exercise, but not write options.</p>}
          <details>
            <summary>Get test dollars</summary>
            <p>
              tUSD is an unbacked test stand-in for USDCx, from an open faucet: anyone can mint up to 1,000 per
              transaction. It has no value.
            </p>
            <TxFlow
              label="Get 1,000 test dollars"
              build={async () => (await mintTestDollars({ provider, network: NETWORK, wallet, amount: 1_000_000_000n })).built}
            />
          </details>
        </>
      )}
    </section>
  );
}
