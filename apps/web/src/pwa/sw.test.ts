// @vitest-environment node
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { describe, expect, it, vi } from 'vitest';

// Runs public/sw.js against a fake ServiceWorkerGlobalScope and fires its events.

type Listener = (event: FakeEvent) => void;
type FakeEvent = Record<string, unknown> & { waitUntil: (promise: Promise<unknown>) => void; respondWith: (response: Promise<Response>) => void };

const SOURCE = readFileSync(new URL('../../public/sw.js', import.meta.url), 'utf8');

const boot = (
  options: {
    readonly fetch?: (request: Request) => Promise<Response>;
    readonly windows?: readonly { url: string; focus: () => Promise<unknown> }[];
    readonly navigationPreload?: boolean;
  } = {},
) => {
  const navigationPreload = { enable: vi.fn<() => Promise<undefined>>(async () => undefined) };
  const fetchSpy = vi.fn<(request: Request) => Promise<Response>>(options.fetch ?? (async () => new Response('page')));
  const listeners = new Map<string, Listener>();
  const store = new Map<string, Response>();
  const cache = {
    add: vi.fn<(request: Request) => Promise<void>>(async (request) => {
      store.set(new URL(request.url).pathname, new Response('offline page'));
    }),
  };
  const caches = {
    open: vi.fn<() => Promise<typeof cache>>(async () => cache),
    keys: vi.fn<() => Promise<string[]>>(async () => ['bot-2ch-offline-v0', 'bot-2ch-offline-v1']),
    delete: vi.fn<(name: string) => Promise<boolean>>(async () => true),
    match: vi.fn<(path: string) => Promise<Response | undefined>>(async (path) => store.get(path)),
  };
  const showNotification = vi.fn<() => Promise<undefined>>(async () => undefined);
  const openWindow = vi.fn<(url: string) => Promise<undefined>>(async () => undefined);
  const self = {
    location: { origin: 'https://bbs.example.com' },
    addEventListener: (type: string, listener: Listener) => listeners.set(type, listener),
    skipWaiting: vi.fn<() => Promise<undefined>>(async () => undefined),
    registration: options.navigationPreload === true ? { showNotification, navigationPreload } : { showNotification },
    clients: {
      claim: vi.fn<() => Promise<undefined>>(async () => undefined),
      matchAll: vi.fn<() => Promise<readonly { url: string; focus: () => Promise<unknown> }[]>>(async () => options.windows ?? []),
      openWindow,
    },
  };
  runInNewContext(SOURCE, { self, caches, fetch: fetchSpy, Request, Response, URL, JSON, Promise });
  const fire = async (type: string, fields: Record<string, unknown> = {}) => {
    const pending: Promise<unknown>[] = [];
    let responded: Promise<Response> | undefined;
    listeners.get(type)?.({ ...fields, waitUntil: (promise) => pending.push(promise), respondWith: (response) => (responded = response) });
    await Promise.all(pending);
    return responded;
  };
  return { fire, cache, caches, showNotification, openWindow, self, navigationPreload, fetch: fetchSpy };
};

const navigate = (url: string) => ({ request: { url, mode: 'navigate' } });

describe('service worker', () => {
  it('caches only the offline page on install', async () => {
    const sw = boot();
    await sw.fire('install');
    expect(sw.cache.add).toHaveBeenCalledOnce();
    expect(sw.cache.add.mock.calls.map(([request]) => new URL(request.url).pathname)).toEqual(['/offline.html']);
  });

  it('drops older offline caches on activate', async () => {
    const sw = boot();
    await sw.fire('activate');
    expect(sw.caches.delete).toHaveBeenCalledExactlyOnceWith('bot-2ch-offline-v0');
    expect(sw.self.clients.claim).toHaveBeenCalled();
  });

  it('serves navigations from the network, and the offline page when that fails', async () => {
    const online = boot();
    expect(await (await online.fire('fetch', navigate('https://bbs.example.com/news')))?.text()).toBe('page');

    const offline = boot({ fetch: async () => Promise.reject(new TypeError('offline')) });
    await offline.fire('install');
    expect(await (await offline.fire('fetch', navigate('https://bbs.example.com/news')))?.text()).toBe('offline page');
  });

  it('turns navigation preload on at activate where the browser has it', async () => {
    const sw = boot({ navigationPreload: true });
    await sw.fire('activate');
    expect(sw.navigationPreload.enable).toHaveBeenCalledOnce();
    await expect(boot().fire('activate')).resolves.toBeUndefined();
  });

  it('answers a navigation with its preloaded response, without a second fetch', async () => {
    const sw = boot({ navigationPreload: true });
    expect(await (await sw.fire('fetch', { ...navigate('https://bbs.example.com/news'), preloadResponse: Promise.resolve(new Response('preloaded')) }))?.text()).toBe('preloaded');
    expect(sw.fetch).not.toHaveBeenCalled();
  });

  it('fetches when no preload was made', async () => {
    const sw = boot({ navigationPreload: true });
    expect(await (await sw.fire('fetch', { ...navigate('https://bbs.example.com/news'), preloadResponse: Promise.resolve(undefined) }))?.text()).toBe('page');
    expect(sw.fetch).toHaveBeenCalledOnce();
  });

  it('serves the offline page when the preload fails', async () => {
    const sw = boot({ navigationPreload: true });
    await sw.fire('install');
    expect(await (await sw.fire('fetch', { ...navigate('https://bbs.example.com/news'), preloadResponse: Promise.reject(new TypeError('offline')) }))?.text()).toBe('offline page');
    expect(sw.fetch).not.toHaveBeenCalled();
  });

  it('leaves every other request alone (nothing authenticated is cached)', async () => {
    const sw = boot();
    expect(await sw.fire('fetch', { request: { url: 'https://bbs.example.com/api/boards', mode: 'cors' } })).toBeUndefined();
    expect(sw.cache.add).not.toHaveBeenCalled();
  });

  it('shows the pushed notification', async () => {
    const sw = boot();
    await sw.fire('push', { data: { json: () => ({ title: '見て', body: '温度', url: '/news/T1#post-3', tag: 'N1' }) } });
    expect(sw.showNotification).toHaveBeenCalledWith('見て', { body: '温度', tag: 'N1', icon: '/icons/icon-192.png', badge: '/icons/icon-192.png', data: { url: '/news/T1#post-3' } });
  });

  it('shows a generic notification for an unreadable push', async () => {
    const sw = boot();
    await sw.fire('push', {
      data: {
        json: () => {
          throw new SyntaxError('bad');
        },
      },
    });
    expect(sw.showNotification).toHaveBeenCalledWith('bot-2ch', { body: '', tag: undefined, icon: '/icons/icon-192.png', badge: '/icons/icon-192.png', data: { url: '/' } });
  });

  it('opens the notification’s thread, focusing a tab already on it', async () => {
    const focus = vi.fn<() => Promise<undefined>>(async () => undefined);
    const withTab = boot({ windows: [{ url: 'https://bbs.example.com/news/T1#post-3', focus }] });
    const close = vi.fn<() => void>();
    await withTab.fire('notificationclick', { notification: { close, data: { url: '/news/T1#post-3' } } });
    expect(close).toHaveBeenCalled();
    expect(focus).toHaveBeenCalled();
    expect(withTab.openWindow).not.toHaveBeenCalled();

    const noTab = boot();
    await noTab.fire('notificationclick', { notification: { close, data: { url: '/news/T1' } } });
    expect(noTab.openWindow).toHaveBeenCalledWith('https://bbs.example.com/news/T1');
  });

  it('never opens another origin from a notification', async () => {
    const sw = boot();
    await sw.fire('notificationclick', { notification: { close: vi.fn<() => void>(), data: { url: 'https://evil.example/x' } } });
    await sw.fire('notificationclick', { notification: { close: vi.fn<() => void>(), data: { url: '//evil.example/x' } } });
    expect(sw.openWindow.mock.calls).toEqual([['https://bbs.example.com/'], ['https://bbs.example.com/']]);
  });
});
