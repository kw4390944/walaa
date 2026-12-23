/* PWA & Web Push Service Worker */
// These cache names are shared with installed apps and the log-out button: keep them.
const CACHE_NAME = "walaa-shell-v2";
const PAGE_CACHE = "walaa-pages-v2";
const PRECACHE_URLS = [
  "/manifest.webmanifest",
  "/icons/tany-icon-192.png",
  "/icons/tany-icon-512.png",
  "/icons/tany-apple-touch-icon.png",
  "/icons/tany-badge-96.png",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(PRECACHE_URLS))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  const keep = [CACHE_NAME, PAGE_CACHE];
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((k) => k.startsWith("walaa-") && !keep.includes(k))
            .map((k) => caches.delete(k)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

/* Customer pages that should still open offline (the card renders from its saved copy). */
function isOfflinePage(url) {
  return url.pathname === "/" || url.pathname === "/cards" || url.pathname.startsWith("/card/") || url.pathname.startsWith("/join/");
}

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith("/api/")) return;

  // Build assets are content-hashed: cache-first is safe and makes reopening instant
  if (url.pathname.startsWith("/_next/static/") || url.pathname.startsWith("/icons/") || url.pathname === "/manifest.webmanifest") {
    event.respondWith(
      caches.match(req).then(
        (cached) =>
          cached ||
          fetch(req).then((res) => {
            if (res.ok) {
              const copy = res.clone();
              caches.open(CACHE_NAME).then((c) => c.put(req, copy));
            }
            return res;
          }),
      ),
    );
    return;
  }

  // Customer pages: network first (always fresh), fall back to the last copy when offline
  if (req.mode === "navigate" && isOfflinePage(url)) {
    const cacheKey = url.origin + url.pathname;
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res.ok) {
            const copy = res.clone();
            caches.open(PAGE_CACHE).then((c) => c.put(cacheKey, copy));
          }
          return res;
        })
        .catch(() =>
          caches
            .match(cacheKey)
            .then((cached) => cached || caches.match(url.origin + "/"))
            .then((cached) => cached || Response.error()),
        ),
    );
  }
});

/* Web push: stamp added, gift ready, inactivity reminders */
self.addEventListener("push", (event) => {
  if (!event.data) return;
  let payload = { title: "تاني — Tany", body: "", url: "/" };
  try {
    payload = { ...payload, ...event.data.json() };
  } catch {
    payload.body = event.data.text();
  }
  event.waitUntil(
    self.registration.showNotification(payload.title, {
      body: payload.body,
      icon: "/icons/tany-icon-192.png",
      badge: "/icons/tany-badge-96.png",
      tag: payload.tag || undefined,
      data: { url: payload.url || "/" },
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const targetUrl = event.notification.data?.url || "/";
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((wins) => {
      const existing = wins.find((w) => new URL(w.url).pathname === new URL(targetUrl, self.location.origin).pathname);
      return existing ? existing.focus() : self.clients.openWindow(targetUrl);
    }),
  );
});
