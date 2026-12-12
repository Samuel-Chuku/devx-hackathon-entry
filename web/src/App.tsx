import { useEffect, useState } from "react";

import { Earn } from "./pages/Earn";
import { Market } from "./pages/Market";
import { Portfolio } from "./pages/Portfolio";
import { Protect } from "./pages/Protect";
import { type PageId, PAGES, Shell } from "./shell/Shell";

// Hash routes: #earn, #protect, #market, #portfolio (Earn by default).
const VIEWS: Record<PageId, () => JSX.Element> = { earn: Earn, protect: Protect, market: Market, portfolio: Portfolio };

function pageFromHash(): PageId {
  const h = window.location.hash.slice(1).toLowerCase();
  return PAGES.find((p) => p.id === h)?.id ?? "earn";
}

export function App() {
  const [page, setPage] = useState<PageId>(pageFromHash);
  useEffect(() => {
    const onHash = () => {
      setPage(pageFromHash());
      window.scrollTo(0, 0);
    };
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);
  useEffect(() => {
    document.title = `${PAGES.find((p) => p.id === page)!.title} · Sworn`;
  }, [page]);
  const View = VIEWS[page];
  return (
    <Shell page={page}>
      <View key={page} />
    </Shell>
  );
}
