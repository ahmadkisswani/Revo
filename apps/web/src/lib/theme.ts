import { useLayoutEffect, useSyncExternalStore } from "react";
import { tokenValue } from "./tokens";

/**
 * Light or dark look (ADR 0072). Dark is Revo's own look and the default; "device" follows the
 * phone's setting. Only a screen preference, kept on this device like the language.
 * The colours themselves are in styles/tokens.css (:root and :root[data-theme="light"]).
 */
export type ThemeChoice = "dark" | "light" | "device";
export const THEMES: ThemeChoice[] = ["dark", "light", "device"];

const KEY = "revo.theme";
const LIGHT_QUERY = "(prefers-color-scheme: light)";
/** Pages outside the signed-in app: they stay dark (they sit on night photos). */
const OUTSIDE_APP = /^\/(sign-in|sign-up|forgot-password|verify-email)?\/?$/;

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
  // The browser's top bar matches the page: --paper, read from the tokens.
  const paper = tokenValue("--paper");
  if (paper) document.querySelector('meta[name="theme-color"]')?.setAttribute("content", paper);
}

/**
 * Called once in main.tsx before the first screen, so a light-theme user never sees a dark flash
 * while the session loads. Only app pages; the landing and sign-in pages stay dark.
 */
export function applyStartTheme(pathname: string) {
  if (OUTSIDE_APP.test(pathname)) return;
  applyTheme(resolveTheme(readTheme()));
}

/**
 * Screens outside the signed-in app (landing, sign-in, sign-up, the email code) are always dark,
 * also when someone signed out opens an app link and is sent to the landing page after
 * applyStartTheme already turned light on.
 */
export function useDarkOutsideApp(outside: boolean) {
  useLayoutEffect(() => {
    if (outside) applyTheme("dark");
  }, [outside]);
}

// Another open tab changed the choice: follow it.
if (typeof window !== "undefined") {
  window.addEventListener("storage", (event) => {
    if (event.key === KEY) listeners.forEach((listener) => listener());
  });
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
