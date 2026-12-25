import { useLayoutEffect, useSyncExternalStore } from "react";

/**
 * Light or dark look (ADR 0072). Dark is Revo's own look and the default; "device" follows the
 * phone's setting. Only a screen preference, kept on this device like the language.
 * The colours themselves are in styles/tokens.css (:root and :root[data-theme="light"]).
 */
export type ThemeChoice = "dark" | "light" | "device";
export const THEMES: ThemeChoice[] = ["dark", "light", "device"];

const KEY = "revo.theme";
const LIGHT_QUERY = "(prefers-color-scheme: light)";
// The browser's top bar matches the page: --paper in each theme.
const BAR_COLOUR = { dark: "#0e0f11", light: "#f2f0ec" } as const;

const listeners = new Set<() => void>();

export function readTheme(): ThemeChoice {
  try {
    const saved = localStorage.getItem(KEY);
    return THEMES.includes(saved as ThemeChoice) ? (saved as ThemeChoice) : "dark";
  } catch {
    return "dark";
  }
}

export function saveTheme(choice: ThemeChoice) {
  try {
    localStorage.setItem(KEY, choice);
  } catch {
    // Private mode: the choice lasts until the page closes.
  }
  listeners.forEach((listener) => listener());
}

export function resolveTheme(choice: ThemeChoice): "dark" | "light" {
  if (choice !== "device") return choice;
  return window.matchMedia?.(LIGHT_QUERY).matches ? "light" : "dark";
}

export function applyTheme(theme: "dark" | "light") {
  const root = document.documentElement;
  if (theme === "light") root.dataset.theme = "light";
  else delete root.dataset.theme;
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", BAR_COLOUR[theme]);
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** The saved choice, and a setter that saves it. */
export function useThemeChoice(): [ThemeChoice, (choice: ThemeChoice) => void] {
  const choice = useSyncExternalStore(subscribe, readTheme, () => "dark" as const);
  return [choice, saveTheme];
}

/**
 * Puts the chosen look on the page while the signed-in app is open. The landing and sign-in
 * pages stay dark (they sit on night photos), so leaving the app puts dark back.
 */
export function useAppliedTheme() {
  const [choice] = useThemeChoice();
  useLayoutEffect(() => {
    applyTheme(resolveTheme(choice));
    if (choice !== "device" || !window.matchMedia) return () => applyTheme("dark");
    const media = window.matchMedia(LIGHT_QUERY);
    const follow = () => applyTheme(resolveTheme("device"));
    media.addEventListener?.("change", follow);
    return () => {
      media.removeEventListener?.("change", follow);
      applyTheme("dark");
    };
  }, [choice]);
}
