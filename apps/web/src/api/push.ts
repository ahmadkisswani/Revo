import type { PushPrefs } from "@revo/contracts";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "./client";

/** Phone notifications (ADR 0032). */
export type PushState = "unsupported" | "install-first" | "blocked" | "off" | "on";

const isIos = () =>
  /iPad|iPhone|iPod/.test(navigator.userAgent) ||
  (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
const isInstalled = () =>
  window.matchMedia("(display-mode: standalone)").matches ||
  (navigator as { standalone?: boolean }).standalone === true;

async function registration() {
  return navigator.serviceWorker.ready;
}

export async function pushState(): Promise<PushState> {
  if (!("serviceWorker" in navigator)) return "unsupported";
  // On iPhone, web push only works once Revo is on the Home Screen.
  if (!("PushManager" in window)) return isIos() && !isInstalled() ? "install-first" : "unsupported";
  if (Notification.permission === "denied") return "blocked";
  const sub = await (await registration()).pushManager.getSubscription();
  return sub ? "on" : "off";
}

function keyBytes(key: string): Uint8Array<ArrayBuffer> {
  const s = atob(key.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((key.length + 3) % 4));
  const out = new Uint8Array(new ArrayBuffer(s.length));
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

export function usePushState() {
  return useQuery({ queryKey: ["push", "state"], queryFn: pushState, staleTime: Infinity });
}

export function useTurnPush() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (on: boolean) => {
      const reg = await registration();
      if (!on) {
        const sub = await reg.pushManager.getSubscription();
        if (sub) {
          await api<void>("DELETE", "/push/subscriptions", { endpoint: sub.endpoint }).catch(() => undefined);
          await sub.unsubscribe();
        }
        return;
      }
      const { key } = await api<{ key: string | null }>("GET", "/push/key");
      if (!key) throw new Error("push.notReady");
      if ((await Notification.requestPermission()) !== "granted") throw new Error("push.denied");
      const sub =
        (await reg.pushManager.getSubscription()) ??
        (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(key) }));
      await api<void>("POST", "/push/subscriptions", { endpoint: sub.endpoint });
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: ["push", "state"] }),
  });
}

export function usePushPrefs() {
  return useQuery({ queryKey: ["push", "prefs"], queryFn: () => api<PushPrefs>("GET", "/push/settings") });
}

export function useSavePushPrefs() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (prefs: PushPrefs) => api<PushPrefs>("PUT", "/push/settings", prefs),
    onSuccess: (prefs) => queryClient.setQueryData(["push", "prefs"], prefs),
  });
}
