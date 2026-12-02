/* Service worker: l'app funziona anche offline. Cambia VERSION quando aggiorni i file. */
const VERSION = "scheda-dnd-v8";
const CORE = ["./", "index.html", "manifest.webmanifest", "icon-192.png", "icon-512.png", "apple-touch-icon.png", "fonts/inter.woff2", "fonts/marcellus.woff2"];
self.addEventListener("install", e => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(CORE)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== VERSION).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", e => {
  const req = e.request, url = new URL(req.url);
  if (req.method !== "GET") return;
  if (url.hostname === "api.github.com" || url.hostname.endsWith("githubusercontent.com")) return; /* sincronizzazione: sempre in rete */
  if (url.origin === location.origin && url.pathname.includes("/sbrecia/")) return; /* l'app Sbrecia ha il suo service worker */
  if (req.mode === "navigate" || (url.origin === location.origin && url.pathname.endsWith(".html"))){
    /* pagina: prima la rete (così arrivano gli aggiornamenti), poi la copia salvata */
    e.respondWith(fetch(req).then(r => { const cp = r.clone(); caches.open(VERSION).then(c => c.put("index.html", cp)); return r; })
      .catch(() => caches.match("index.html").then(r => r || caches.match("./"))));
    return;
  }
  /* resto (icone, font): copia salvata subito, aggiornata in background */
  e.respondWith(caches.open(VERSION).then(c => c.match(req).then(hit => {
    const net = fetch(req).then(r => { if (r && (r.ok || r.type === "opaque")) c.put(req, r.clone()); return r; }).catch(() => hit);
    return hit || net;
  })));
});
