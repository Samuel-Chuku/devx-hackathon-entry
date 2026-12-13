import "./landing.css";

import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { collateral } from "sworn-off-chain";

import { QUOTE } from "../chain";
import { amt, dayText, seriesLabel, usd, usdFine } from "../format";
import { groupListings, useMarket } from "../market";
import { writerPayoff } from "../payoff";
import { useAdaPrice } from "../price";
import { ThemeSwitch } from "../shell/Shell";
import { useOptionsWritten } from "../stats";
import { ChoiceCards } from "../ui/cards";
import { Pill } from "../ui/controls";
import { KpiStrip, LoadingNum } from "../ui/display";
import { Check } from "../ui/icons";
import { Illustration } from "../ui/Illustration";
import { Ticket } from "../ui/Ticket";
import { LandingCta, LandingMore, ThreeWays } from "./LandingMore";

// The landing page on `/` (components.md §15, §18, §19): the shell without
// the rail, a hero with a real (example) Payoff ticket, a live ticker of
// listings, protocol totals, and the three ways to use Sworn. The only page
// with background motion; all of it stops when motion is reduced.

function useReducedMotion(): boolean {
  const [reduced] = useState(() => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false);
  return reduced;
}

/** Fade a section up once when it scrolls into view. */
function Reveal({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [inView, setInView] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || !("IntersectionObserver" in window)) return setInView(true);
    const io = new IntersectionObserver(
      ([e]) => {
        if (e?.isIntersecting) {
          setInView(true);
          io.disconnect();
        }
      },
      { threshold: 0.15 },
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);
  return (
    <div ref={ref} className={`sw-reveal${inView ? " is-in" : ""}`}>
      {children}
    </div>
  );
}

// Three hockey-stick payoff lines across the hero; the dot rides the front one.
const CURVES = [
  "M -40 470 L 760 470 C 900 470 1000 360 1480 140",
  "M -40 360 L 600 360 C 740 360 860 270 1480 40",
  "M -40 570 L 920 570 C 1060 570 1160 480 1480 320",
];

function HeroBackground() {
  const reduced = useReducedMotion();
  return (
    <div className="sw-hero__bg" aria-hidden="true">
      <div className="sw-hero__grid" />
      <svg className="sw-hero__curves" viewBox="0 0 1440 640" preserveAspectRatio="xMidYMid slice">
        {CURVES.map((d) => (
          <path key={d} d={d} pathLength={1} className="sw-hero__curve" vectorEffect="non-scaling-stroke" />
        ))}
        {!reduced && (
          <circle r="4" className="sw-hero__dot">
            <animateMotion dur="12s" repeatCount="indefinite" path={CURVES[0]} begin="3s" />
          </circle>
        )}
      </svg>
    </div>
  );
}

/** The stickers sit above the masked background, so the fade never hides them. */
function HeroStickers() {
  return (
    <div className="sw-hero__stickers" aria-hidden="true">
      <span className="sw-sticker sw-sticker--earn">
        <Illustration name="earn" width="100%" height="100%" />
      </span>
      <span className="sw-sticker sw-sticker--protect">
        <Illustration name="protect" width="100%" height="100%" />
      </span>
      <span className="sw-sticker sw-sticker--market">
        <Illustration name="market" width="100%" height="100%" />
      </span>
    </div>
  );
}

/** A sample Earn quote on the real Payoff ticket: non-interactive, labelled "Example". */
function ExampleTicket({ price }: { price?: number }) {
  const K = price ? Math.ceil(price * 1.2 * 100) / 100 : 0.2;
  const size = 1000;
  const gross = 25;
  const net = gross * 0.9;
  const expiry = useMemo(() => Math.ceil((Date.now() + 30 * 86_400_000) / 3_600_000) * 3_600_000, []);
  const { pl, breakeven } = writerPayoff("call", size, net, K);
  const ada = (n: number) => BigInt(Math.round(n * 1_000_000));
  return (
    <Ticket
      kind="call"
      label="Example Payoff ticket"
      status={{ tone: "neutral", text: "Example" }}
      sentence={
        <>
          Get paid <b>{amt(ada(net), "ADA")}</b> as your options sell, to sell <b>{amt(ada(size), "ADA", 0)}</b> at{" "}
          <b>{usd(K)}</b> any time before <b>{dayText(expiry)}</b>.
        </>
      }
      heroLabel="You get paid"
      hero={{ value: ada(net), unit: "ADA" }}
      terms={{ strike: usd(K), expiry: dayText(expiry), size: amt(ada(size), "ADA", 0) }}
      expiry={{ at: expiry, state: "quote" }}
      chart={{ pl, strike: K, now: price, breakeven, lossLabel: "Upside given up", unit: "ADA" }}
      facts={[
        { label: "Most you can lose", value: `Upside above ${usd(K)}` },
        { label: "Breakeven at expiry", value: breakeven ? usdFine(breakeven) : "None" },
        {
          label: "Your ADA keeps staking",
          value: (
            <>
              <Check size={16} />
              Yes, to your pool
            </>
          ),
        },
      ]}
      feeLine={`If every option sells. Buyers pay ${gross}.00 ADA; the 10% fee is already taken off.`}
    />
  );
}

export function Landing() {
  const market = useMarket();
  const price = useAdaPrice();
  const written = useOptionsWritten();
  const now = BigInt(Date.now());

  const live = useMemo(() => groupListings(market.listings, now).flat(), [market.listings]); // eslint-disable-line react-hooks/exhaustive-deps
  const openPositions = market.positions.filter((p) => p.position.series.expiry > now && p.position.outstanding > 0n);
  const openInterest = openPositions.reduce((n, p) => n + p.position.outstanding, 0n);
  const lockedAda = openPositions.reduce((n, p) => {
    const c = collateral(p.position.series);
    return c.unit === "lovelace" ? n + c.perToken * p.position.outstanding : n;
  }, 0n);

  // Ticker items, from live listings (live promises, so the orange dots are honest).
  const items = live.map(
    (l) => `${seriesLabel(l.series!)} · ${amt(l.listing.pricePerUnit, l.listing.priceAsset === "lovelace" ? "ADA" : l.listing.priceAsset === QUOTE ? "tUSD" : "")}`,
  );
  // Repeat short lists so one copy is wider than the screen, then duplicate for the loop.
  const copy: string[] = [];
  while (items.length && copy.length < 8) copy.push(...items);

  return (
    <div className="sw-land">
      <header className="sw-landbar">
        <a className="sw-landbar__logo" href="#" aria-label="Sworn, home">
          <img src="/brand/logo-mark.svg" alt="" width={28} height={28} />
          <span className="sw-landbar__word">sworn</span>
        </a>
        <div className="sw-landbar__right">
          <ThemeSwitch />
          <a className="sw-btn sw-btn--ink sw-btn--md" href="#earn">
            Launch app
          </a>
        </div>
      </header>

      <section className="sw-hero">
        <HeroBackground />
        <HeroStickers />
        <div className="sw-hero__in">
          <div>
            <Pill>Live on Cardano preprod</Pill>
            <h1>Options that can't default.</h1>
            <p className="sw-hero__sub">
              Every Sworn option is fully backed before it exists. No oracle, no liquidations, and your ADA keeps staking
              while it works.
            </p>
            <div className="sw-hero__cta">
              <a className="sw-btn sw-btn--promise sw-btn--lg" href="#earn">
                Start earning
              </a>
              <a className="sw-btn sw-btn--white sw-btn--lg" href="#market">
                See the market
              </a>
            </div>
          </div>
          <ExampleTicket price={price} />
        </div>
      </section>

      <div className="sw-ticker" aria-label="Live listings">
        {copy.length === 0 ? (
          <div className="sw-ticker__static">{market.loading ? "Reading the chain…" : "No listings yet. Be the first to write one."}</div>
        ) : (
          <div className="sw-ticker__track">
            {[0, 1].map((half) => (
              <div key={half} style={{ display: "flex" }} aria-hidden={half === 1}>
                {copy.map((t, i) => (
                  <span className="sw-ticker__item" key={`${half}-${i}`}>
                    {t}
                    <span className="sw-ticker__dot" />
                  </span>
                ))}
              </div>
            ))}
          </div>
        )}
      </div>

      {!market.error && (
        <div className="sw-land__section">
          <Reveal>
            <KpiStrip
              items={[
                { label: "Open interest", value: market.loading ? <LoadingNum /> : `${openInterest} options` },
                {
                  label: "Options written",
                  value: written === undefined ? <LoadingNum /> : written === null ? "Unavailable" : written.toString(),
                },
                { label: "ADA locked in calls", value: market.loading ? <LoadingNum /> : amt(lockedAda, "ADA", 0) },
                { label: "Fee to sellers", value: "10%" },
              ]}
            />
          </Reveal>
        </div>
      )}

      <LandingMore Reveal={Reveal} />

      <div className="sw-land__section">
        <Reveal>
          <h2>Three ways to use Sworn</h2>
          <ChoiceCards />
          <ThreeWays />
        </Reveal>
      </div>

      <LandingCta Reveal={Reveal} />

      <footer className="sw-land__foot">
        Sworn: fully collateralised options on Cardano. A prototype on the preprod test network, not audited. tUSD is
        an unbacked test stand-in for USDCx.
      </footer>
    </div>
  );
}
