/* global self, caches, fetch, setTimeout, Response, URL */
/*
 * Revo's service worker (ADR 0027): opens the app and shows photos on a weak network.
 * - Pages: from the network, or after 4 seconds (or offline) the saved app, which then shows
 *   "No internet connection" by itself.
 * - App files (/assets/*, named by content): saved once, then from the phone.
 * - Photos (/api/v1/photos/*, never change): from the phone first, the newest 300 kept.
 * - Everything else (the API): always the network, never saved, so private data isn't kept.
 */
const VERSION = "revo-v1";
const SHELL = `${VERSION}-shell`;
const ASSETS = `${VERSION}-assets`;
const PHOTOS = `${VERSION}-photos`;
const MAX_PHOTOS = 300;

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(SHELL)
      .then((cache) => cache.add("/"))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((key) => !key.startsWith(VERSION)).map((key) => caches.delete(key))),
      )
      .then(() => self.clients.claim()),
  );
});

const timeout = (ms) => new Promise((_, reject) => setTimeout(() => reject(new Error("slow")), ms));

async function page(request) {
  const cache = await caches.open(SHELL);
  try {
    const response = await Promise.race([fetch(request), timeout(4000)]);
    if (response.ok) void cache.put("/", response.clone());
    return response;
  } catch {
    return (await cache.match("/")) ?? Response.error();
  }
}

async function cacheFirst(request, name, limit) {
  const cache = await caches.open(name);
  const saved = await cache.match(request);
  if (saved) return saved;
  const response = await fetch(request);
  if (response.ok && response.type === "basic") {
    await cache.put(request, response.clone());
    if (limit) {
      const keys = await cache.keys();
      await Promise.all(keys.slice(0, Math.max(0, keys.length - limit)).map((key) => cache.delete(key)));
    }
  }
  return response;
}

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (request.mode === "navigate") return event.respondWith(page(request));
  if (url.pathname.startsWith("/assets/")) return event.respondWith(cacheFirst(request, ASSETS));
  if (url.pathname.startsWith("/api/v1/photos/"))
    return event.respondWith(cacheFirst(request, PHOTOS, MAX_PHOTOS));
});
