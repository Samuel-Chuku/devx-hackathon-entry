import { useState } from "react";

// Theme (components.md §17): first visit follows prefers-color-scheme, then the
// user's choice, kept in localStorage. Components never branch on it: they
// read tokens, and [data-theme="dark"] on <html> swaps them.

export type Theme = "light" | "dark";
const KEY = "sworn.theme";

function stored(): Theme | null {
  try {
    const v = localStorage.getItem(KEY);
    return v === "light" || v === "dark" ? v : null;
  } catch {
    return null;
  }
}

function initial(): Theme {
  return stored() ?? (window.matchMedia?.("(prefers-color-scheme: dark)").matches ? "dark" : "light");
}

function apply(t: Theme) {
  document.documentElement.dataset.theme = t;
}

/** Call once before the first render, so there is no flash of the wrong theme. */
export function initTheme() {
  apply(initial());
}

export function useTheme(): [Theme, (t: Theme) => void] {
  const [theme, setThemeState] = useState<Theme>(initial);
  const setTheme = (t: Theme) => {
    apply(t);
    setThemeState(t);
    try {
      localStorage.setItem(KEY, t);
    } catch {
      // private mode: the choice lasts for this visit only
    }
  };
  return [theme, setTheme];
}

// The rail's collapsed state, kept the same way (components.md §1).
const RAIL_KEY = "sworn.rail";

export function useRail(): [boolean, (collapsed: boolean) => void] {
  const [collapsed, setState] = useState<boolean>(() => {
    try {
      return localStorage.getItem(RAIL_KEY) === "collapsed";
    } catch {
      return false;
    }
  });
  const set = (c: boolean) => {
    setState(c);
    try {
      localStorage.setItem(RAIL_KEY, c ? "collapsed" : "expanded");
    } catch {
      // private mode: lasts for this visit
    }
  };
  return [collapsed, set];
}
