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
  const [failed, setFailed] = useState<{ src: string; tries: number } | null>(null);
  const src = id ? `/api/v1/avatars/${id}?v=${version ?? ""}` : null;
  const tries = failed?.src === src ? failed.tries : 0;
  // First try may go to the photo domain. If that fails, ask the server for the picture
  // directly; if that fails too, show the first letter of the name.
  const shown = src && tries === 1 ? `${src}&direct=1` : src;
  const className = `avatar${size === "medium" ? "" : ` avatar--${size}`}`;
  return (
    <span className={className} aria-hidden="true">
      {name?.slice(0, 1).toUpperCase()}
      {src && shown && tries < 2 && (
        <img
          key={shown}
          src={shown}
          alt=""
          loading="lazy"
          decoding="async"
          onError={() => setFailed({ src, tries: tries + 1 })}
        />
      )}
    </span>
  );
}
