// Şato Gizemi – service worker. Her yayında CACHE adını artır.
const CACHE = 'cm-v7';
const FILES = [
  './', 'index.html', 'manifest.json', 'css/style.css',
  'js/app.js', 'js/data.js', 'js/engine.js', 'js/bots.js', 'js/board3d.js', 'js/i18n.js',
  'js/sound.js', 'js/view.js', 'js/config.js', 'js/online.js', 'js/online-ui.js', 'js/table.js', 'lang/tr.json', 'lang/fa.json', 'img/icon.svg',
  ...['s_red', 's_blue', 's_purple', 's_green', 's_orange', 's_white',
    'w_cup', 'w_sword', 'w_crossbow', 'w_axe', 'w_scarf', 'w_orb',
    'r_tower', 'r_library', 'r_music', 'r_gallery', 'r_alchemy', 'r_banquet', 'r_armory', 'r_throne', 'r_cellar']
    .map(id => `img/${id}.svg`),
];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});
// Önce ağ, olmazsa önbellek (güncellemeler hemen gelsin)
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(
    fetch(e.request).then(res => {
      const copy = res.clone();
      caches.open(CACHE).then(c => c.put(e.request, copy));
      return res;
    }).catch(() => caches.match(e.request))
  );
});

// Yazışmalı mod: "sıra sende" bildirimi
self.addEventListener('push', e => {
  let d = {};
  try { d = e.data.json(); } catch {}
  e.waitUntil(self.registration.showNotification(d.title || 'Şato Gizemi', {
    body: d.body || '', icon: 'img/icon.svg', badge: 'img/icon.svg', data: { gameId: d.gameId },
  }));
});
self.addEventListener('notificationclick', e => {
  e.notification.close();
  e.waitUntil(clients.matchAll({ type: 'window', includeUncontrolled: true }).then(list => {
    for (const c of list) if ('focus' in c) return c.focus();
    return clients.openWindow('./');
  }));
});
