const CACHE_PREFIX = "emorva-offline-";
const CACHE_NAME = CACHE_PREFIX + "v2";
// Pages serves a directory index at its canonical trailing-slash URL.
const OFFLINE_PATH = "/app-offline/";

self.addEventListener("install", event => {
  event.waitUntil((async () => {
    const response = await fetch(OFFLINE_PATH, {
      cache: "no-store",
      credentials: "omit",
      redirect: "error",
    });
    if (!response.ok || !response.headers.get("content-type")?.includes("text/html")) {
      throw new Error("Offline page unavailable");
    }
    const cache = await caches.open(CACHE_NAME);
    await cache.put(OFFLINE_PATH, response);
  })());
});

self.addEventListener("activate", event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(key => key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME).map(key => caches.delete(key)));
    await self.clients.claim();
  })());
});

self.addEventListener("fetch", event => {
  const request = event.request;
  if (request.mode !== "navigate" || request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  // Only neutral entry shells get an offline page. APIs, sign-in, recovery,
  // founder, private assets and non-navigation requests are always untouched.
  if (url.pathname !== "/" && url.pathname !== "/app" && url.pathname !== "/app/") return;
  event.respondWith((async () => {
    try {
      return await fetch(request);
    } catch {
      const cache = await caches.open(CACHE_NAME);
      return (await cache.match(OFFLINE_PATH)) || Response.error();
    }
  })());
});
