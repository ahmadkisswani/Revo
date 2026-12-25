/**
 * Tells the service worker (public/sw.js) to drop saved photos (ADR 0069): the photos of a post
 * that was deleted or of someone who was blocked, or all of them when the person signs out.
 * Without a service worker (development, old browsers) there is nothing to drop.
 */
function tell(message: { type: "forget-photos"; urls: string[] } | { type: "forget-all-photos" }) {
  try {
    navigator.serviceWorker?.controller?.postMessage(message);
  } catch {
    // no service worker
  }
}

/** Only Revo's own photo addresses are saved by the service worker. */
const own = (url: string | null | undefined): url is string => !!url && url.startsWith("/api/v1/photos/");

export function forgetPhotos(urls: (string | null | undefined)[]) {
  const list = [...new Set(urls.filter(own))];
  if (list.length) tell({ type: "forget-photos", urls: list });
}

export function forgetAllPhotos() {
  tell({ type: "forget-all-photos" });
}
