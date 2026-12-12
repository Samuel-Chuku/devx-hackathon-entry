import type { Series } from "sworn-off-chain";

import { dateText, show, strikeText } from "./format";

/** One line describing a series, in plain words. */
export function seriesText(s: Series): string {
  const strike = strikeText(s.strikeNum, s.strikeDen);
  const size = show(s.unitSize);
  const expired = BigInt(Date.now()) >= s.expiry;
  const when = `${expired ? "expired" : "until"} ${dateText(s.expiry)}`;
  return s.kind === "call"
    ? `Call: buy ${size} ADA at ${strike} tUSD/ADA, ${when}`
    : `Put: sell ${size} ADA at ${strike} tUSD/ADA, ${when}`;
}
