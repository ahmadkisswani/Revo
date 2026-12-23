import { useSyncExternalStore } from "react";

/**
 * Whether Revo can reach its server. The browser's own online/offline signal, plus our own
 * requests: two network failures in a row mean "offline" even when the phone says it has Wi-Fi
 * (a dead connection), and any answer means "online" again.
 */
let online = typeof navigator === "undefined" ? true : navigator.onLine;
let failures = 0;
const listeners = new Set<() => void>();

function set(next: boolean) {
  if (next === online) return;
  online = next;
  for (const listener of listeners) listener();
}

if (typeof window !== "undefined") {
  window.addEventListener("online", () => set(true));
  window.addEventListener("offline", () => set(false));
}

export function reportNetworkFailure() {
  failures += 1;
  if (failures >= 2) set(false);
}

export function reportNetworkOk() {
  failures = 0;
  set(true);
}

export function useOnline(): boolean {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => online,
    () => true,
  );
}

/** Asks the server if it can be reached, giving up after 5 seconds. */
export async function checkConnection(): Promise<boolean> {
  try {
    const response = await fetch("/api/v1/health", { cache: "no-store", signal: AbortSignal.timeout(5000) });
    if (response.ok) reportNetworkOk();
    return response.ok;
  } catch {
    return false;
  }
}

/** A slow or data-saving connection (2G/3G or "Data Saver"): load smaller photos. */
export function isSlowNetwork(): boolean {
  const connection = (
    navigator as Navigator & { connection?: { effectiveType?: string; saveData?: boolean } }
  ).connection;
  return !!connection && (connection.saveData === true || /(^|-)2g|3g/.test(connection.effectiveType ?? ""));
}
