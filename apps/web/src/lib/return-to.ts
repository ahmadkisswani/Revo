/**
 * Back to the shared page after signing in or up (ADR 0073). Only Revo's own shared-page
 * addresses are ever accepted (PUBLIC_PATH), so a "next" link can't send anyone to another site.
 * Kept in this tab only (sessionStorage) and used once.
 */
import { PUBLIC_PATH } from "@revo/contracts";

const KEY = "revo.returnTo";

export function safeReturnPath(value: unknown): string | null {
  return typeof value === "string" && PUBLIC_PATH.test(value) ? value : null;
}

export function rememberReturn(value: unknown): void {
  const path = safeReturnPath(value);
  if (!path) return;
  try {
    sessionStorage.setItem(KEY, path);
  } catch {
    // private mode: the person lands on Home instead
  }
}

/** The page waiting, without using it up (safe to call while rendering). */
export function peekReturn(): string | null {
  try {
    return safeReturnPath(sessionStorage.getItem(KEY));
  } catch {
    return null;
  }
}

/** Done: the person is back on the page. */
export function clearReturn(): void {
  try {
    sessionStorage.removeItem(KEY);
  } catch {
    // nothing kept
  }
}

export function takeReturn(): string | null {
  try {
    const path = safeReturnPath(sessionStorage.getItem(KEY));
    sessionStorage.removeItem(KEY);
    return path;
  } catch {
    return null;
  }
}
