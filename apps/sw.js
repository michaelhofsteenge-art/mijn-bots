// Service worker voor App-overzicht. Scope blijft /apps/, zodat Mijn Bots,
// Akties, Onderzoek en Energieprijs hun eigen worker houden.
// Verhoog VERSION na een wijziging aan HTML, CSS, JS of iconen.
const VERSION = "v16";
const SHELL_CACHE = "appoverzicht-shell-" + VERSION;
const SHELL = [
  "./",
  "index.html",
  "app.css",
  "app.js",
  "manifest.webmanifest",
  "icons/apple-touch-icon.png",
  "icons/icon-192.png",
  "icons/icon-512.png",
  "icons/favicon-32.png"
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(SHELL_CACHE)
      .then((cache) => cache.addAll(SHELL.map((url) => new Request(url, { cache: "reload" }))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys
          .filter((key) => key.startsWith("appoverzicht-shell-") && key !== SHELL_CACHE)
          .map((key) => caches.delete(key))
      ))
      .then(() => self.clients.claim())
  );
});

function networkFirst(request) {
  return fetch(request, { cache: "no-cache" }).then((response) => {
    if (response && response.ok) {
      const copy = response.clone();
      caches.open(SHELL_CACHE).then((cache) => cache.put(request, copy));
    }
    return response;
  }).catch(() => caches.open(SHELL_CACHE).then((cache) => cache.match(request, { ignoreSearch: true })).then((hit) => hit || Response.error()));
}

// apps.json altijd eerst van het netwerk, ook als de browser een oude kopie
// heeft. Alleen offline valt de laatst gelukte kopie terug.
function appsJson(request) {
  const cacheKey = new URL("apps.json", self.registration.scope).href;
  return fetch(request, { cache: "no-store" }).then((response) => {
    if (response && response.ok) {
      const copy = response.clone();
      caches.open(SHELL_CACHE).then((cache) => cache.put(cacheKey, copy));
    }
    return response;
  }).catch(() => caches.open(SHELL_CACHE).then((cache) => cache.match(cacheKey).then((hit) => hit || Response.error())));
}

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;
  var url;
  try { url = new URL(request.url); } catch (e) { return; }
  // Andere origins niet aanraken en vooral niet zelf fetchen. Tailscale
  // (100.64/10) is voor Chrome een lokaal netwerk; een fetch vanuit deze
  // worker wordt zonder prompt geweigerd en de klik lijkt niets te doen.
  if (url.origin !== self.location.origin) return;
  // Knipselmap heeft een eigen worker. Dit overzicht mag die bestanden
  // nooit cachen of zelf serveren, ook niet als de scope later ruimer wordt.
  if (url.pathname.indexOf("/archief/") !== -1) return;
  const scopePath = new URL(self.registration.scope).pathname;
  if (!url.pathname.startsWith(scopePath)) return;
  if (url.pathname.endsWith("/apps.json")) {
    event.respondWith(appsJson(request));
    return;
  }
  event.respondWith(networkFirst(request));
});
