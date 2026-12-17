/* Walaa PWA & Web Push Service Worker */
const CACHE_NAME = "walaa-shell-v1";
const PRECACHE_URLS = [
  "/manifest.webmanifest",
  "/icons/walaa-icon-192.png",
  "/icons/walaa-icon-512.png",
  "/icons/apple-touch-icon.png",
  "/icons/walaa-logo-light.png",
  "/icons/walaa-logo-dark.png",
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
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys.filter((k) => k.startsWith("walaa-shell-") && k !== CACHE_NAME).map((k) => caches.delete(k)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (!url.pathname.startsWith("/icons/") && url.pathname !== "/manifest.webmanifest") return;

  event.respondWith(
    caches.match(req).then((cached) => cached || fetch(req)),
  );
});

/* Ready for Milestone 4 Web Push notifications (Reward Unlocked & Inactivity Reminders) */
self.addEventListener("push", (event) => {
  if (!event.data) return;
  let payload = { title: "ولاء — Walaa", body: "", url: "/dashboard" };
  try {
    payload = { ...payload, ...event.data.json() };
  } catch {
    payload.body = event.data.text();
  }
  event.waitUntil(
    self.registration.showNotification(payload.title, {
      body: payload.body,
      icon: "/icons/walaa-icon-192.png",
      badge: "/icons/walaa-icon-192.png",
      data: { url: payload.url || "/dashboard" },
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const targetUrl = event.notification.data?.url || "/dashboard";
  event.waitUntil(self.clients.openWindow(targetUrl));
});
