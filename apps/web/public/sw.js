/* global self, caches, fetch, setTimeout, Response, URL, navigator */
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

/*
 * Phone notifications (ADR 0032). A push carries nothing: the phone asks Revo what happened
 * and shows that, so no names or text pass through Apple's or Google's push servers.
 */
const PREFS = `${VERSION}-prefs`;
const WORDS = {
  en: {
    like: "{a} liked your post",
    comment: "{a} commented on your post",
    reply: "{a} replied to you",
    mention: "{a} mentioned you",
    follow: "{a} started following you",
    message: "New message from {a}",
    request: "{a} wants to send you a message",
    group_invite: "{a} invited you to {x}",
    group_request: "{a} asked to join {x}",
    appeal_accepted: "Your suspension was lifted",
    appeal_rejected: "Your review was answered",
    best_answer: "{a} chose your answer as the best",
    admin: "You're now an admin on Revo",
    moderation: "Revo took action on something you posted. Tap to see why.",
    other: "Something new on Revo",
  },
  ar: {
    like: "أعجب {a} بمنشورك",
    comment: "علّق {a} على منشورك",
    reply: "ردّ عليك {a}",
    mention: "ذكرك {a}",
    follow: "بدأ {a} بمتابعتك",
    message: "رسالة جديدة من {a}",
    request: "يريد {a} مراسلتك",
    group_invite: "دعاك {a} إلى {x}",
    group_request: "طلب {a} الانضمام إلى {x}",
    appeal_accepted: "رُفع الإيقاف عن حسابك",
    appeal_rejected: "تم الرد على طلب المراجعة",
    best_answer: "اختار {a} إجابتك كأفضل إجابة",
    admin: "أصبحت مشرفًا في Revo",
    moderation: "اتخذ Revo إجراءً بخصوص شيء نشرته. اضغط لترى السبب.",
    other: "شيء جديد على Revo",
  },
};

async function language() {
  try {
    const saved = await (await caches.open(PREFS)).match("/__lang");
    if (saved) return (await saved.text()) === "ar" ? "ar" : "en";
  } catch {
    // no saved choice
  }
  return (navigator.language || "").toLowerCase().startsWith("ar") ? "ar" : "en";
}

async function latest() {
  try {
    const res = await fetch("/api/v1/push/latest", { credentials: "same-origin", cache: "no-store" });
    return res.ok ? (await res.json()).latest : null;
  } catch {
    return null;
  }
}

self.addEventListener("push", (event) => {
  event.waitUntil(
    (async () => {
      const [n, lang] = await Promise.all([latest(), language()]);
      const words = WORDS[lang];
      const key = n ? (n.kind === "appeal" ? `appeal_${n.extra}` : n.kind) : "other";
      const text = (words[key] || words.other)
        .replace("{a}", (n && n.actor) || "Revo")
        .replace("{x}", (n && n.extra) || "");
      // Always show one (phones require it); a new one of the same kind replaces the old.
      await self.registration.showNotification("Revo", {
        body: text,
        icon: "/icon-192.png",
        badge: "/icon-192.png",
        tag: n ? n.kind : "revo",
        renotify: true,
        lang,
        dir: lang === "ar" ? "rtl" : "ltr",
        data: { url: (n && n.url) || "/alerts" },
      });
    })(),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = new URL(event.notification.data?.url || "/alerts", self.location.origin);
  // Only our own pages.
  if (url.origin !== self.location.origin) return;
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      const open = windows.find((w) => new URL(w.url).origin === url.origin);
      if (open) {
        await open.focus();
        await open.navigate(url.href).catch(() => undefined);
      } else {
        await self.clients.openWindow(url.href);
      }
    })(),
  );
});
