// Service Worker: macht die App installierbar und offline startfähig.
// Bei Änderungen an den App-Dateien VERSION erhöhen.
const VERSION = 'kassensturz-8';
const APP_DATEIEN = [
  './', './index.html', './style.css', './logik.js', './app.js', './firebase.js',
  './manifest.webmanifest', './icons/icon-192.png', './icons/icon-512.png',
];

self.addEventListener('install', (ev) => {
  ev.waitUntil(caches.open(VERSION).then((c) => c.addAll(APP_DATEIEN)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (ev) => {
  ev.waitUntil(
    caches.keys()
      .then((namen) => Promise.all(namen.filter((n) => n !== VERSION).map((n) => caches.delete(n))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (ev) => {
  const req = ev.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  // Firebase-SDK: versionierte Dateien, ändern sich nie → Cache zuerst.
  if (url.origin === 'https://www.gstatic.com' && url.pathname.startsWith('/firebasejs/')) {
    ev.respondWith(caches.open(VERSION).then(async (c) => {
      const treffer = await c.match(req);
      if (treffer) return treffer;
      const antwort = await fetch(req);
      if (antwort.ok) c.put(req, antwort.clone());
      return antwort;
    }));
    return;
  }

  // Eigene Dateien: Netz zuerst (damit Updates sofort ankommen), offline aus dem Cache.
  if (url.origin === self.location.origin) {
    ev.respondWith(
      // no-cache: am Server nachfragen statt bis zu 10 min den HTTP-Cache von GitHub Pages zu nutzen.
      fetch(req.url, { cache: 'no-cache', credentials: 'same-origin' })
        .then((antwort) => {
          if (antwort.ok) {
            const kopie = antwort.clone(); // vor der Rückgabe klonen, sonst ist der Body schon gelesen
            caches.open(VERSION).then((c) => c.put(req, kopie));
          }
          return antwort;
        })
        .catch(() => caches.match(req, { ignoreSearch: true }).then((t) => t || caches.match('./index.html'))),
    );
  }
  // Alles andere (Firestore, Anmeldung) läuft unverändert durchs Netz.
});
