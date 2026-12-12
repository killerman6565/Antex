// Makes the site installable and fast to open. It keeps the app's own files (the hashed JavaScript and CSS in /assets, which never change once published) so a phone on a poor
// signal opens the app straight away, and keeps the last home page so the app still opens with no signal (the data then shows the "did not load" notice).
// It never keeps anything from /api: data is always fetched fresh. A new publish gets new file names, so nothing stale is ever used.
const CACHE = "bma-shell-v1";
const SCOPE = self.registration.scope;

self.addEventListener("install", function () { self.skipWaiting(); });
self.addEventListener("activate", function (event) {
  event.waitUntil((async function () {
    for (const k of await caches.keys()) if (k !== CACHE) await caches.delete(k);
    await self.clients.claim();
  })());
});

self.addEventListener("fetch", function (event) {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.indexOf("/api/") === 0 || url.pathname === "/api") return;

  // The app's own files: cache first (their names change with every build).
  if (url.pathname.indexOf("/assets/") === 0) {
    event.respondWith(caches.open(CACHE).then(async function (cache) {
      const hit = await cache.match(req);
      if (hit) return hit;
      const res = await fetch(req);
      if (res.ok) cache.put(req, res.clone());
      return res;
    }));
    return;
  }

  // Opening a page: the network first (so a new publish is picked up), the last copy when there is no signal.
  if (req.mode === "navigate") {
    event.respondWith(fetch(req).then(function (res) {
      if (res.ok) { const copy = res.clone(); caches.open(CACHE).then(function (c) { c.put(SCOPE + "index.html", copy); }); }
      return res;
    }).catch(function () {
      return caches.match(SCOPE + "index.html").then(function (r) { return r || Response.error(); });
    }));
  }
});
