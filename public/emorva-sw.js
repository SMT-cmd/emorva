const CACHE_PREFIX = "emorva-offline-";
const CACHE_NAME = CACHE_PREFIX + "v3";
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
    await self.skipWaiting();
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

self.addEventListener("push",event=>{
 event.waitUntil(self.registration.showNotification("Emorva",{
  body:"You have an update. Open Emorva to view it.",
  tag:"emorva-requests",icon:"/assets/emorva-mark.png"
 }));
});
self.addEventListener("notificationclick",event=>{
 event.notification.close();
 const url=new URL("/app?view=requests",self.location.origin).href;
 event.waitUntil((async()=>{
  const pages=await self.clients.matchAll({type:"window"});
  const page=pages.find(p=>p.url===url);
  if(page){await page.focus();page.postMessage({type:"refresh-requests"});return;}
  await self.clients.openWindow(url);
 })());
});
