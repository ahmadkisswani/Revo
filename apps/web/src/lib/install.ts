/**
 * "Install Revo as an app" on phones. Chrome and Edge on Android offer a real install button
 * (`beforeinstallprompt`); iPhone Safari has none, so people are shown where Share → Add to Home
 * Screen is. The browser event can fire before React starts, so it is caught here at load.
 */
interface InstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

let deferred: InstallPromptEvent | null = null;
const listeners = new Set<() => void>();

if (typeof window !== "undefined") {
  window.addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault();
    deferred = event as InstallPromptEvent;
    listeners.forEach((listener) => listener());
  });
  window.addEventListener("appinstalled", () => {
    deferred = null;
    remember("installed");
    listeners.forEach((listener) => listener());
  });
}

export function onInstallChange(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export const canPromptInstall = () => deferred !== null;

/** Opens the browser's own install dialog. True if the person installed. */
export async function promptInstall(): Promise<boolean> {
  if (!deferred) return false;
  const event = deferred;
  deferred = null;
  await event.prompt();
  return (await event.userChoice).outcome === "accepted";
}

/** Already running as an installed app. */
export const isInstalled = () =>
  window.matchMedia("(display-mode: standalone)").matches ||
  (navigator as Navigator & { standalone?: boolean }).standalone === true;

/** A phone or small tablet with a touch screen; computers never see the hint. */
export const isPhone = () =>
  window.matchMedia("(pointer: coarse)").matches &&
  /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent);

/** iPhone and iPad Safari (other iPhone browsers use the same engine and the same Share menu). */
export const isApple = () => /iPhone|iPad|iPod/i.test(navigator.userAgent);

const KEY = "revo.installHint";
function remember(value: string) {
  try {
    localStorage.setItem(KEY, value);
  } catch {
    // private mode: the hint may show again next visit, which is fine
  }
}
export const dismissInstallHint = () => remember("dismissed");
export function installHintSeen(): boolean {
  try {
    return localStorage.getItem(KEY) !== null;
  } catch {
    return false;
  }
}
