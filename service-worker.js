
const SHELL_CACHE = "gf-offline-shell-v5";
const FIREBASE_CACHE = "gf-firebase-modules-v1";

const BASE_URL = new URL("./", self.location.href);

const CORE_ASSETS = [
  "index.html",
  "cassa.html",
  "manifest.webmanifest",
  "icons/icon.svg",
  "css/style.css",
  "css/home.css",
  "css/cassa.css",
  "js/theme.js",
  "js/app.js",
  "js/cassa-entry.js",
  "js/cassa.js",
  "js/firebase.js",
  "js/offline-store.js",
  "js/order-manager.js",
  "js/order-sync.js"
].map(path => new URL(path, BASE_URL).href);

// =====================================
// INSTALLAZIONE E PRECACHE
// =====================================

self.addEventListener("install", event => {
  event.waitUntil((async () => {
    const cache = await caches.open(SHELL_CACHE);

    await Promise.all(CORE_ASSETS.map(async url => {
      try {
        const response = await fetch(url, {
          cache: "reload"
        });

        if (!response.ok) {
          throw new Error(`HTTP ${response.status}`);
        }

        await cache.put(url, response.clone());

        console.log("Risorsa precaricata:", url);
      } catch (error) {
        console.warn(
          "Risorsa non precaricata:",
          url,
          error
        );
      }
    }));

    await self.skipWaiting();
  })());
});

// =====================================
// ATTIVAZIONE E PULIZIA CACHE VECCHIE
// =====================================

self.addEventListener("activate", event => {
  event.waitUntil((async () => {
    const keep = new Set([
      SHELL_CACHE,
      FIREBASE_CACHE
    ]);

    const keys = await caches.keys();

    await Promise.all(keys.map(key => {
      if (
        (key.startsWith("gf-offline-shell-") ||
         key.startsWith("gf-firebase-modules-")) &&
        !keep.has(key)
      ) {
        return caches.delete(key);
      }
    }));

    await self.clients.claim();
  })());
});

// =====================================
// CACHE FIRST
// =====================================

async function cacheFirst(request, cacheName) {
  const cache = await caches.open(cacheName);
  const cached = await cache.match(request);

  if (cached) return cached;

  const response = await fetch(request);

  if (response && response.ok) {
    await cache.put(request, response.clone());
  }

  return response;
}

// =====================================
// GESTIONE RICHIESTE
// =====================================

self.addEventListener("fetch", event => {
  const request = event.request;

  if (request.method !== "GET") return;

  const requestUrl = new URL(request.url);
  const ownOrigin =
    requestUrl.origin === self.location.origin;

  // MODULI FIREBASE ESTERNI
  if (!ownOrigin) {
    if (
      requestUrl.origin === "https://www.gstatic.com" &&
      requestUrl.pathname.startsWith("/firebasejs/11.10.0/")
    ) {
      event.respondWith(
        cacheFirst(request, FIREBASE_CACHE)
          .catch(() => caches.match(request))
      );
    }

    return;
  }

  // NAVIGAZIONE PAGINE
  if (request.mode === "navigate") {
    event.respondWith((async () => {
      try {
        const response = await fetch(request);

        if (response && response.ok) {
          const cache = await caches.open(SHELL_CACHE);
          const cleanUrl = new URL(request.url);

          cleanUrl.search = "";
          cleanUrl.hash = "";

          await cache.put(
            cleanUrl.href,
            response.clone()
          );
        }

        return response;
      } catch (error) {
        const cached = await caches.match(
          request,
          { ignoreSearch: true }
        );

        if (cached) return cached;

        const home = await caches.match(
          new URL("index.html", BASE_URL).href
        );

        if (home) return home;

        return new Response(
          "Applicazione non ancora disponibile offline. Aprila almeno una volta con Internet attivo.",
          {
            status: 503,
            headers: {
              "Content-Type": "text/plain; charset=utf-8"
            }
          }
        );
      }
    })());

    return;
  }

  // RISORSE LOCALI
  event.respondWith(
    cacheFirst(request, SHELL_CACHE).catch(async () => {
      const cached = await caches.match(request);

      return cached || Response.error();
    })
  );
});
