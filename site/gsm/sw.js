// @ts-nocheck: de types van een service worker (ServiceWorkerGlobalScope) zitten niet in de
// DOM-types van de app, en beide samen botsen. Het draait mee in check:phone (de gebouwde versie).
// Service worker van Onefold op je gsm. Bewaart de bestanden van de app zodat ze ook zonder
// internet opent. Vraagt nooit iets aan /api/ uit de cache: dat gaat altijd naar de server.
// Bij een nieuwe versie van de app: VERSION ophogen, dan ruimt hij de oude bestanden op.
const VERSION = "onefold-gsm-10";

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(VERSION).then((cache) => cache.addAll(["./", "manifest.webmanifest", "icon-256.png"])));
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((names) => Promise.all(names.filter((name) => name !== VERSION).map((name) => caches.delete(name))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== "GET" || url.origin !== location.origin || url.pathname.startsWith("/api/")) return;
  // De pagina zelf: eerst het net (een nieuwe versie), anders de bewaarde.
  if (event.request.mode === "navigate") {
    event.respondWith(
      fetch(event.request)
        .then((response) => {
          const copy = response.clone();
          caches.open(VERSION).then((cache) => cache.put("./", copy));
          return response;
        })
        .catch(() => caches.match("./")),
    );
    return;
  }
  // De rest heeft een naam met een hash (Vite): wat bewaard is, blijft goed.
  event.respondWith(
    caches.match(event.request).then(
      (hit) =>
        hit ??
        fetch(event.request).then((response) => {
          if (response.ok) {
            const copy = response.clone();
            caches.open(VERSION).then((cache) => cache.put(event.request, copy));
          }
          return response;
        }),
    ),
  );
});
