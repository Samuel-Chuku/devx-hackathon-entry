import "./tour.css";

import { useEffect, useLayoutEffect, useRef, useState } from "react";

import { Button } from "../ui/controls";
import { ArrowLeft, ChevronRight, X } from "../ui/icons";
import { useWallet } from "../wallet";

// The tour: the page dims, a spotlight moves from one control to the next,
// and a small card beside it says what that control does, with Back and Next.
// It starts by itself the first time someone enters the app, and again from
// "Take the tour" in the sidebar. Targets carry data-tour="…"; a step whose
// target is not on screen (the rail on a phone) is skipped.

/** The official Cardano testnet faucet (choose Preprod there). */
export const ADA_FAUCET = "https://docs.cardano.org/cardano-testnets/tools/faucet";

const KEY = "sworn.tour";

type Step = {
  target: string;
  title: string;
  body: string;
  page?: string;
  /** Where to point instead when the target is hidden (the sidebar, on a phone), and what to add to the text then. */
  phone?: { target: string; note: string };
};

const IN_MENU = { target: "wallet", note: "On a phone it is in the wallet menu, up here, once a wallet is connected." };

function steps(connected: boolean): Step[] {
  return [
    {
      target: "wallet",
      title: connected ? "Your wallet" : "Connect a wallet",
      body: connected
        ? "Your balance and address. Open it to copy the address, see it on the explorer or disconnect."
        : "Eternl or Lace, set to the Preprod test network. Sworn asks your wallet to sign; it never holds your keys.",
    },
    {
      target: "faucet-ada",
      title: "Get test ADA",
      body: "A new wallet starts empty. This opens the Cardano testnet faucet: choose Preprod and paste your address.",
      phone: IN_MENU,
    },
    {
      target: "faucet-usdm",
      title: "Get test dollars",
      body: "Options settle in tUSDM, Moneta's test USDM, by default: this opens Moneta's page to claim some. Sworn's own tUSD is one click away just below.",
      phone: IN_MENU,
    },
    {
      target: "earn",
      title: "Earn",
      body: "Write covered calls on ADA you hold: you are paid a premium today, and your ADA keeps staking to your pool.",
    },
    {
      target: "ticket",
      page: "earn",
      title: "The Payoff ticket",
      body: "Every trade happens here: the promise in one sentence, what you get, the most you can lose. The button shows the full cost before you sign.",
    },
    {
      target: "protect",
      title: "Protect",
      body: "Insure your ADA below a price until a date, for a fee you know upfront. Or write a put and get paid for it.",
    },
    {
      target: "market",
      title: "Market",
      body: "Every option for sale, grouped by series. Pick one and buy it on the ticket beside the list.",
    },
    {
      target: "portfolio",
      title: "Portfolio",
      body: "What you wrote, hold and listed. Exercise what you bought; close, reclaim or cancel what you wrote.",
    },
    {
      target: "activity",
      title: "Activity",
      body: "Every transaction from your wallet in plain words, with what it changed and a link to it.",
    },
    {
      target: "tour",
      title: "That's the tour",
      body: "Start with test ADA and test dollars, then write a call on Earn. Take the tour again any time from here.",
      phone: { target: "wallet", note: "On a phone, the tour is in the wallet menu." },
    },
  ];
}

/** First visit to the app: start the tour once. */
export function useTour(): [number | null, (step: number | null) => void] {
  const [step, setStep] = useState<number | null>(() => (localStorage.getItem(KEY) ? null : 0));
  return [
    step,
    (s) => {
      if (s === null) localStorage.setItem(KEY, "seen");
      setStep(s);
    },
  ];
}

const visible = (el: Element) => {
  const r = el.getBoundingClientRect();
  return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== "hidden";
};
const find = (target: string) => [...document.querySelectorAll(`[data-tour="${target}"]`)].find(visible);

const PAD = 6;
const GAP = 16;
const CARD_W = 320;

type Box = { x: number; y: number; w: number; h: number };

/** Where the card goes: beside the target if it fits (right, left, below, above), else the bottom of the screen. */
function place(t: Box, cw: number, ch: number): { left: number; top: number } {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const clampY = (y: number) => Math.min(Math.max(y, 12), vh - ch - 12);
  const clampX = (x: number) => Math.min(Math.max(x, 12), vw - cw - 12);
  if (t.x + t.w + GAP + cw <= vw - 12) return { left: t.x + t.w + GAP, top: clampY(t.y + t.h / 2 - ch / 2) };
  if (t.x - GAP - cw >= 12) return { left: t.x - GAP - cw, top: clampY(t.y + t.h / 2 - ch / 2) };
  if (t.y + t.h + GAP + ch <= vh - 12) return { left: clampX(t.x + t.w / 2 - cw / 2), top: t.y + t.h + GAP };
  if (t.y - GAP - ch >= 12) return { left: clampX(t.x + t.w / 2 - cw / 2), top: t.y - GAP - ch };
  return { left: clampX(vw / 2 - cw / 2), top: vh - ch - 12 };
}

export function Tour({ step, setStep, page }: { step: number; setStep: (s: number | null) => void; page: string }) {
  const { address } = useWallet();
  const all = steps(!!address);
  const s = all[Math.min(step, all.length - 1)]!;
  const [box, setBox] = useState<Box>();
  const [dir, setDir] = useState(1);
  const card = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number }>();
  const [onPhone, setOnPhone] = useState(false);

  // A step that lives on another page goes there first.
  useEffect(() => {
    if (s.page && page !== s.page) location.hash = s.page;
  }, [s.page, page]);

  // Follow the target: find it (skipping steps with nothing on screen), bring it into view, track it.
  useEffect(() => {
    let alive = true;
    let tries = 0;
    let raf = 0;
    let measured = false;
    const measure = () => {
      if (!alive) return;
      const own = find(s.target);
      const el = own ?? (s.phone ? find(s.phone.target) : undefined);
      setOnPhone(!own && !!el);
      if (!el) {
        // Give a page change a moment to render, then skip.
        if (s.page && page !== s.page && tries++ < 20) raf = window.setTimeout(measure, 50) as unknown as number;
        else {
          const n = step + dir;
          setStep(n < 0 || n >= all.length ? null : n);
        }
        return;
      }
      const vh = window.innerHeight;
      const r = el.getBoundingClientRect();
      // Taller than half the screen (the ticket): light its top half-screen and leave room for the card.
      const tall = r.height > vh * 0.6;
      if (tall ? Math.abs(r.top - 88) > 4 && !measured : r.top < 0 || r.bottom > vh) {
        if (tall) window.scrollBy({ top: r.top - 88, behavior: "instant" as ScrollBehavior });
        else el.scrollIntoView({ block: "center", behavior: "instant" as ScrollBehavior });
      }
      measured = true;
      const q = el.getBoundingClientRect();
      const top = Math.max(q.top, 8);
      const bottom = Math.min(q.bottom, tall ? top + vh * 0.5 : vh - 8);
      setBox({ x: q.left - PAD, y: top - PAD, w: q.width + 2 * PAD, h: bottom - top + 2 * PAD });
    };
    measure();
    const again = () => measure();
    window.addEventListener("resize", again);
    window.addEventListener("scroll", again, true);
    return () => {
      alive = false;
      clearTimeout(raf);
      window.removeEventListener("resize", again);
      window.removeEventListener("scroll", again, true);
    };
  }, [s.target, step, dir, all.length, setStep, page]);

  useLayoutEffect(() => {
    if (!box || !card.current) return;
    const c = card.current.getBoundingClientRect();
    setPos(place(box, c.width, c.height));
  }, [box, step]);

  useEffect(() => {
    card.current?.querySelector<HTMLButtonElement>(".sw-tour__next")?.focus({ preventScroll: true });
  }, [step]);

  const go = (d: number) => {
    setDir(d);
    const n = step + d;
    setStep(n >= all.length ? null : Math.max(0, n));
  };

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") setStep(null);
      if (e.key === "ArrowRight") go(1);
      if (e.key === "ArrowLeft" && step > 0) go(-1);
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  });

  const last = step === all.length - 1;
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  return (
    <div className="sw-tour">
      {box && (
        <>
          {/* The dim, with a hole over the target: the hole is unpainted, so the target stays clickable. */}
          <svg className="sw-tour__dim" width={vw} height={vh} aria-hidden="true">
            <path
              fillRule="evenodd"
              d={`M0 0H${vw}V${vh}H0Z M${box.x + 12} ${box.y}H${box.x + box.w - 12}Q${box.x + box.w} ${box.y} ${box.x + box.w} ${box.y + 12}V${box.y + box.h - 12}Q${box.x + box.w} ${box.y + box.h} ${box.x + box.w - 12} ${box.y + box.h}H${box.x + 12}Q${box.x} ${box.y + box.h} ${box.x} ${box.y + box.h - 12}V${box.y + 12}Q${box.x} ${box.y} ${box.x + 12} ${box.y}Z`}
            />
          </svg>
          <div className="sw-tour__ring" style={{ left: box.x, top: box.y, width: box.w, height: box.h }} aria-hidden="true" />
        </>
      )}
      <div
        ref={card}
        className="sw-tour__card"
        role="dialog"
        aria-labelledby="sw-tour-title"
        aria-describedby="sw-tour-body"
        style={{ width: Math.min(CARD_W, vw - 24), left: pos?.left ?? -9999, top: pos?.top ?? 0, visibility: pos ? "visible" : "hidden" }}
      >
        <div className="sw-tour__top">
          <span className="sw-tour__count">
            {step + 1} of {all.length}
          </span>
          <button type="button" className="sw-iconbtn sw-tour__x" aria-label="Close the tour" onClick={() => setStep(null)}>
            <X size={16} />
          </button>
        </div>
        <h2 id="sw-tour-title">{s.title}</h2>
        <p id="sw-tour-body">
          {s.body}
          {onPhone && s.phone && <> {s.phone.note}</>}
        </p>
        <div className="sw-tour__dots" aria-hidden="true">
          {all.map((_, i) => (
            <span key={i} className={i === step ? "is-on" : undefined} />
          ))}
        </div>
        <div className="sw-tour__btns">
          {step > 0 ? (
            <Button size="sm" onClick={() => go(-1)}>
              <ArrowLeft size={16} />
              Back
            </Button>
          ) : (
            <button type="button" className="sw-btn sw-btn--ghost sw-btn--sm" onClick={() => setStep(null)}>
              Skip tour
            </button>
          )}
          <Button className="sw-tour__next" size="sm" variant="ink" onClick={() => go(1)}>
            {last ? "Done" : "Next"}
            {!last && <ChevronRight size={16} />}
          </Button>
        </div>
      </div>
    </div>
  );
}
