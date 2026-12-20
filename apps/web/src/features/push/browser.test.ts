import { describe, expect, it, vi } from 'vitest';
import { browserPushDeps } from './browser';
import type { PushPlatform } from './browser';

const api = {
  fetchKey: vi.fn<() => Promise<string>>(async () => 'PUB'),
  register: vi.fn<(json: unknown) => Promise<void>>(async () => undefined),
  unregister: vi.fn<(endpoint: string) => Promise<void>>(async () => undefined),
};

type SubscriptionLike = { readonly endpoint: string; readonly toJSON: () => { readonly endpoint?: string; readonly keys?: Record<string, string> }; readonly unsubscribe: () => Promise<boolean> };

const subscriptionLike = (endpoint = 'https://fcm.googleapis.com/fcm/send/a') => ({
  endpoint,
  toJSON: () => ({ endpoint, expirationTime: null, keys: { p256dh: 'P', auth: 'A' } }),
  unsubscribe: vi.fn<() => Promise<boolean>>(async () => true),
});

const memoryStorage = () => {
  let items: Readonly<Record<string, string>> = {};
  return {
    getItem: (key: string): string | null => items[key] ?? null,
    setItem: (key: string, value: string): void => {
      items = { ...items, [key]: value };
    },
    removeItem: (key: string): void => {
      items = Object.fromEntries(Object.entries(items).filter(([name]) => name !== key));
    },
    keys: () => Object.keys(items),
  };
};

const platform = (
  fields: {
    readonly userAgent?: string;
    readonly maxTouchPoints?: number;
    readonly platformName?: string;
    readonly standalone?: boolean;
    readonly push?: boolean;
    readonly permission?: NotificationPermission;
    readonly without?: 'serviceWorker' | 'pushManager' | 'notification';
    readonly storage?: PushPlatform['storage'];
  } = {},
) => {
  const existing = subscriptionLike();
  const pushManager = {
    getSubscription: vi.fn<() => Promise<SubscriptionLike | null>>(async () => existing),
    subscribe: vi.fn<(options: { userVisibleOnly: boolean; applicationServerKey: Uint8Array }) => Promise<ReturnType<typeof subscriptionLike>>>(async () => existing),
  };
  const register = vi.fn<(url: string) => Promise<unknown>>(async () => undefined);
  const value: PushPlatform = {
    userAgent: fields.userAgent ?? 'Mozilla/5.0 (X11; Linux x86_64) Chrome/140',
    platform: fields.platformName ?? 'Linux x86_64',
    maxTouchPoints: fields.maxTouchPoints ?? 0,
    standalone: fields.standalone ?? false,
    serviceWorker: fields.push === false || fields.without === 'serviceWorker' ? undefined : { register, ready: Promise.resolve({ pushManager }) },
    hasPushManager: fields.push !== false && fields.without !== 'pushManager',
    notification:
      fields.push === false || fields.without === 'notification'
        ? undefined
        : { permission: fields.permission ?? 'default', requestPermission: vi.fn<() => Promise<NotificationPermission>>(async () => 'granted') },
    storage: 'storage' in fields ? fields.storage : memoryStorage(),
  };
  return { value, pushManager, register, existing };
};

describe('support', () => {
  it.each([
    ['desktop Chrome', {}, 'ok'],
    ['a browser without Push', { push: false }, 'unsupported'],
    ['iPhone Safari in a tab', { userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)', push: false }, 'needsInstall'],
    ['iPad (desktop UA) in a tab', { platformName: 'MacIntel', maxTouchPoints: 5, push: false }, 'needsInstall'],
    ['an installed iPhone PWA', { userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)', standalone: true }, 'ok'],
    ['a Mac with no touch screen', { platformName: 'MacIntel', push: false }, 'unsupported'],
    ['a Mac with one touch point', { platformName: 'MacIntel', maxTouchPoints: 1, push: false }, 'unsupported'],
    ['an Android tablet without Push', { platformName: 'Linux armv8l', maxTouchPoints: 5, push: false }, 'unsupported'],
    ['no service worker', { without: 'serviceWorker' }, 'unsupported'],
    ['no PushManager', { without: 'pushManager' }, 'unsupported'],
    ['no Notification', { without: 'notification' }, 'unsupported'],
  ] as const)('%s → %s', (_name, fields, expected) => {
    expect(browserPushDeps(platform(fields).value, api).support()).toBe(expected);
  });
});

describe('permission', () => {
  it('reads and asks the Notification permission', async () => {
    const { value } = platform({ permission: 'denied' });
    const deps = browserPushDeps(value, api);
    expect(deps.permission()).toBe('denied');
    expect(await deps.requestPermission()).toBe('granted');
  });

  it('is denied when there is no Notification API', async () => {
    const deps = browserPushDeps(platform({ push: false }).value, api);
    expect(deps.permission()).toBe('denied');
    expect(await deps.requestPermission()).toBe('denied');
  });
});

describe('subscriptions', () => {
  it('registers /sw.js and reads the current subscription as JSON without expirationTime', async () => {
    const { value, register } = platform();
    const current = await browserPushDeps(value, api).current();
    expect(register).toHaveBeenCalledWith('/sw.js');
    expect(current?.toJSON()).toEqual({ endpoint: 'https://fcm.googleapis.com/fcm/send/a', keys: { p256dh: 'P', auth: 'A' } });
  });

  it('is no subscription when the browser has none', async () => {
    const { value, pushManager } = platform();
    pushManager.getSubscription.mockResolvedValue(null);
    expect(await browserPushDeps(value, api).current()).toBeNull();
  });

  it('subscribes with userVisibleOnly and the decoded server key', async () => {
    const { value, pushManager } = platform();
    const subscription = await browserPushDeps(value, api).subscribe('AP8-P_8');
    expect(pushManager.subscribe).toHaveBeenCalledWith({ userVisibleOnly: true, applicationServerKey: new Uint8Array([0, 255, 62, 63, 255]) });
    expect(subscription.endpoint).toBe('https://fcm.googleapis.com/fcm/send/a');
  });

  it('fails when the service worker cannot be registered', async () => {
    const { value, register } = platform();
    register.mockRejectedValue(new Error('SecurityError'));
    await expect(browserPushDeps(value, api).current()).rejects.toThrow('SecurityError');
  });

  it('refuses without a service worker', async () => {
    const deps = browserPushDeps(platform({ push: false }).value, api);
    await expect(deps.current()).rejects.toThrow('service workers are not available');
  });

  it('passes the API calls through', () => {
    const deps = browserPushDeps(platform().value, api);
    expect([deps.fetchKey, deps.register, deps.unregister]).toEqual([api.fetchKey, api.register, api.unregister]);
  });

  it('unsubscribes through the wrapped subscription', async () => {
    const { value, existing } = platform();
    const current = await browserPushDeps(value, api).current();
    expect(await current?.unsubscribe()).toBe(true);
    expect(existing.unsubscribe).toHaveBeenCalledOnce();
  });

  it('sends empty keys when the browser gives none, so the server refuses the subscription', async () => {
    const { value, pushManager } = platform();
    pushManager.getSubscription.mockResolvedValue({
      endpoint: 'https://fcm.googleapis.com/fcm/send/b',
      toJSON: () => ({ endpoint: 'https://fcm.googleapis.com/fcm/send/b' }),
      unsubscribe: async () => true,
    });
    expect((await browserPushDeps(value, api).current())?.toJSON()).toEqual({ endpoint: 'https://fcm.googleapis.com/fcm/send/b', keys: { p256dh: '', auth: '' } });
  });
});

describe('offIntent', () => {
  it('remembers that this device turned notifications off, and forgets it when turned on', () => {
    const storage = memoryStorage();
    const deps = browserPushDeps(platform({ storage }).value, api);
    expect(deps.offIntent.read()).toBe(false);
    deps.offIntent.write(true);
    expect(deps.offIntent.read()).toBe(true);
    expect(storage.getItem('bot-2ch:push-off')).toBe('1');
    expect(browserPushDeps(platform({ storage }).value, api).offIntent.read()).toBe(true);
    deps.offIntent.write(false);
    expect(deps.offIntent.read()).toBe(false);
    expect(storage.keys()).toEqual([]);
  });

  it('reads only its own marker', () => {
    const storage = memoryStorage();
    storage.setItem('bot-2ch:push-off', 'yes');
    expect(browserPushDeps(platform({ storage }).value, api).offIntent.read()).toBe(false);
  });

  it('is not off, and never throws, when storage is missing or refuses', () => {
    const throwing = {
      getItem: () => {
        throw new Error('SecurityError');
      },
      setItem: () => {
        throw new Error('QuotaExceededError');
      },
      removeItem: () => {
        throw new Error('SecurityError');
      },
    };
    for (const storage of [undefined, throwing]) {
      const deps = browserPushDeps(platform({ storage }).value, api);
      expect(deps.offIntent.read()).toBe(false);
      expect(() => deps.offIntent.write(true)).not.toThrow();
      expect(() => deps.offIntent.write(false)).not.toThrow();
    }
  });
});

describe('pendingDelete', () => {
  const A = 'https://fcm.googleapis.com/fcm/send/a';
  const B = 'https://fcm.googleapis.com/fcm/send/b';

  it('keeps the endpoints whose server rows are still to be deleted, across page loads, each once', () => {
    const storage = memoryStorage();
    const deps = browserPushDeps(platform({ storage }).value, api);
    expect(deps.pendingDelete.read()).toEqual([]);
    deps.pendingDelete.add(A);
    deps.pendingDelete.add(B);
    deps.pendingDelete.add(A);
    expect(storage.getItem('bot-2ch:push-pending-delete')).toBe(JSON.stringify([B, A]));
    expect(browserPushDeps(platform({ storage }).value, api).pendingDelete.read()).toEqual([B, A]);
    deps.pendingDelete.remove(B);
    expect(deps.pendingDelete.read()).toEqual([A]);
    deps.pendingDelete.remove(A);
    expect(storage.keys()).toEqual([]);
  });

  it('keeps the newest 8 endpoints', () => {
    const storage = memoryStorage();
    const deps = browserPushDeps(platform({ storage }).value, api);
    for (const n of [1, 2, 3, 4, 5, 6, 7, 8, 9]) deps.pendingDelete.add(`${A}${n}`);
    expect(deps.pendingDelete.read()).toEqual([2, 3, 4, 5, 6, 7, 8, 9].map((n) => `${A}${n}`));
  });

  it.each([
    ['not JSON', '{'],
    ['not an array', '"x"'],
    ['non-string items', JSON.stringify([1, A, null])],
  ])('reads a damaged value (%s) as only its string endpoints', (_name, stored) => {
    const storage = memoryStorage();
    storage.setItem('bot-2ch:push-pending-delete', stored);
    expect(browserPushDeps(platform({ storage }).value, api).pendingDelete.read()).toEqual(stored.includes(A) ? [A] : []);
  });

  it('is nothing pending, and never throws, when storage is missing or refuses', () => {
    const throwing = {
      getItem: () => {
        throw new Error('SecurityError');
      },
      setItem: () => {
        throw new Error('QuotaExceededError');
      },
      removeItem: () => {
        throw new Error('SecurityError');
      },
    };
    for (const storage of [undefined, throwing]) {
      const deps = browserPushDeps(platform({ storage }).value, api);
      expect(deps.pendingDelete.read()).toEqual([]);
      expect(() => deps.pendingDelete.add(A)).not.toThrow();
      expect(() => deps.pendingDelete.remove(A)).not.toThrow();
    }
  });
});
