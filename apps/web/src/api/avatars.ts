import { useSyncExternalStore } from "react";

/**
 * A version per person for their avatar link (GET /api/v1/avatars/:id?v=). It changes when that
 * person's picture changes: your own change, your change on another device (a live "sync"
 * signal), or someone you blocked. The new link skips every cached copy, so the new face (or the
 * first letter) shows everywhere at once (ADR 0069).
 */
const versions = new Map<string, number>();
const listeners = new Set<() => void>();

export function bumpAvatar(accountId: string) {
  versions.set(accountId, Date.now());
  listeners.forEach((listener) => listener());
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

export function useAvatarVersion(accountId: string | undefined): number | undefined {
  return useSyncExternalStore(subscribe, () => (accountId ? versions.get(accountId) : undefined));
}
