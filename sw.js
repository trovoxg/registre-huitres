// Garde l'app disponible sans réseau.
// Toujours demander la dernière version au serveur (cache: 'no-cache'), et garder une copie pour le mode sans réseau.
const CACHE = 'registre-v37';
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((k) => Promise.all(k.filter((n) => n !== CACHE).map((n) => caches.delete(n)))));
  self.clients.claim();
});
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(
    fetch(e.request, { cache: 'no-cache' })
      .then((r) => { const copie = r.clone(); caches.open(CACHE).then((c) => c.put(e.request, copie)); return r; })
      .catch(() => caches.match(e.request).then((r) => r || caches.match(e.request, { ignoreSearch: true })))
  );
});

// Alertes envoyées par le serveur de Cuisto (frigo trop chaud, capteur muet).
self.addEventListener('push', (e) => {
  let d = {};
  try { d = e.data.json(); } catch { d = { texte: e.data ? e.data.text() : '' }; }
  e.waitUntil(self.registration.showNotification(d.titre || 'Cuisto', {
    body: d.texte || '', tag: d.tag || 'cuisto', renotify: true, requireInteraction: true,
    icon: 'icon-512.png', badge: 'icon-180.png',
  }));
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((liste) => {
    for (const c of liste) if ('focus' in c) return c.focus();
    return self.clients.openWindow('./');
  }));
});
