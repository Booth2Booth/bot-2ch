// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { readPlatform } from './platform';

const noStandalone = () => ({ matches: false }) as MediaQueryList;

const originalMatchMedia = Object.getOwnPropertyDescriptor(window, 'matchMedia');

afterEach(() => {
  if (originalMatchMedia === undefined) Reflect.deleteProperty(window, 'matchMedia');
  else Object.defineProperty(window, 'matchMedia', originalMatchMedia);
  vi.restoreAllMocks();
});

describe('readPlatform', () => {
  it("hands this window's localStorage to the push adapter, which keeps the device's off intent there", () => {
    Object.defineProperty(window, 'matchMedia', { configurable: true, value: noStandalone });
    expect(readPlatform().storage).toBe(window.localStorage);
  });

  it('is no storage where reading localStorage throws (blocked site data)', () => {
    Object.defineProperty(window, 'matchMedia', { configurable: true, value: noStandalone });
    vi.spyOn(window, 'localStorage', 'get').mockImplementation(() => {
      throw new DOMException('blocked', 'SecurityError');
    });
    expect(readPlatform().storage).toBeUndefined();
  });
});

describe('readPlatform fields', () => {
  const define = (target: object, key: string, value: unknown) => Object.defineProperty(target, key, { configurable: true, writable: true, value });
  afterEach(() => {
    for (const key of ['serviceWorker', 'standalone']) Reflect.deleteProperty(navigator, key);
    for (const key of ['PushManager', 'Notification']) Reflect.deleteProperty(window, key);
  });

  it('is standalone when opened from the home screen (display-mode or iOS navigator.standalone)', () => {
    const media = vi.fn<(query: string) => MediaQueryList>(() => ({ matches: true }) as MediaQueryList);
    define(window, 'matchMedia', media);
    expect(readPlatform().standalone).toBe(true);
    expect(media).toHaveBeenCalledWith('(display-mode: standalone)');

    define(window, 'matchMedia', () => ({ matches: false }) as MediaQueryList);
    expect(readPlatform().standalone).toBe(false);
    define(navigator, 'standalone', true);
    expect(readPlatform().standalone).toBe(true);
    define(navigator, 'standalone', 'yes');
    expect(readPlatform().standalone).toBe(false);
  });

  it('passes the service worker container, Push API presence and Notification through, or their absence', async () => {
    define(window, 'matchMedia', () => ({ matches: false }) as MediaQueryList);
    const absent = readPlatform();
    expect([absent.serviceWorker, absent.hasPushManager, absent.notification]).toEqual([undefined, false, undefined]);

    const container = { register: vi.fn<(url: string) => Promise<unknown>>(), ready: new Promise(() => undefined) };
    const requestPermission = vi.fn<() => Promise<NotificationPermission>>(async () => 'granted');
    define(navigator, 'serviceWorker', container);
    define(window, 'PushManager', class {});
    define(window, 'Notification', { permission: 'default', requestPermission });
    const present = readPlatform();
    expect(present.serviceWorker).toBe(container);
    expect(present.hasPushManager).toBe(true);
    expect(present.notification?.permission).toBe('default');
    expect(await present.notification?.requestPermission()).toBe('granted');
    expect(requestPermission).toHaveBeenCalledOnce();
  });
});
