import type { BrowserSubscription, PushDeps } from './run';

export const subscription: BrowserSubscription = {
  endpoint: 'https://fcm.googleapis.com/fcm/send/a',
  toJSON: () => ({ endpoint: 'https://fcm.googleapis.com/fcm/send/a', keys: { p256dh: 'P', auth: 'A' } }),
  unsubscribe: async () => true,
};

/** A browser with Web Push, where notifications are off. */
export const pushDeps = (overrides: Partial<PushDeps> = {}): PushDeps => ({
  offIntent: { read: () => false, write: () => undefined },
  pendingDelete: { read: () => [], add: () => undefined, remove: () => undefined },
  support: () => 'ok',
  permission: () => 'default',
  requestPermission: async () => 'granted',
  current: async () => null,
  subscribe: async () => subscription,
  fetchKey: async () => 'PUB',
  register: async () => undefined,
  unregister: async () => undefined,
  ...overrides,
});

/** An iPhone's browser tab: the menu button has its dot, and 通知 opens the install steps. */
export const needsInstall = (): PushDeps => pushDeps({ support: () => 'needsInstall' });

export const noPush = (): PushDeps => pushDeps({ support: () => 'unsupported' });
