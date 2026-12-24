import type { SyntheticEvent } from "react";
import { isSlowNetwork } from "./network";

/** The widths the server makes smaller copies at (must match PHOTO_WIDTHS in the API). */
const WIDTHS = [320, 640, 960, 1600] as const;

const PREFIX = "/api/v1/photos/";

/** Only Revo's own photo URLs have smaller copies; previews of picked files (blob:) do not. */
const resizable = (url: string) => url.startsWith(PREFIX);

/**
 * The photo domain from the server's config, or null. Set once at start-up (see main.tsx).
 * With it, resized copies load straight from the photo bucket and the Worker doesn't run.
 */
let photoCdn: string | null = null;

export function setPhotoCdn(url: string | null) {
  photoCdn = url;
}

const workerSources = (url: string) => ({
  src: `${url}?w=640`,
  srcSet: WIDTHS.map((width) => `${url}?w=${width} ${width}w`).join(", "),
});

/**
 * A copy may not be on the photo domain yet (it is made the first time the Worker serves that
 * size, and old photos may have no copies). Then load through the Worker once, which makes it.
 */
function fallBackToWorker(url: string) {
  return (event: SyntheticEvent<HTMLImageElement>) => {
    const img = event.currentTarget;
    if (img.dataset.fallback) return;
    img.dataset.fallback = "1";
    const worker = workerSources(url);
    img.srcset = worker.srcSet;
    img.src = worker.src;
  };
}

/**
 * `srcSet` and `sizes` for a Revo photo, so a phone downloads a 320–640 px copy instead of the
 * full photo. `sizes` says how wide the photo is shown, so the browser can pick.
 */
export function photoSources(url: string, sizes: string) {
  if (!resizable(url)) return { src: url };
  // Weak network or Data Saver: only the small copies, so photos arrive quickly.
  if (isSlowNetwork()) {
    const small = photoCdn ? `${photoCdn}/variants/${url.slice(PREFIX.length)}/320.webp` : `${url}?w=320`;
    return { src: small, ...(photoCdn ? { onError: fallBackToWorker(url) } : {}) };
  }
  if (!photoCdn) return { ...workerSources(url), sizes };
  const id = url.slice(PREFIX.length);
  const at = (width: number) => `${photoCdn}/variants/${id}/${width}.webp`;
  return {
    src: at(640),
    srcSet: WIDTHS.map((width) => `${at(width)} ${width}w`).join(", "),
    sizes,
    onError: fallBackToWorker(url),
  };
}

/** The 320 px copy of a Revo photo (profile pictures): from the photo domain when there is one. */
export function smallPhoto(url: string): string {
  if (!resizable(url)) return url;
  return photoCdn ? `${photoCdn}/variants/${url.slice(PREFIX.length)}/320.webp` : `${url}?w=320`;
}

/** How wide photos are shown, per layout (see the CSS breakpoints). */
export const SIZES = {
  /** Full-width gallery: the screen on phones, the content column on computers. */
  gallery: "(min-width: 840px) 640px, 100vw",
  /** Cards in a grid: 2 columns on phones, 3 then 4 on wider screens. */
  card: "(min-width: 1180px) 260px, (min-width: 720px) 33vw, 50vw",
  /** Explore's square grid: 3 columns on phones, 4 in the wider column. */
  explore: "(min-width: 840px) 200px, (min-width: 720px) 25vw, 34vw",
  /** Small squares (photo picker, owner's thumbnails). */
  thumb: "96px",
} as const;
