import "./guide.css";

import { useState } from "react";

import { QUOTE } from "../chain";
import { Button } from "../ui/controls";
import { ArrowUpRight, Check, Copy, X } from "../ui/icons";
import { useWallet } from "../wallet";

// "Start here": the five steps from a brand-new wallet to a first promise,
// above every app page until the visitor hides it. Steps tick themselves off
// from what the app can see (a wallet installed, connected, holding test ADA,
// holding test dollars); the last one is a pointer, never ticked.

/** The official Cardano testnet faucet (pick Preprod there). */
export const ADA_FAUCET = "https://docs.cardano.org/cardano-testnets/tools/faucet";

const KEY = "sworn.guide";
const MIN_ADA = 5_000_000n;

export function useGuide(): [boolean, (open: boolean) => void] {
  const [open, setOpen] = useState(() => localStorage.getItem(KEY) !== "hidden");
  return [
    open,
    (v: boolean) => {
      localStorage.setItem(KEY, v ? "shown" : "hidden");
      setOpen(v);
    },
  ];
}

export function Guide({
  onHide,
  openWallet,
  openFaucet,
}: {
  onHide: () => void;
  openWallet: () => void;
  openFaucet: () => void;
}) {
  const { installed, address, balances } = useWallet();
  const [copied, setCopied] = useState(false);
  const ada = balances.get("lovelace") ?? 0n;
  const tusd = balances.get(QUOTE) ?? 0n;

  const steps = [
    {
      title: "Get a wallet",
      body: "Install Eternl or Lace, then switch it to the Preprod test network.",
      done: installed.length > 0,
      action: (
        <span className="sw-guide__links">
          <a className="sw-btn sw-btn--ghost sw-btn--sm" href="https://eternl.io" target="_blank" rel="noreferrer">
            Eternl <ArrowUpRight size={14} />
          </a>
          <a className="sw-btn sw-btn--ghost sw-btn--sm" href="https://www.lace.io" target="_blank" rel="noreferrer">
            Lace <ArrowUpRight size={14} />
          </a>
        </span>
      ),
    },
    {
      title: "Connect it",
      body: "Sworn reads your balances and asks your wallet to sign. It never holds your keys.",
      done: !!address,
      action: address ? null : (
        <Button size="sm" variant="ink" onClick={openWallet}>
          Connect wallet
        </Button>
      ),
    },
    {
      title: "Get test ADA",
      body: "Free from the Cardano faucet: choose Preprod and paste your address.",
      done: !!address && ada >= MIN_ADA,
      action: (
        <span className="sw-guide__links">
          {address && (
            <button
              type="button"
              className="sw-btn sw-btn--ghost sw-btn--sm"
              onClick={() => {
                void navigator.clipboard?.writeText(address).then(() => setCopied(true));
                setTimeout(() => setCopied(false), 2000);
              }}
            >
              <Copy size={14} /> {copied ? "Copied" : "Copy address"}
            </button>
          )}
          <a className="sw-btn sw-btn--ghost sw-btn--sm" href={ADA_FAUCET} target="_blank" rel="noreferrer">
            ADA faucet <ArrowUpRight size={14} />
          </a>
        </span>
      ),
    },
    {
      title: "Get test dollars",
      body: "1,000 tUSD from Sworn's own faucet, to buy protection and to exercise calls.",
      done: !!address && tusd > 0n,
      action: (
        <Button size="sm" onClick={openFaucet}>
          Get test dollars
        </Button>
      ),
    },
    {
      title: "Make a promise",
      body: "Write a call on Earn, buy an option on Market, exercise it in Portfolio.",
      done: false,
      action: (
        <span className="sw-guide__links">
          <a className="sw-btn sw-btn--ghost sw-btn--sm" href="#earn">
            Earn
          </a>
          <a className="sw-btn sw-btn--ghost sw-btn--sm" href="#market">
            Market
          </a>
        </span>
      ),
    },
  ];
  const next = steps.findIndex((s) => !s.done);

  return (
    <section className="sw-guide" aria-labelledby="sw-guide-title">
      <div className="sw-guide__head">
        <div>
          <h2 id="sw-guide-title">Start here</h2>
          <p>Five steps from a new wallet to your first option, all on preprod with test money.</p>
        </div>
        <button type="button" className="sw-btn sw-btn--ghost sw-btn--sm" onClick={onHide}>
          Hide guide <X size={14} />
        </button>
      </div>
      <ol className="sw-guide__steps">
        {steps.map((s, i) => (
          <li
            key={s.title}
            className={`sw-guide__step${s.done ? " sw-guide__step--done" : ""}${i === next ? " sw-guide__step--next" : ""}`}
          >
            <span className="sw-guide__num" aria-hidden="true">
              {s.done ? <Check size={14} /> : i + 1}
            </span>
            <div className="sw-guide__text">
              <strong>
                {s.title}
                {s.done && <span className="sw-visually-hidden"> (done)</span>}
              </strong>
              <span>{s.body}</span>
              {!s.done && s.action}
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
}
