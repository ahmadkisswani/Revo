import { useState, useSyncExternalStore } from "react";
import { smallPhoto } from "../lib/photos";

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
  url,
}: {
  id: string | undefined;
  name: string | undefined;
  size?: "small" | "medium" | "large";
  /**
   * The picture's address when the server sent it with the post or comment: then no extra
   * request is needed, and null means "no picture" (just the letter). Leave it out elsewhere.
   */
  url?: string | null;
}) {
  const version = useSyncExternalStore(subscribe, () => (id ? versions.get(id) : undefined));
  const [failed, setFailed] = useState<{ src: string; tries: number } | null>(null);
  // Your own new picture (version set) always comes from the lookup, so it shows at once.
  const known = url !== undefined && !version;
  const src = known ? url : id ? `/api/v1/avatars/${id}?v=${version ?? ""}` : null;
  const tries = failed?.src === src ? failed.tries : 0;
  // First try may go to the photo domain. If that fails, ask the server for the picture
  // directly; if that fails too, show the first letter of the name.
  const shown = !src
    ? null
    : known
      ? tries === 0
        ? smallPhoto(src)
        : `${src}?w=320`
      : tries === 1
        ? `${src}&direct=1`
        : src;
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
