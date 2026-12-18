import { useState, useSyncExternalStore } from "react";

/**
 * After someone changes their own picture, their avatar links get a new version number, so the
 * new face shows at once instead of after the 5-minute cache. Others see it within 5 minutes.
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

/** A person's profile picture, or the first letter of their name when they have none. */
export function Avatar({
  id,
  name,
  size = "medium",
}: {
  id: string | undefined;
  name: string | undefined;
  size?: "small" | "medium" | "large";
}) {
  const version = useSyncExternalStore(subscribe, () => (id ? versions.get(id) : undefined));
  const [failed, setFailed] = useState<string | null>(null);
  const src = id ? `/api/v1/avatars/${id}${version ? `?v=${version}` : ""}` : null;
  const className = `avatar${size === "medium" ? "" : ` avatar--${size}`}`;
  return (
    <span className={className} aria-hidden="true">
      {name?.slice(0, 1).toUpperCase()}
      {src && failed !== src && (
        <img src={src} alt="" loading="lazy" decoding="async" onError={() => setFailed(src)} />
      )}
    </span>
  );
}
