// Service worker mínimo: guarda la "carcasa" del panel para que abra sin conexión.
// Los datos los guarda app.js en localStorage. Sube VERSION al cambiar archivos.
const VERSION = "janet-v1";
const SHELL = ["./", "index.html", "styles.css", "app.js"];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

// Red primero para la carcasa (así se actualiza sola); caché si no hay conexión.
self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  const isShell = url.origin === location.origin && SHELL.some((p) => url.pathname.endsWith(p.replace("./", "/")));
  if (e.request.method !== "GET" || !isShell) return;
  e.respondWith(
    fetch(e.request)
      .then((res) => {
        const copy = res.clone();
        caches.open(VERSION).then((c) => c.put(e.request, copy));
        return res;
      })
      .catch(() => caches.match(e.request, { ignoreSearch: true })),
  );
});
