// The only icons Sworn may use (sworn-ui Law 6). Import icons from here, never
// from lucide-react directly, so the allowlist is enforced in one place.
import type { LucideProps } from "lucide-react";
import {
  AlertTriangle as L_AlertTriangle,
  ArrowDownLeft as L_ArrowDownLeft,
  ArrowLeft as L_ArrowLeft,
  ArrowUpRight as L_ArrowUpRight,
  BadgeDollarSign as L_BadgeDollarSign,
  ChartCandlestick as L_ChartCandlestick,
  ChartPie as L_ChartPie,
  Check as L_Check,
  ChevronDown as L_ChevronDown,
  ChevronLeft as L_ChevronLeft,
  ChevronRight as L_ChevronRight,
  Clock as L_Clock,
  Copy as L_Copy,
  ExternalLink as L_ExternalLink,
  Filter as L_Filter,
  HandCoins as L_HandCoins,
  History as L_History,
  Droplets as L_Droplets,
  Info as L_Info,
  Moon as L_Moon,
  PanelLeftClose as L_PanelLeftClose,
  PanelLeftOpen as L_PanelLeftOpen,
  Plug as L_Plug,
  Search as L_Search,
  Sun as L_Sun,
  Umbrella as L_Umbrella,
  Wallet as L_Wallet,
  X as L_X,
} from "lucide-react";
import type { ComponentType } from "react";

type P = { size?: 12 | 14 | 16 | 18 | 20 | 24; className?: string };

// Size 18 by default (16 in tables), stroke 1.75, currentColor.
const wrap = (I: ComponentType<LucideProps>) =>
  function Icon({ size = 18, className }: P) {
    return <I size={size} strokeWidth={1.75} color="currentColor" aria-hidden="true" className={className} />;
  };

export const AlertTriangle = wrap(L_AlertTriangle);
export const ArrowDownLeft = wrap(L_ArrowDownLeft);
export const ArrowLeft = wrap(L_ArrowLeft);
export const ArrowUpRight = wrap(L_ArrowUpRight);
/** Get test dollars */
export const BadgeDollarSign = wrap(L_BadgeDollarSign);
/** Market */
export const ChartCandlestick = wrap(L_ChartCandlestick);
/** Portfolio */
export const ChartPie = wrap(L_ChartPie);
export const Check = wrap(L_Check);
export const ChevronDown = wrap(L_ChevronDown);
export const ChevronLeft = wrap(L_ChevronLeft);
export const ChevronRight = wrap(L_ChevronRight);
export const Clock = wrap(L_Clock);
export const Copy = wrap(L_Copy);
export const ExternalLink = wrap(L_ExternalLink);
export const Filter = wrap(L_Filter);
/** Earn */
export const HandCoins = wrap(L_HandCoins);
/** Activity */
export const History = wrap(L_History);
export const Droplets = wrap(L_Droplets);
export const Info = wrap(L_Info);
export const Moon = wrap(L_Moon);
/** Rail toggle */
export const PanelLeftClose = wrap(L_PanelLeftClose);
export const PanelLeftOpen = wrap(L_PanelLeftOpen);
export const Plug = wrap(L_Plug);
export const Search = wrap(L_Search);
export const Sun = wrap(L_Sun);
/** Protect */
export const Umbrella = wrap(L_Umbrella);
export const Wallet = wrap(L_Wallet);
export const X = wrap(L_X);
