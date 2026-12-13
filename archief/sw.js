/* Service worker voor Knipselmap (scope /mijn-bots/archief/).
   Netwerk eerst, zodat een nieuwe versie meteen binnenkomt. Offline de eigen cache.
   Een koppel-link zit in het fragment (#/koppel?...). Dat fragment gaat niet mee
   in het netwerkverzoek en wordt hier nooit als cache-sleutel bewaard. */
const VERSION = "v17";
const SHELL_CACHE = "knipselmap-shell-" + VERSION;
const SHELL = [
  "./", "index.html", "style.css", "logic.js", "config.js", "app.js", "manifest.webmanifest",
  "icons/apple-touch-icon.png", "icons/icon-192.png", "icons/icon-512.png", "icons/favicon-32.png"
];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(SHELL_CACHE).then((c) => c.addAll(SHELL.map((u) => new Request(u, { cache: "reload" })))).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k.startsWith("knipselmap-shell-") && k !== SHELL_CACHE).map((k) => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  const scopePath = new URL(self.registration.scope).pathname;
  if (!url.pathname.startsWith(scopePath)) return;
  if (url.pathname.endsWith("/sw.js")) return;

  if (req.mode === "navigate") {
    e.respondWith(
      fetch(req, { cache: "no-store" })
        .then((res) => { if (res.ok) { const c = res.clone(); caches.open(SHELL_CACHE).then((x) => x.put("index.html", c)); } return res; })
        .catch(() => caches.match("index.html").then((h) => h || caches.match("./")))
    );
    return;
  }

  e.respondWith(
    fetch(req, { cache: "no-cache" })
      .then((res) => { if (res.ok) { const c = res.clone(); caches.open(SHELL_CACHE).then((x) => x.put(req, c)); } return res; })
      .catch(() => caches.open(SHELL_CACHE).then((c) => c.match(req, { ignoreSearch: true })).then((hit) => hit || Response.error()))
  );
});
