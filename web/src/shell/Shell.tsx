import "./shell.css";

import { createContext, type ReactNode, useContext, useEffect, useRef, useState } from "react";
import { mintTestDollars } from "sworn-off-chain";

import { DOLLARS, keyMissing, NETWORK, provider, QUOTE } from "../chain";
import { amt, shortAddr, shortAmount } from "../format";
import { Button, Pill, Segmented } from "../ui/controls";
import { Notice } from "../ui/display";
import {
  ArrowUpRight,
  BadgeDollarSign,
  ChartCandlestick,
  ChartPie,
  Copy,
  Droplets,
  ExternalLink,
  HandCoins,
  History,
  Info,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Plug,
  Sun,
  Umbrella,
  X,
} from "../ui/icons";
import { TokenIcon } from "../ui/TokenIcon";
import { TxAction } from "../ui/Tx";
import { useWallet } from "../wallet";
import { useRail, useTheme } from "./theme";
import { ADA_FAUCET, Tour, useTour } from "./Tour";

// The app shell (components.md §1): the always-dark rail (logo, four pages,
// "Get test dollars", network), the top bar (page title, theme switch,
// network pill, wallet pill) and the page container. Under 960px the rail
// becomes a bottom tab bar.

export const PAGES = [
  { id: "earn", title: "Earn", Icon: HandCoins },
  { id: "protect", title: "Protect", Icon: Umbrella },
  { id: "market", title: "Market", Icon: ChartCandlestick },
  { id: "portfolio", title: "Portfolio", Icon: ChartPie },
  { id: "activity", title: "Activity", Icon: History },
] as const;
export type PageId = (typeof PAGES)[number]["id"];

type ShellState = { openFaucet: () => void; openWallet: () => void };
const ShellCtx = createContext<ShellState>({ openFaucet: () => {}, openWallet: () => {} });
/** Open the faucet panel or the wallet picker from anywhere (empty states, tickets). */
export const useShell = () => useContext(ShellCtx);

export function Shell({ page, children }: { page: PageId; children: ReactNode }) {
  const [faucet, setFaucet] = useState(false);
  const [picker, setPicker] = useState(false);
  const [collapsed, setCollapsed] = useRail();
  const [tour, setTour] = useTour();
  const title = PAGES.find((p) => p.id === page)!.title;
  return (
    <ShellCtx.Provider value={{ openFaucet: () => setFaucet(true), openWallet: () => setPicker(true) }}>
      <div className={`sw-app${collapsed ? " sw-app--collapsed" : ""}`}>
        <Rail
          page={page}
          collapsed={collapsed}
          onToggle={() => setCollapsed(!collapsed)}
          faucetOpen={faucet}
          onFaucet={() => setFaucet((f) => !f)}
          onTour={() => setTour(0)}
        />
        <div className="sw-main">
          <header className="sw-topbar">
            <div className="sw-topbar__title">{title}</div>
            <div className="sw-topbar__right">
              <ThemeSwitch />
              <Pill>Preprod</Pill>
              <WalletPill picker={picker} setPicker={setPicker} onFaucet={() => setFaucet(true)} onTour={() => setTour(0)} />
            </div>
          </header>
          <main className="sw-page">
            <Notices />
            {children}
          </main>
        </div>
        <BottomBar page={page} />
        <Faucet open={faucet} onClose={() => setFaucet(false)} />
        {tour !== null && <Tour step={tour} setStep={setTour} page={page} />}
      </div>
    </ShellCtx.Provider>
  );
}

function Rail({
  page,
  collapsed,
  onToggle,
  faucetOpen,
  onFaucet,
  onTour,
}: {
  page: PageId;
  collapsed: boolean;
  onToggle: () => void;
  faucetOpen: boolean;
  onFaucet: () => void;
  onTour: () => void;
}) {
  // Collapsed, each label becomes a dark tag shown on hover or focus.
  return (
    <nav className="sw-rail" aria-label="Sworn">
      <div className="sw-rail__top">
        <a className="sw-rail__logo" href="#" aria-label="Sworn, home">
          <img src="/brand/logo-mark.svg" alt="" width={28} height={28} />
          <span className="sw-rail__word">sworn</span>
        </a>
        <button
          type="button"
          className="sw-rail__toggle"
          aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          aria-expanded={!collapsed}
          onClick={onToggle}
        >
          {collapsed ? <PanelLeftOpen /> : <PanelLeftClose />}
          <span className="sw-rail__label">{collapsed ? "Expand sidebar" : "Collapse sidebar"}</span>
        </button>
      </div>
      <div className="sw-rail__nav">
        {PAGES.map(({ id, title, Icon }) => (
          <a key={id} data-tour={id} className="sw-rail__item" href={`#${id}`} aria-current={id === page ? "page" : undefined}>
            <Icon />
            <span className="sw-rail__label">{title}</span>
          </a>
        ))}
      </div>
      <div className="sw-rail__foot">
        <button type="button" data-tour="tour" className="sw-rail__item" onClick={onTour}>
          <Info />
          <span className="sw-rail__label">Take the tour</span>
        </button>
        <button type="button" data-tour="faucet-usd" className="sw-rail__item" aria-expanded={faucetOpen} onClick={onFaucet}>
          <BadgeDollarSign />
          <span className="sw-rail__label">Get test dollars</span>
        </button>
        <a data-tour="faucet-usdm" className="sw-rail__item" href={DOLLARS[0]!.get} target="_blank" rel="noreferrer">
          <BadgeDollarSign />
          <span className="sw-rail__label">
            Get tUSDM <ArrowUpRight size={14} />
          </span>
        </a>
        <a data-tour="faucet-ada" className="sw-rail__item" href={ADA_FAUCET} target="_blank" rel="noreferrer">
          <Droplets />
          <span className="sw-rail__label">
            Get test ADA <ArrowUpRight size={14} />
          </span>
        </a>
        <div className="sw-rail__divider" />
        <div className="sw-rail__net" tabIndex={collapsed ? 0 : -1} aria-label="Network: Preprod">
          <span className="sw-rail__netdot" aria-hidden="true" />
          <span className="sw-rail__label">Preprod</span>
        </div>
      </div>
    </nav>
  );
}

function BottomBar({ page }: { page: PageId }) {
  return (
    <nav className="sw-bottombar" aria-label="Sworn">
      {PAGES.map(({ id, title, Icon }) => (
        <a key={id} data-tour={id} href={`#${id}`} aria-current={id === page ? "page" : undefined}>
          <Icon />
          {title}
        </a>
      ))}
    </nav>
  );
}

export function ThemeSwitch() {
  const [theme, setTheme] = useTheme();
  return (
    <Segmented
      label="Theme"
      value={theme}
      onChange={setTheme}
      options={[
        { value: "light", label: <Sun />, aria: "Light theme", icon: true },
        { value: "dark", label: <Moon />, aria: "Dark theme", icon: true },
      ]}
    />
  );
}

/** Close a popover on Escape or a click outside `ref`. */
function useDismiss(open: boolean, close: () => void) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close();
    const onDown = (e: MouseEvent) => ref.current && !ref.current.contains(e.target as Node) && close();
    window.addEventListener("keydown", onKey);
    window.addEventListener("mousedown", onDown);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("mousedown", onDown);
    };
  }, [open, close]);
  return ref;
}

function WalletPill({
  picker,
  setPicker,
  onFaucet,
  onTour,
}: {
  picker: boolean;
  setPicker: (v: boolean) => void;
  onFaucet: () => void;
  onTour: () => void;
}) {
  const { installed, wallet, walletName, address, balances, connect, disconnect, error } = useWallet();
  const ref = useDismiss(picker, () => setPicker(false));
  const [copied, setCopied] = useState(false);
  // Close the picker once a wallet connects (it would otherwise reopen as the menu).
  useEffect(() => {
    if (wallet) setPicker(false);
  }, [wallet, setPicker]);

  if (!wallet || !address) {
    return (
      <div className="sw-anchor" ref={ref} data-tour="wallet">
        <Button variant="ink" onClick={() => setPicker(!picker)} aria-expanded={picker}>
          <Plug />
          Connect wallet
        </Button>
        {picker && (
          <div className="sw-pop" role="menu" aria-label="Choose a wallet">
            {installed.length === 0 ? (
              <div className="sw-pop__note">No Cardano wallet found. Install Eternl or Lace.</div>
            ) : (
              installed.map((w) => (
                <button
                  key={w.id}
                  type="button"
                  role="menuitem"
                  className="sw-pop__row"
                  onClick={async () => {
                    await connect(w.id);
                  }}
                >
                  <img src={w.icon} alt="" />
                  {w.name}
                </button>
              ))
            )}
            {error && <div className="sw-pop__note sw-pop__note--error">{error}</div>}
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="sw-anchor" ref={ref} data-tour="wallet">
      <button type="button" className="sw-wpill" aria-expanded={picker} aria-label="Wallet menu" onClick={() => setPicker(!picker)}>
        <span className="sw-wpill__bal">
          <TokenIcon unit="lovelace" size={18} />
          {shortAmount(balances.get("lovelace") ?? 0n)}
        </span>
        <span className="sw-wpill__div" />
        <span className="sw-wpill__addr">{shortAddr(address)}</span>
        <span className="sw-wpill__avatar">{(walletName ?? "W").slice(0, 1).toUpperCase()}</span>
      </button>
      {picker && (
        <div className="sw-pop" role="menu" aria-label="Wallet">
          <div className="sw-bal" role="group" aria-label="Balances">
            <div className="sw-bal__head">
              <span>Balances</span>
              <span>{walletName}</span>
            </div>
            {[{ unit: "lovelace", name: "ADA", get: ADA_FAUCET }, ...DOLLARS].map((d) => {
              const n = balances.get(d.unit) ?? 0n;
              return (
                <div className="sw-bal__row" key={d.unit}>
                  <span className="sw-bal__name">
                    <TokenIcon unit={d.unit} size={18} />
                    {d.name}
                  </span>
                  <span className="sw-bal__val">
                    {amt(n, "").trim()}
                    {n === 0n &&
                      (d.get ? (
                        <a className="sw-bal__get" href={d.get} target="_blank" rel="noreferrer">
                          Get <ArrowUpRight size={12} />
                        </a>
                      ) : (
                        <button
                          type="button"
                          className="sw-bal__get"
                          onClick={() => {
                            setPicker(false);
                            onFaucet();
                          }}
                        >
                          Get
                        </button>
                      ))}
                  </span>
                </div>
              );
            })}
          </div>
          <button
            type="button"
            role="menuitem"
            className="sw-pop__row"
            onClick={() => {
              void navigator.clipboard?.writeText(address).then(() => setCopied(true));
              setTimeout(() => setCopied(false), 2000);
            }}
          >
            <Copy />
            {copied ? "Address copied" : "Copy address"}
          </button>
          <a
            role="menuitem"
            className="sw-pop__row"
            href={`https://preprod.cardanoscan.io/address/${address}`}
            target="_blank"
            rel="noreferrer"
          >
            <ExternalLink />
            View on explorer
          </a>
          <button
            type="button"
            role="menuitem"
            className="sw-pop__row sw-pop__mobile"
            onClick={() => {
              setPicker(false);
              onFaucet();
            }}
          >
            <BadgeDollarSign />
            Get test dollars
          </button>
          <a role="menuitem" className="sw-pop__row sw-pop__mobile" href={DOLLARS[0]!.get} target="_blank" rel="noreferrer">
            <BadgeDollarSign />
            Get tUSDM
          </a>
          <a role="menuitem" className="sw-pop__row sw-pop__mobile" href={ADA_FAUCET} target="_blank" rel="noreferrer">
            <Droplets />
            Get test ADA
          </a>
          <button
            type="button"
            role="menuitem"
            className="sw-pop__row sw-pop__mobile"
            onClick={() => {
              setPicker(false);
              onTour();
            }}
          >
            <Info />
            Take the tour
          </button>
          <button
            type="button"
            role="menuitem"
            className="sw-pop__row"
            onClick={() => {
              setPicker(false);
              disconnect();
            }}
          >
            <X />
            Disconnect
          </button>
        </div>
      )}
    </div>
  );
}

/** The tUSD faucet: unbacked test dollars, up to 1,000 per transaction. */
function Faucet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { wallet, balances } = useWallet();
  const { openWallet } = useShell();
  // Kept mounted while closed, so a transaction in flight keeps its state.
  return (
    <section className="sw-faucet" hidden={!open} aria-label="Get test dollars">
      <div className="sw-faucet__head">
        <h2>Get test dollars</h2>
        <button type="button" className="sw-iconbtn" aria-label="Close" onClick={onClose}>
          <X />
        </button>
      </div>
      <p>
        tUSD is Sworn's own unbacked test dollar on preprod. Anyone can mint up to 1,000 per transaction. It has no
        value. For Moneta's test USDM, use{" "}
        <a href={DOLLARS[0]!.get} target="_blank" rel="noreferrer">
          tUSDM from Moneta
        </a>
        .
      </p>
      <p>
        Minting needs a little test ADA for the network fee. A new wallet gets it from the{" "}
        <a href={ADA_FAUCET} target="_blank" rel="noreferrer">
          Cardano testnet faucet
        </a>{" "}
        (choose Preprod).
      </p>
      {wallet ? (
        <>
          <p>Wallet: {amt(balances.get(QUOTE) ?? 0n, "tUSD")}</p>
          <TxAction
            label="Get test dollars"
            icon={<BadgeDollarSign />}
            variant="ink"
            size="lg"
            build={async () =>
              (await mintTestDollars({ provider, network: NETWORK, wallet, amount: 1_000_000_000n })).built
            }
            details={() => [{ label: "Minted to your wallet", value: amt(1_000_000_000n, "tUSD") }]}
            doneText={() => "1,000 tUSD is in your wallet."}
            doneArt="none"
          />
        </>
      ) : (
        <Button variant="ink" size="lg" block onClick={openWallet}>
          <Plug />
          Connect wallet
        </Button>
      )}
    </section>
  );
}

/** Setup, pause and provider notices, above every page. */
function Notices() {
  const { settings, error, refresh, wallet, hasStakeKey } = useWallet();
  const items: ReactNode[] = [];
  if (keyMissing) {
    items.push(
      <Notice key="key">
        DEMETER_API_KEY is missing, so the app cannot read the chain. Put it in web/.env and restart <code>just web</code>.
      </Notice>,
    );
  }
  if (settings?.current.paused) {
    items.push(
      <Notice key="paused">
        Sworn is paused. Writing and buying are off. Exercising, closing, reclaiming and cancelling still work.
      </Notice>,
    );
  }
  if (error) {
    items.push(
      <Notice key="err">
        {error}{" "}
        <Button size="sm" onClick={() => void refresh()}>
          Try again
        </Button>
      </Notice>,
    );
  }
  if (wallet && !hasStakeKey) {
    items.push(
      <Notice key="stake">
        This wallet address has no stake key. You can buy and exercise, but writing needs one, because your collateral
        keeps staking to you.
      </Notice>,
    );
  }
  return items.length ? <div className="sw-page__notices">{items}</div> : null;
}

/** Page header (§2): H1 + one sentence, optional controls on the right. */
export function PageHead({ title, sub, right }: { title: string; sub: string; right?: ReactNode }) {
  return (
    <div className="sw-pagehead">
      <div>
        <h1>{title}</h1>
        <p>{sub}</p>
      </div>
      {right}
    </div>
  );
}
