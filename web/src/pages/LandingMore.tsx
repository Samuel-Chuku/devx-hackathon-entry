import type { ReactNode } from "react";

import {
  BadgeDollarSign,
  ChartCandlestick,
  Check,
  ChevronDown,
  Clock,
  HandCoins,
  Umbrella,
  Wallet,
} from "../ui/icons";
import { Illustration } from "../ui/Illustration";
import { PriceNow } from "../ui/PriceNow";

// The landing's case for Sworn, below the live numbers: why it fits DeFi,
// how it compares with margin-based options, who it is for, how a promise
// works, and a way in. Every claim here is a rule in spec/sworn.md or an
// on-chain fact a reader can check; no invented figures.

const REPO = "https://github.com/Samuel-Chuku/devx-hackathon-entry";

const WHY: { title: string; body: string }[] = [
  {
    title: "It cannot default",
    body: "The contract only mints an option next to the full collateral behind it, and burns it as that collateral is paid out. There are never more options than what is locked.",
  },
  {
    title: "No price oracle",
    body: "Exercising reads no price. The holder decides whether it is worth it, so there is no feed to manipulate or wait for.",
  },
  {
    title: "Nothing to liquidate",
    body: "The collateral is all there from the start: no margin calls, no liquidations, no keeper bots that have to stay online.",
  },
  {
    title: "Your ADA keeps staking",
    body: "Locked ADA sits at an address with your own stake key, and the contract refuses any move that changes it. Rewards and your governance vote stay with you; any explorer shows the locked ADA in your stake key's balance.",
  },
  {
    title: "A pause cannot trap funds",
    body: "Only writing and buying check the protocol's settings. Exercising, closing early, reclaiming and cancelling work even while Sworn is paused.",
  },
  {
    title: "Options are plain tokens",
    body: "The same terms always make the same token, so options from different writers trade as one, sell in part, and move like any other Cardano asset.",
  },
];

const COMPARE: { q: string; them: string; us: string }[] = [
  { q: "Can the seller fail to pay?", them: "Possible; margin and liquidations stand in between", us: "No. The full payout is locked before the option exists" },
  { q: "Needs a price oracle", them: "Yes, for margin and settlement", us: "No. The holder decides when to exercise" },
  { q: "Liquidations and keeper bots", them: "Yes", us: "None. Nothing is ever under-collateralised" },
  { q: "Your ADA while it backs a trade", them: "Usually handed over to the venue", us: "On your own stake key: still staking, still voting" },
  { q: "Most a buyer can lose", them: "The premium", us: "The premium, shown before you sign" },
];

const WHO: { icon: ReactNode; title: string; body: string; cta: string; href: string }[] = [
  {
    icon: <HandCoins />,
    title: "ADA holders who stake",
    body: "Name a price you would happily sell at and get paid for that promise today, on top of your staking rewards.",
    cta: "Write a call",
    href: "#earn",
  },
  {
    icon: <Umbrella />,
    title: "Holders worried about a drop",
    body: "Insure ADA below a price until a date. The fee is known upfront, and it is the most you can lose.",
    cta: "Buy protection",
    href: "#protect",
  },
  {
    icon: <BadgeDollarSign />,
    title: "Dollar holders",
    body: "Back a put with dollars: get paid now to promise to buy ADA at a lower price you already like.",
    cta: "Write a put",
    href: "#protect",
  },
  {
    icon: <ChartCandlestick />,
    title: "Traders",
    body: "Buy upside or downside with a known maximum loss, from writers whose payout is already on-chain.",
    cta: "See the market",
    href: "#market",
  },
  {
    icon: <Wallet />,
    title: "Builders",
    body: "Two Aiken validators and an open MeshJS library with a CLI. Build vaults that write calls, or hedges into your own app.",
    cta: "Read the code",
    href: REPO,
  },
];

const PRICING: { title: string; body: string }[] = [
  {
    title: "Writers set the terms",
    body: "Each writer picks the strike, the expiry and the premium. Price too high and nobody buys, so writers compete like sellers in any market.",
  },
  {
    title: "Buyers judge the price",
    body: "Before buying you see the payoff chart, the breakeven and the most you can lose, next to today's ADA price.",
  },
  {
    title: "Exercise swaps at the strike",
    body: "The contract checks only that the right amounts move before the expiry, which it reads from the chain's own clock. It never asks what ADA is worth.",
  },
  {
    title: "Self-interest brings in the market",
    body: "A call holder exercises only when ADA is worth more than the strike; otherwise buying ADA elsewhere is cheaper. No feed to manipulate, nothing to go stale.",
  },
];

const STEPS: { art: "earn" | "market" | "exercise"; title: string; body: string }[] = [
  {
    art: "earn",
    title: "Write and list",
    body: "A writer locks the collateral, mints the options and lists them for sale, in one transaction. ADA keeps staking to the writer.",
  },
  {
    art: "market",
    title: "Buy",
    body: "A buyer pays the premium; the writer receives it at once, less a 10% protocol fee. The options arrive in the buyer's wallet.",
  },
  {
    art: "exercise",
    title: "Exercise, or let it expire",
    body: "Before expiry the holder may exercise: for a call, pay the strike and take the ADA; for a put, hand over the ADA and take the dollars. Whatever is not exercised, the writer reclaims after expiry.",
  },
];

export function LandingMore({ Reveal }: { Reveal: (p: { children: ReactNode }) => ReactNode }) {
  return (
    <>
      <div className="sw-land__section">
        <Reveal>
          <h2>Why it fits DeFi</h2>
          <p className="sw-land__lead">
            Options let you sell upside you don't need, or insure against a fall. Sworn makes them safe to hold on-chain by
            locking every payout in advance.
          </p>
          <div className="sw-why">
            {WHY.map((w) => (
              <div className="sw-why__item" key={w.title}>
                <span className="sw-why__tick" aria-hidden="true">
                  <Check size={16} />
                </span>
                <h3>{w.title}</h3>
                <p>{w.body}</p>
              </div>
            ))}
          </div>
        </Reveal>
      </div>

      <div className="sw-land__section">
        <Reveal>
          <h2>Next to margin-based options</h2>
          <div className="sw-compare" role="table" aria-label="Sworn compared with margin-based options">
            <div className="sw-compare__row sw-compare__row--head" role="row">
              <span role="columnheader" />
              <span role="columnheader">Margin-based options</span>
              <span role="columnheader">Sworn</span>
            </div>
            {COMPARE.map((c) => (
              <div className="sw-compare__row" role="row" key={c.q}>
                <span role="rowheader">{c.q}</span>
                <span role="cell" className="sw-compare__them">
                  {c.them}
                </span>
                <span role="cell" className="sw-compare__us">
                  <Check size={16} />
                  {c.us}
                </span>
              </div>
            ))}
          </div>
        </Reveal>
      </div>

      <div className="sw-land__section">
        <Reveal>
          <h2>How prices work, with no oracle</h2>
          <p className="sw-land__lead">
            Nothing in Sworn needs to know what ADA is worth. People set every price; the contract only checks amounts and
            dates.
          </p>
          <div className="sw-pricing">
            <ol className="sw-pricing__list">
              {PRICING.map((p, i) => (
                <li key={p.title}>
                  <span className="sw-pricing__n">{i + 1}</span>
                  <div>
                    <h3>{p.title}</h3>
                    <p>{p.body}</p>
                  </div>
                </li>
              ))}
            </ol>
            <aside className="sw-pricing__ref">
              <PriceNow />
              <p>
                The app shows this live price beside every strike you pick and every option you buy, so you decide with the
                market in view. It is a reference from CoinGecko: no contract ever reads it.
              </p>
            </aside>
          </div>
        </Reveal>
      </div>

      <div className="sw-land__section">
        <Reveal>
          <h2>Who it's for</h2>
          <div className="sw-who">
            {WHO.map((w) => (
              <div className="sw-who__card" key={w.title}>
                <span className="sw-who__icon">{w.icon}</span>
                <h3>{w.title}</h3>
                <p>{w.body}</p>
                <a
                  className="sw-btn sw-btn--ghost sw-btn--sm"
                  href={w.href}
                  {...(w.href.startsWith("http") ? { target: "_blank", rel: "noreferrer" } : {})}
                >
                  {w.cta} ›
                </a>
              </div>
            ))}
          </div>
        </Reveal>
      </div>

      <div className="sw-land__section">
        <Reveal>
          <h2>How a promise works</h2>
          <ol className="sw-steps3">
            {STEPS.map((s, i) => (
              <li key={s.title}>
                <Illustration name={s.art} width={120} height={90} />
                <span className="sw-steps3__n">{i + 1}</span>
                <h3>{s.title}</h3>
                <p>{s.body}</p>
              </li>
            ))}
          </ol>
        </Reveal>
      </div>
    </>
  );
}

/** The closing band: try it on preprod, or read the code. */
export function LandingCta({ Reveal }: { Reveal: (p: { children: ReactNode }) => ReactNode }) {
  return (
    <div className="sw-land__section">
      <Reveal>
        <div className="sw-cta">
          <div>
            <h2>Try it in five minutes</h2>
            <p>
              Everything runs on Cardano preprod with test money. A short tour shows each button, and the sidebar links
              test ADA and test dollars.
            </p>
            <ul className="sw-cta__facts">
              <li>
                <Clock size={16} /> About five minutes, start to first option
              </li>
              <li>
                <Check size={16} /> No real funds, nothing to sign up for
              </li>
            </ul>
          </div>
          <div className="sw-cta__btns">
            <a className="sw-btn sw-btn--white sw-btn--lg" href="#earn">
              Launch app
            </a>
            <a className="sw-btn sw-btn--ghost sw-btn--lg" href={REPO} target="_blank" rel="noreferrer">
              Read the code ›
            </a>
          </div>
        </div>
      </Reveal>
    </div>
  );
}

const WAYS: { title: string; you: string; does: string; upLabel: string; up: string; downLabel: string; down: string }[] = [
  {
    title: "Earn: you hold ADA",
    you: "Lock, say, 100 ADA and promise to sell it at $0.16 each until a date. Buyers pay you a premium today.",
    does: "Your ADA keeps staking to your pool the whole time.",
    upLabel: "If ADA rises above $0.16",
    up: "A holder pays you $16 in tUSDM for the 100 ADA. You keep the premium; gains above $0.16 go to the holder.",
    downLabel: "If it stays below",
    down: "Nobody exercises. You reclaim all 100 ADA after expiry and keep the premium.",
  },
  {
    title: "Protect: you fear a drop",
    you: "Buy a put: the right to sell, say, 10 ADA at $0.10 until a date, for a fee you see before signing.",
    does: "Dollar holders write these puts and lock the dollars that pay you.",
    upLabel: "If ADA falls below $0.10",
    up: "Hand over the ADA and take $0.10 for each, from dollars already locked.",
    downLabel: "If it does not",
    down: "You lost the fee, nothing more.",
  },
  {
    title: "Trade: you want a view, capped",
    you: "Buy calls or puts from any writer on Market, in part or whole. They are tokens in your wallet.",
    does: "The payout is already locked on-chain, so it cannot fail.",
    upLabel: "If the price moves your way",
    up: "Exercise before expiry: swap at the strike, a better price than the market then gives.",
    downLabel: "If it does not",
    down: "Let it expire. The premium was the most you could lose.",
  },
];

/** "Three ways to use Sworn", explained: what you do, and what happens either way. */
export function ThreeWays() {
  return (
    <div className="sw-ways">
      {WAYS.map((w) => (
        <div className="sw-ways__col" key={w.title}>
          <h3>{w.title}</h3>
          <p>{w.you}</p>
          <p className="sw-ways__does">{w.does}</p>
          <dl>
            <dt>{w.upLabel}</dt>
            <dd>{w.up}</dd>
            <dt>{w.downLabel}</dt>
            <dd>{w.down}</dd>
          </dl>
        </div>
      ))}
    </div>
  );
}

const FAQ: { q: string; a: ReactNode }[] = [
  {
    q: "What does it cost, and who pays the fee?",
    a: (
      <>
        Buyers pay the listed premium and nothing more for the option. The protocol fee is 10% of the premium, taken from
        the seller's side and sent to a 2-of-3 treasury. Every transaction also has a small Cardano network fee and
        refundable deposits (min-ADA). The app shows the full change to your wallet before you sign.
      </>
    ),
  },
  {
    q: "Can the writer fail to pay me?",
    a: (
      <>
        No. The contract only mints an option next to the full collateral behind it: the ADA for a call, the dollars for a
        put. That collateral stays locked until the option is exercised, closed or expires, so the payout is already
        on-chain when you buy.
      </>
    ),
  },
  {
    q: "Does my ADA keep staking while it is locked?",
    a: (
      <>
        Yes. A position sits at an address carrying your own stake key, and the contract refuses any move that changes
        it. Cardano counts that ADA in your stake, so it earns your rewards and counts toward your vote. Delegate in your
        wallet as usual; Portfolio shows your stake key and the ADA locked under it.
      </>
    ),
  },
  {
    q: "How is the price set if there is no oracle?",
    a: (
      <>
        People set every price. Writers choose the strike, expiry and premium; buyers decide whether it is fair, with the
        live ADA price shown beside every choice. Exercising swaps assets at the strike, and the contract only checks the
        amounts and the date. A holder exercises only when it beats the market.
      </>
    ),
  },
  {
    q: "What is the most I can lose?",
    a: (
      <>
        As a buyer, the premium you paid, shown before you sign. As a call writer, the gains above your strike: you keep
        the premium either way. As a put writer, you may have to buy ADA at the strike when it trades lower, minus the
        premium you were paid.
      </>
    ),
  },
  {
    q: "What happens at expiry?",
    a: (
      <>
        Holders can exercise any time before expiry; nothing happens automatically. After expiry, options that were not
        exercised are worthless, and the writer reclaims whatever collateral is left from Portfolio. A writer can also
        close early by returning their own unsold or bought-back options.
      </>
    ),
  },
  {
    q: "Can Sworn freeze my funds?",
    a: (
      <>
        No. The admin can pause new writes and new sales. Exercising, closing early, reclaiming and cancelling never
        check that switch, so every way out works even while Sworn is paused.
      </>
    ),
  },
  {
    q: "Which tokens can I use, and is it on mainnet?",
    a: (
      <>
        Options settle in tUSDM, Moneta's test USDM, or tUSD, Sworn's own test dollar, and premiums can be paid in either
        or in ADA. Sworn runs on the preprod test network today and is not audited. The plan is an independent audit,
        then mainnet with USDM, DJED, iUSD and USDCx.
      </>
    ),
  },
];

/** Questions people ask first, as an accordion (native details, no script). */
export function LandingFaq({ Reveal }: { Reveal: (p: { children: ReactNode }) => ReactNode }) {
  return (
    <div className="sw-land__section">
      <Reveal>
        <h2>Questions</h2>
        <div className="sw-faq">
          {FAQ.map((f, i) => (
            <details key={f.q} className="sw-faq__item" open={i === 0}>
              <summary>
                <span>{f.q}</span>
                <ChevronDown size={18} />
              </summary>
              <p>{f.a}</p>
            </details>
          ))}
        </div>
      </Reveal>
    </div>
  );
}

const BLOB = `${REPO}/blob/main`;

/** The landing footer: brand, links, and what this is. */
export function LandingFooter() {
  return (
    <footer className="sw-lfoot">
      <div className="sw-lfoot__in">
        <div className="sw-lfoot__brand">
          <a className="sw-lfoot__logo" href="#" aria-label="Sworn, home">
            <img src="/brand/logo-mark.svg" alt="" width={28} height={28} />
            <span>sworn</span>
          </a>
          <p>Options on Cardano that cannot default, need no oracle and never liquidate. Your ADA keeps staking.</p>
        </div>
        <nav className="sw-lfoot__col" aria-label="App">
          <h3>App</h3>
          <a href="#earn">Earn</a>
          <a href="#protect">Protect</a>
          <a href="#market">Market</a>
          <a href="#portfolio">Portfolio</a>
          <a href="#activity">Activity</a>
        </nav>
        <nav className="sw-lfoot__col" aria-label="Build">
          <h3>Build</h3>
          <a href={REPO} target="_blank" rel="noreferrer">
            Code on GitHub
          </a>
          <a href={`${REPO}#how-to-test-in-5-minutes`} target="_blank" rel="noreferrer">
            Test it in 5 minutes
          </a>
          <a href={`${BLOB}/spec/sworn.md`} target="_blank" rel="noreferrer">
            Specification
          </a>
          <a href={`${BLOB}/docs/test-report.md`} target="_blank" rel="noreferrer">
            Test report
          </a>
          <a href={`${BLOB}/docs/pitch/sworn-pitch.pdf`} target="_blank" rel="noreferrer">
            Pitch deck
          </a>
        </nav>
        <nav className="sw-lfoot__col" aria-label="Preprod">
          <h3>Preprod</h3>
          <a href="https://docs.cardano.org/cardano-testnets/tools/faucet" target="_blank" rel="noreferrer">
            Get test ADA
          </a>
          <a href="https://tusdm.moneta.global/" target="_blank" rel="noreferrer">
            Get tUSDM
          </a>
          <a href={`${REPO}#preprod-deployment`} target="_blank" rel="noreferrer">
            Contract addresses
          </a>
          <a href="https://preprod.cardanoscan.io" target="_blank" rel="noreferrer">
            Cardanoscan (preprod)
          </a>
        </nav>
      </div>
      <div className="sw-lfoot__base">
        <span>Built by Samuel Chuku · Hirving Labs, for the Cardano DevX Hackathon.</span>
        <span>
          A prototype on the preprod test network, not audited. tUSDM and tUSD are test tokens with no value.
        </span>
      </div>
    </footer>
  );
}
