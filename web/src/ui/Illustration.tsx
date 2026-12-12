import "./display.css";

import earn from "../illustrations/earn.svg?raw";
import empty from "../illustrations/empty.svg?raw";
import exercise from "../illustrations/exercise.svg?raw";
import faucet from "../illustrations/faucet.svg?raw";
import market from "../illustrations/market.svg?raw";
import protect from "../illustrations/protect.svg?raw";
import sealed from "../illustrations/sealed.svg?raw";
import wallet from "../illustrations/wallet.svg?raw";

// The shipped illustration set, inlined as-is (never redrawn, never blurred).
// The files are our own committed assets, so inlining their markup is safe.
const SET = { earn, empty, exercise, faucet, market, protect, sealed, wallet } as const;
export type IllustrationName = keyof typeof SET;

/** Sizes from components.md §18: 160×120 (empty states), 96×72 (tx done), 150×112 (cards). */
export function Illustration({ name, width, height }: { name: IllustrationName; width: number | string; height: number | string }) {
  return (
    <span
      className="sw-illo"
      style={{ width, height }}
      aria-hidden="true"
      dangerouslySetInnerHTML={{ __html: SET[name] }}
    />
  );
}
