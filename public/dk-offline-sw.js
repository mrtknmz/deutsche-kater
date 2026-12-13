/* Only the public offline shell and immutable application assets are automatic
   cache entries. Private lesson/audio downloads are selected by their owner. */
const shell = "dk-r19-offline-shell-p25";
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", event => event.waitUntil(self.clients.claim()));
self.addEventListener("fetch", event => {
  const req = event.request, url = new URL(req.url);
  if (req.method !== "GET" || url.origin !== self.location.origin) return;
  if (url.pathname.startsWith("/_next/static/")) {
    event.respondWith((async () => {
      const cache = await caches.open(shell), saved = await cache.match(req);
      if (saved) return saved;
      const response = await fetch(req);
      if (response.ok) await cache.put(req,response.clone());
      return response;
    })());
  } else if (req.mode === "navigate" && (url.pathname === "/offline" || /^\/learn\/R19-T-\d{3}$/.test(url.pathname))) {
    event.respondWith((async () => {
      try { return await fetch(req); } catch {
        if (url.pathname !== "/offline") return Response.redirect(new URL("/offline?topic=" + url.pathname.split("/").pop(),url.origin),302);
        const saved = await (await caches.open(shell)).match(new URL("/offline",url.origin).href);
        return saved || new Response("Çevrimdışı ders kaydı bulunamadı.",{status:503,headers:{"content-type":"text/plain; charset=utf-8"}});
      }
    })());
  }
});
