// The only icons Sworn may use (sworn-ui Law 6). Import icons from here, never
// from lucide-react directly, so the allowlist is enforced in one place.
import type { LucideProps } from "lucide-react";
import {
  AlertTriangle as L_AlertTriangle,
  ArrowDownLeft as L_ArrowDownLeft,
  ArrowLeft as L_ArrowLeft,
  ArrowUpRight as L_ArrowUpRight,
  Briefcase as L_Briefcase,
  Check as L_Check,
  ChevronDown as L_ChevronDown,
  ChevronRight as L_ChevronRight,
  Clock as L_Clock,
  Copy as L_Copy,
  Droplets as L_Droplets,
  ExternalLink as L_ExternalLink,
  Filter as L_Filter,
  Info as L_Info,
  LayoutGrid as L_LayoutGrid,
  Moon as L_Moon,
  Search as L_Search,
  ShieldCheck as L_ShieldCheck,
  Sun as L_Sun,
  TrendingUp as L_TrendingUp,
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
export const Briefcase = wrap(L_Briefcase);
export const Check = wrap(L_Check);
export const ChevronDown = wrap(L_ChevronDown);
export const ChevronRight = wrap(L_ChevronRight);
export const Clock = wrap(L_Clock);
export const Copy = wrap(L_Copy);
export const Droplets = wrap(L_Droplets);
export const ExternalLink = wrap(L_ExternalLink);
export const Filter = wrap(L_Filter);
export const Info = wrap(L_Info);
export const LayoutGrid = wrap(L_LayoutGrid);
export const Moon = wrap(L_Moon);
export const Search = wrap(L_Search);
export const ShieldCheck = wrap(L_ShieldCheck);
export const Sun = wrap(L_Sun);
export const TrendingUp = wrap(L_TrendingUp);
export const Wallet = wrap(L_Wallet);
export const X = wrap(L_X);
