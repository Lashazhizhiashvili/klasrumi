// Shows the phone notification when the server sends one, with the website closed too. Nothing else: no caching.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('push', e => {
  let m = {}; try { m = e.data.json(); } catch { /* shown with the name only */ }
  e.waitUntil(self.registration.showNotification(m.title || 'კლასრუმი', { body: m.body || '', tag: m.tag || 'klasrumi', renotify: true, silent: false,
    vibrate: [300, 150, 300], requireInteraction: true, timestamp: Date.now(), data: /^#\/(work\/\d+|chat\/dm\/[\w%.-]+)$/.test(m.open) ? m.open : '', icon: 'icon192.png', badge: 'badge.png' }));
});
self.addEventListener('notificationclick', e => {
  e.notification.close();
  const to = e.notification.data || ''; // the page it is about, if any
  e.waitUntil((async () => {
    const open = (await self.clients.matchAll({ type: 'window', includeUncontrolled: true })).find(c => /\/home(\.html)?$/.test(new URL(c.url).pathname));
    if (open) { await open.focus(); open.postMessage(to ? { open: to } : 'refresh'); } else await self.clients.openWindow('home.html' + to);
  })());
});
