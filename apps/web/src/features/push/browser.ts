import type { PushSubscriptionJSON } from '../api/client';
import type { BrowserSubscription, PushDeps } from './run';

/** The parts of navigator / window the notification button needs (read once by the component). */
export type PushPlatform = {
  readonly userAgent: string;
  readonly platform: string;
  readonly maxTouchPoints: number;
  /** display-mode: standalone (or iOS's navigator.standalone): opened from the home screen. */
  readonly standalone: boolean;
  readonly serviceWorker: { readonly register: (url: string) => Promise<unknown>; readonly ready: Promise<{ readonly pushManager: PushManagerLike }> } | undefined;
  readonly hasPushManager: boolean;
  readonly notification: { readonly permission: NotificationPermission; readonly requestPermission: () => Promise<NotificationPermission> } | undefined;
  /** localStorage, or undefined where reading it throws (blocked site data). Its methods may still throw. */
  readonly storage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | undefined;
};

type SubscriptionLike = {
  readonly endpoint: string;
  readonly toJSON: () => { readonly endpoint?: string; readonly keys?: Record<string, string> };
  readonly unsubscribe: () => Promise<boolean>;
};

type PushManagerLike = {
  readonly getSubscription: () => Promise<SubscriptionLike | null>;
  readonly subscribe: (options: { userVisibleOnly: boolean; applicationServerKey: Uint8Array<ArrayBuffer> }) => Promise<SubscriptionLike>;
};

export type PushAPI = Pick<PushDeps, 'fetchKey' | 'register' | 'unregister'>;

/** iPadOS reports a Mac; a Mac with a touch screen is an iPad. */
const isAppleMobile = (platform: PushPlatform): boolean => /iPad|iPhone|iPod/.test(platform.userAgent) || (platform.platform === 'MacIntel' && platform.maxTouchPoints > 1);

const decodeKey = (text: string): Uint8Array<ArrayBuffer> => Uint8Array.from(atob(text.replaceAll('-', '+').replaceAll('_', '/')), (char) => char.charCodeAt(0));

const toJSONOf = (subscription: SubscriptionLike): PushSubscriptionJSON => {
  const { keys = {} } = subscription.toJSON();
  return { endpoint: subscription.endpoint, keys: { p256dh: keys['p256dh'] ?? '', auth: keys['auth'] ?? '' } };
};

const wrap = (subscription: SubscriptionLike): BrowserSubscription => ({
  endpoint: subscription.endpoint,
  toJSON: () => toJSONOf(subscription),
  unsubscribe: async () => subscription.unsubscribe(),
});

const OFF_KEY = 'bot-2ch:push-off';
const PENDING_KEY = 'bot-2ch:push-pending-delete';

/** A storage that refuses only loses the intent: the probe then re-registers, as before the intent existed. */
const offIntentOf = (storage: PushPlatform['storage']): PushDeps['offIntent'] => ({
  read: () => {
    try {
      return storage?.getItem(OFF_KEY) === '1';
    } catch {
      return false;
    }
  },
  write: (off) => {
    try {
      if (off) storage?.setItem(OFF_KEY, '1');
      else storage?.removeItem(OFF_KEY);
    } catch {
      // Private windows and blocked site data refuse storage; the button still works for this page.
    }
  },
});

/** At most this many endpoints wait for deletion; older ones fall off (their rows fail on push and are dropped). */
const MAX_PENDING = 8;

const pendingList = (text: string | null | undefined): readonly string[] => {
  try {
    const value: unknown = JSON.parse(text ?? '[]');
    return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];
  } catch {
    return [];
  }
};

/** Like the off intent: a storage that refuses only loses the set (the probe then cannot reconcile those rows). */
const pendingDeleteOf = (storage: PushPlatform['storage']): PushDeps['pendingDelete'] => {
  const read = (): readonly string[] => {
    try {
      return pendingList(storage?.getItem(PENDING_KEY));
    } catch {
      return [];
    }
  };
  const save = (endpoints: readonly string[]): void => {
    try {
      if (endpoints.length === 0) storage?.removeItem(PENDING_KEY);
      else storage?.setItem(PENDING_KEY, JSON.stringify(endpoints.slice(-MAX_PENDING)));
    } catch {
      // Private windows and blocked site data refuse storage.
    }
  };
  return {
    read,
    add: (endpoint) => save([...read().filter((one) => one !== endpoint), endpoint]),
    remove: (endpoint) => save(read().filter((one) => one !== endpoint)),
  };
};

/** register() is idempotent: the app registers /sw.js at start too, and this path still rejects when it cannot. */
const pushManagerOf = async (platform: PushPlatform): Promise<PushManagerLike> => {
  const worker = platform.serviceWorker;
  if (worker === undefined) throw new Error('service workers are not available');
  await worker.register('/sw.js');
  return (await worker.ready).pushManager;
};

export const browserPushDeps = (platform: PushPlatform, api: PushAPI): PushDeps => ({
  support: () => {
    const pushable = platform.serviceWorker !== undefined && platform.hasPushManager && platform.notification !== undefined;
    if (isAppleMobile(platform) && !platform.standalone) return 'needsInstall';
    return pushable ? 'ok' : 'unsupported';
  },
  permission: () => platform.notification?.permission ?? 'denied',
  requestPermission: async () => (platform.notification === undefined ? 'denied' : platform.notification.requestPermission()),
  current: async () => {
    const subscription = await (await pushManagerOf(platform)).getSubscription();
    return subscription === null ? null : wrap(subscription);
  },
  subscribe: async (publicKey) => wrap(await (await pushManagerOf(platform)).subscribe({ userVisibleOnly: true, applicationServerKey: decodeKey(publicKey) })),
  fetchKey: api.fetchKey,
  register: api.register,
  unregister: api.unregister,
  offIntent: offIntentOf(platform.storage),
  pendingDelete: pendingDeleteOf(platform.storage),
});
