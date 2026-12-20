// bot-2ch service worker (docs/superpowers/specs/2026-12-20-pwa-webpush-design.md §9, §10).
// It caches only the offline page: pages and API responses sit behind Cloudflare Access and are never stored.

const CACHE = 'bot-2ch-offline-v1';
const OFFLINE_URL = '/offline.html';
const ICON = '/icons/icon-192.png';

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE);
      await cache.add(new Request(new URL(OFFLINE_URL, self.location.origin), { cache: 'reload' }));
      await self.skipWaiting();
    })(),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const stale = (await caches.keys()).filter((name) => name.startsWith('bot-2ch-offline-') && name !== CACHE);
      await stale.reduce(async (done, name) => {
        await done;
        await caches.delete(name);
      }, Promise.resolve());
      // The page request starts while the worker boots; the fetch handler answers with it.
      if (self.registration.navigationPreload !== undefined) await self.registration.navigationPreload.enable();
      await self.clients.claim();
    })(),
  );
});

/** The preloaded response when there is one; a rejected preload (offline) falls back like a failed fetch. */
const offlineFallback = async (event) => {
  try {
    return (await event.preloadResponse) ?? (await fetch(event.request));
  } catch {
    return (await caches.match(OFFLINE_URL)) ?? Response.error();
  }
};

self.addEventListener('fetch', (event) => {
  if (event.request.mode !== 'navigate') return;
  event.respondWith(offlineFallback(event));
});

const readPush = (data) => {
  try {
    const message = data?.json() ?? {};
    return { title: String(message.title ?? 'bot-2ch'), body: String(message.body ?? ''), url: String(message.url ?? '/'), tag: message.tag === undefined ? undefined : String(message.tag) };
  } catch {
    return { title: 'bot-2ch', body: '', url: '/', tag: undefined };
  }
};

self.addEventListener('push', (event) => {
  const message = readPush(event.data);
  event.waitUntil(self.registration.showNotification(message.title, { body: message.body, tag: message.tag, icon: ICON, badge: ICON, data: { url: message.url } }));
});

/** A notification only ever opens a page of this site. */
const sameOriginURL = (raw) => {
  const origin = self.location.origin;
  const url = new URL(typeof raw === 'string' ? raw : '/', origin);
  return url.origin === origin ? url.href : new URL('/', origin).href;
};

const focusOrOpen = async (href) => {
  const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
  const open = windows.find((client) => client.url === href);
  if (open !== undefined) return open.focus();
  return self.clients.openWindow(href);
};

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil(focusOrOpen(sameOriginURL(event.notification.data?.url)));
});
