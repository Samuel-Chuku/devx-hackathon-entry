import { useEffect, useState } from "react";

import { Activity } from "./pages/Activity";
import { Earn } from "./pages/Earn";
import { Landing } from "./pages/Landing";
import { Market } from "./pages/Market";
import { Portfolio } from "./pages/Portfolio";
import { Protect } from "./pages/Protect";
import { type PageId, PAGES, Shell } from "./shell/Shell";

// Hash routes: #earn, #protect, #market, #portfolio, #activity; the landing page on no hash.
const VIEWS: Record<PageId, () => JSX.Element> = { earn: Earn, protect: Protect, market: Market, portfolio: Portfolio, activity: Activity };

type Route = PageId | "home";

/** The landing page on `/` (no hash); the app pages on #earn, #protect, #market, #portfolio. */
function pageFromHash(): Route {
  const h = window.location.hash.replace(/^#\/?/, "").toLowerCase();
  if (h === "") return "home";
  return PAGES.find((p) => p.id === h)?.id ?? "earn";
}

export function App() {
  const [page, setPage] = useState<Route>(pageFromHash);
  useEffect(() => {
    const onHash = () => {
      setPage(pageFromHash());
      window.scrollTo(0, 0);
    };
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);
  useEffect(() => {
    document.title = page === "home" ? "Sworn: options that can't default" : `${PAGES.find((p) => p.id === page)!.title} · Sworn`;
  }, [page]);
  if (page === "home") return <Landing />;
  const View = VIEWS[page];
  return (
    <Shell page={page}>
      <View key={page} />
    </Shell>
  );
}
