// GolfHomie service worker: shows push notifications and handles taps on them, and keeps a copy of
// the app itself (never your data) so it opens where there's no signal. With signal you always get
// the latest version from the server; the copy is only used when that doesn't answer.
const SHELL = 'golfhomie-shell';
const FILES = ['/', '/style.css', ...['holes', 'core', 'sync', 'home', 'booking', 'round', 'shots', 'game', 'money', 'me', 'main'].map((f) => `/${f}.js`),
  '/fonts/fraunces.woff2', '/fonts/fraunces-italic.woff2', '/fonts/inter.woff2', '/icons/icon-192.png'];
// Only real answers from GolfHomie are kept, not the login page in front of it.
const keep = (r) => r && r.ok && r.type === 'basic' && !r.redirected;
self.addEventListener('install', (e) => {
  self.skipWaiting();
  e.waitUntil(caches.open(SHELL).then((c) => Promise.all(FILES.map((f) => fetch(f, { cache: 'no-cache', credentials: 'include', redirect: 'manual' }).then((r) => (keep(r) ? c.put(f, r) : null)).catch(() => null)))));
});
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== self.location.origin) return;
  const name = e.request.mode === 'navigate' && !/^\/(api|cdn-cgi|share)\b|\./.test(url.pathname) ? '/' : url.pathname;
  if (!FILES.includes(name)) return;
  e.respondWith((async () => {
    const c = await caches.open(SHELL), old = await c.match(name);
    const net = fetch(e.request).then((r) => { if (keep(r)) e.waitUntil(c.put(name, r.clone())); return r; });
    if (!old) return net;
    // One bar of signal can hang for a minute; after 5 seconds, open from the copy.
    return Promise.race([net.then((r) => (r.status >= 500 ? old : r)), new Promise((ok) => setTimeout(() => ok(old), 5000))]).catch(() => old);
  })());
});

self.addEventListener('push', (e) => {
  let m = {};
  try { m = e.data ? e.data.json() : {}; } catch { m = { title: 'GolfHomie', body: e.data && e.data.text() }; }
  e.waitUntil(self.registration.showNotification(m.title || 'GolfHomie', {
    body: m.body || '', tag: m.tag, renotify: !!m.tag, requireInteraction: !!m.requireInteraction,
    icon: '/icons/icon-192.png', badge: '/icons/badge-96.png',
    actions: (m.actions || []).slice(0, 2),
    data: { url: m.url || '/', bookingId: m.bookingId || null, signupId: m.signupId || null },
  }));
});

async function openApp(url) {
  const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
  for (const c of all) {
    if (new URL(c.url).origin === self.location.origin) { await c.focus(); c.postMessage({ go: url }); return; }
  }
  await self.clients.openWindow(url);
}

self.addEventListener('notificationclick', (e) => {
  const n = e.notification, d = n.data || {};
  n.close();
  if ((e.action === 'in' || e.action === 'out') && d.bookingId) {
    // Answer "still in?" straight from the notification, without opening the app.
    e.waitUntil(fetch(`/api/bookings/${d.bookingId}/rsvp`, {
      method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ rsvp: e.action }),
    }).then((r) => {
      if (!r.ok) throw new Error(r.status);
      return self.registration.showNotification(e.action === 'in' ? "✅ You're in" : "❌ You're out", { body: 'Your homies know.', tag: n.tag, icon: '/icons/icon-192.png', badge: '/icons/badge-96.png' });
    }).catch(() => openApp(d.url)));
    return;
  }
  if ((e.action === 'approve' || e.action === 'decline') && d.signupId) {
    // An admin approving or declining a new sign-up right from the notification.
    e.waitUntil(fetch(`/api/admin/signups/${d.signupId}`, {
      method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ approve: e.action === 'approve' }),
    }).then(async (r) => {
      if (!r.ok) throw new Error(r.status);
      const x = await r.json();
      return self.registration.showNotification(x.approved ? `✅ ${x.name} is in` : `${x.name} was declined`, { body: x.approved ? 'They can log in now.' : 'Their account was removed.', tag: n.tag, icon: '/icons/icon-192.png', badge: '/icons/badge-96.png' });
    }).catch(() => openApp(d.url)));
    return;
  }
  e.waitUntil(openApp(d.url || '/'));
});
