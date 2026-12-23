import { describe, expect, it, vi } from 'vitest';
import { ApiError } from '../api/client';
import type { PushSubscriptionJSON } from '../api/client';
import { transition } from './machine';
import type { PushEvent } from './machine';
import { createPushDriver, runPushEffect } from './run';
import type { BrowserSubscription, PushDeps } from './run';

const JSON_A: PushSubscriptionJSON = { endpoint: 'https://fcm.googleapis.com/fcm/send/a', keys: { p256dh: 'P', auth: 'A' } };

const browserSubscription = (json: PushSubscriptionJSON = JSON_A): BrowserSubscription & { unsubscribe: ReturnType<typeof vi.fn<() => Promise<boolean>>> } => ({
  endpoint: json.endpoint,
  toJSON: () => json,
  unsubscribe: vi.fn<() => Promise<boolean>>(async () => true),
});

const intent = (off = false) => {
  let value = off;
  return {
    read: vi.fn<() => boolean>(() => value),
    write: vi.fn<(next: boolean) => void>((next) => {
      value = next;
    }),
  };
};

const pendingMarker = (initial: readonly string[] = []) => {
  let value = [...initial];
  return {
    read: vi.fn<() => readonly string[]>(() => value),
    add: vi.fn<(endpoint: string) => void>((endpoint) => {
      value = value.includes(endpoint) ? value : [...value, endpoint];
    }),
    remove: vi.fn<(endpoint: string) => void>((endpoint) => {
      value = value.filter((one) => one !== endpoint);
    }),
  };
};

const deps = (overrides: Partial<PushDeps> = {}): PushDeps => ({
  offIntent: intent(),
  pendingDelete: pendingMarker(),
  support: () => 'ok',
  permission: () => 'default',
  requestPermission: async () => 'granted',
  current: async () => null,
  subscribe: async () => browserSubscription(),
  fetchKey: async () => 'PUB',
  register: async () => undefined,
  unregister: async () => undefined,
  ...overrides,
});

const run = async (effect: Parameters<typeof runPushEffect>[1], given: PushDeps): Promise<readonly PushEvent[]> => {
  const seen: PushEvent[] = [];
  await runPushEffect(given, effect, (event) => seen.push(event));
  return seen;
};

describe('probe', () => {
  it.each([
    ['unsupported', deps({ support: () => 'unsupported' }), { kind: 'unsupported' }],
    ['needsInstall', deps({ support: () => 'needsInstall' }), { kind: 'needsInstall' }],
    ['denied', deps({ permission: () => 'denied' }), { kind: 'denied' }],
    ['no browser subscription', deps(), { kind: 'ready', endpoint: null }],
  ] as const)('%s', async (_name, given, result) => {
    expect(await run({ kind: 'probe' }, given)).toEqual([{ kind: 'probed', result }]);
  });

  it('re-registers an existing browser subscription so the server knows it, and is on', async () => {
    const register = vi.fn<PushDeps['register']>(async () => undefined);
    expect(await run({ kind: 'probe' }, deps({ current: async () => browserSubscription(), register }))).toEqual([{ kind: 'probed', result: { kind: 'ready', endpoint: JSON_A.endpoint } }]);
    expect(register).toHaveBeenCalledWith(JSON_A);
  });

  it.each([['PUSH_ENDPOINT_TAKEN'], ['PUSH_SUBSCRIPTION_LIMIT'], ['PRINCIPAL_BANNED']])('is off when the server refuses the existing subscription (%s)', async (code) => {
    expect(await run({ kind: 'probe' }, deps({ current: async () => browserSubscription(), register: async () => Promise.reject(new ApiError(409, code)) }))).toEqual([
      { kind: 'probed', result: { kind: 'ready', endpoint: null } },
    ]);
  });

  it.each([
    ['a network error', new TypeError('network')],
    ['a storage failure', new ApiError(503, 'STORAGE_UNAVAILABLE')],
    ['the write limit', new ApiError(429, 'RATE_LIMITED')],
  ])('is unsynced when re-registering fails with %s: the server may still push', async (_name, error) => {
    expect(await run({ kind: 'probe' }, deps({ current: async () => browserSubscription(), register: async () => Promise.reject(error) }))).toEqual([
      { kind: 'probed', result: { kind: 'unsynced', endpoint: JSON_A.endpoint } },
    ]);
  });

  it('does not re-register a browser subscription this device turned off', async () => {
    const register = vi.fn<PushDeps['register']>(async () => undefined);
    expect(await run({ kind: 'probe' }, deps({ current: async () => browserSubscription(), register, offIntent: intent(true) }))).toEqual([
      { kind: 'probed', result: { kind: 'ready', endpoint: null } },
    ]);
    expect(register).not.toHaveBeenCalled();
  });
});

describe('subscribe', () => {
  it('asks permission, subscribes the browser with the server key, then registers it and clears the off intent', async () => {
    const subscribe = vi.fn<PushDeps['subscribe']>(async () => browserSubscription());
    const register = vi.fn<PushDeps['register']>(async () => undefined);
    const offIntent = intent(true);
    expect(await run({ kind: 'subscribe' }, deps({ subscribe, register, offIntent }))).toEqual([{ kind: 'subscribed', endpoint: JSON_A.endpoint }]);
    expect(offIntent.write.mock.calls).toEqual([[false]]);
    expect(subscribe).toHaveBeenCalledWith('PUB');
    expect(register).toHaveBeenCalledWith(JSON_A);
  });

  it.each([
    ['refused permission', 'denied', 'denied'],
    ['a dismissed prompt', 'default', 'failed'],
  ] as const)('stops on %s', async (_name, answer, reason) => {
    const subscribe = vi.fn<PushDeps['subscribe']>();
    expect(await run({ kind: 'subscribe' }, deps({ requestPermission: async () => answer, subscribe }))).toEqual([{ kind: 'subscribeFailed', reason }]);
    expect(subscribe).not.toHaveBeenCalled();
  });

  it('is unavailable when the server has no key', async () => {
    expect(await run({ kind: 'subscribe' }, deps({ fetchKey: async () => Promise.reject(new ApiError(503, 'PUSH_UNAVAILABLE')) }))).toEqual([{ kind: 'subscribeFailed', reason: 'unavailable' }]);
  });

  it('fails when the browser refuses to subscribe', async () => {
    expect(await run({ kind: 'subscribe' }, deps({ subscribe: async () => Promise.reject(new Error('AbortError')) }))).toEqual([{ kind: 'subscribeFailed', reason: 'failed' }]);
  });

  it.each([
    ['taken', new ApiError(409, 'PUSH_ENDPOINT_TAKEN')],
    ['limit', new ApiError(409, 'PUSH_SUBSCRIPTION_LIMIT')],
    ['failed', new ApiError(503, 'STORAGE_UNAVAILABLE')],
    ['failed', new TypeError('network')],
  ] as const)('rolls the browser subscription back when registering fails (%s)', async (reason, error) => {
    const subscription = browserSubscription();
    const offIntent = intent();
    expect(await run({ kind: 'subscribe' }, deps({ subscribe: async () => subscription, register: async () => Promise.reject(error), offIntent }))).toEqual([{ kind: 'subscribeFailed', reason }]);
    expect(subscription.unsubscribe).toHaveBeenCalledOnce();
    expect(offIntent.write).not.toHaveBeenCalled();
  });

  it.each([
    ['throws', async (): Promise<boolean> => Promise.reject(new Error('InvalidStateError'))],
    ['answers false', async (): Promise<boolean> => false],
  ] as const)('keeps the original reason and fences the leftover when the rollback %s', async (_name, unsubscribe) => {
    const subscription = { ...browserSubscription(), unsubscribe: vi.fn<() => Promise<boolean>>(unsubscribe) };
    const offIntent = intent();
    expect(await run({ kind: 'subscribe' }, deps({ subscribe: async () => subscription, register: async () => Promise.reject(new ApiError(409, 'PUSH_ENDPOINT_TAKEN')), offIntent }))).toEqual([
      { kind: 'subscribeFailed', reason: 'taken' },
    ]);
    expect(offIntent.write.mock.calls).toEqual([[true]]);
  });
});

describe('unsubscribe', () => {
  it('removes the server row first, then the browser subscription', async () => {
    const order: string[] = [];
    const subscription = browserSubscription();
    subscription.unsubscribe.mockImplementation(async () => {
      order.push('browser');
      return true;
    });
    const unregister = vi.fn<PushDeps['unregister']>(async () => {
      order.push('server');
    });
    const offIntent = { read: () => false, write: vi.fn<(off: boolean) => void>((off) => order.push(`intent ${off}`)) };
    expect(await run({ kind: 'unsubscribe', endpoint: JSON_A.endpoint }, deps({ current: async () => subscription, unregister, offIntent }))).toEqual([{ kind: 'unsubscribed' }]);
    expect(unregister).toHaveBeenCalledWith(JSON_A.endpoint);
    expect(order).toEqual(['server', 'intent true', 'browser']);
  });

  it('keeps the browser subscription when the server could not forget it', async () => {
    const subscription = browserSubscription();
    const offIntent = intent();
    expect(
      await run({ kind: 'unsubscribe', endpoint: JSON_A.endpoint }, deps({ current: async () => subscription, unregister: async () => Promise.reject(new TypeError('network')), offIntent })),
    ).toEqual([{ kind: 'unsubscribeFailed' }]);
    expect(subscription.unsubscribe).not.toHaveBeenCalled();
    expect(offIntent.write).not.toHaveBeenCalled();
  });

  it('is done even when the browser had already dropped it', async () => {
    expect(await run({ kind: 'unsubscribe', endpoint: JSON_A.endpoint }, deps())).toEqual([{ kind: 'unsubscribed' }]);
  });
});

describe('a browser API that throws', () => {
  it('probes as off when the current subscription cannot be read', async () => {
    expect(await run({ kind: 'probe' }, deps({ current: async () => Promise.reject(new Error('InvalidStateError')) }))).toEqual([{ kind: 'probed', result: { kind: 'ready', endpoint: null } }]);
  });

  it('says the browser kept its subscription when it cannot be read', async () => {
    expect(await run({ kind: 'unsubscribe', endpoint: JSON_A.endpoint }, deps({ current: async () => Promise.reject(new Error('InvalidStateError')) }))).toEqual([{ kind: 'unsubscribeKept' }]);
  });

  it.each([
    ['throws', async (): Promise<boolean> => Promise.reject(new Error('InvalidStateError'))],
    ['answers false', async (): Promise<boolean> => false],
  ] as const)('says the browser kept its subscription when its unsubscribe %s, with the off intent written', async (_name, unsubscribe) => {
    const offIntent = intent();
    const subscription = { ...browserSubscription(), unsubscribe: vi.fn<() => Promise<boolean>>(unsubscribe) };
    expect(await run({ kind: 'unsubscribe', endpoint: JSON_A.endpoint }, deps({ current: async () => subscription, offIntent }))).toEqual([{ kind: 'unsubscribeKept' }]);
    expect(offIntent.write.mock.calls).toEqual([[true]]);
  });

  it('reports a failure when the permission prompt throws', async () => {
    expect(await run({ kind: 'subscribe' }, deps({ requestPermission: async () => Promise.reject(new TypeError('blocked')) }))).toEqual([{ kind: 'subscribeFailed', reason: 'failed' }]);
  });
});

describe('createPushDriver', () => {
  it('creates its browser deps only when the first effect runs, then probes', async () => {
    const make = vi.fn<() => PushDeps>(() => deps());
    const driver = createPushDriver(make);
    expect(make).not.toHaveBeenCalled();
    expect(driver.getState()).toEqual({ kind: 'idle' });

    driver.dispatch({ kind: 'mounted' });
    await vi.waitFor(() => expect(driver.getState()).toEqual({ kind: 'off' }));
    expect(make).toHaveBeenCalledOnce();

    driver.dispatch({ kind: 'pressed' });
    await vi.waitFor(() => expect(driver.getState()).toEqual({ kind: 'on', endpoint: JSON_A.endpoint }));
    expect(make).toHaveBeenCalledOnce();
  });
});

describe('failure causes come only from the server', () => {
  it('treats an error that merely carries a server code as a plain failure', async () => {
    const lookalike = Object.assign(new Error('x'), { status: 409, code: 'PUSH_ENDPOINT_TAKEN' });
    expect(await run({ kind: 'subscribe' }, deps({ register: async () => Promise.reject(lookalike) }))).toEqual([{ kind: 'subscribeFailed', reason: 'failed' }]);
  });

  it('is unavailable only for PUSH_UNAVAILABLE, not any 503', async () => {
    expect(await run({ kind: 'subscribe' }, deps({ fetchKey: async () => Promise.reject(new ApiError(503, 'STORAGE_UNAVAILABLE')) }))).toEqual([{ kind: 'subscribeFailed', reason: 'failed' }]);
  });
});

describe('ordering', () => {
  const slowly = (done: { value: boolean }) => async () =>
    new Promise<boolean>((resolve) => {
      setTimeout(() => {
        done.value = true;
        resolve(true);
      }, 10);
    });

  it('reports a failed subscribe only after the browser subscription is rolled back', async () => {
    const rolledBack = { value: false };
    const subscription = { ...browserSubscription(), unsubscribe: vi.fn<() => Promise<boolean>>(slowly(rolledBack)) };
    const seen: boolean[] = [];
    await runPushEffect(deps({ subscribe: async () => subscription, register: async () => Promise.reject(new TypeError('network')) }), { kind: 'subscribe' }, () => seen.push(rolledBack.value));
    expect(seen).toEqual([true]);
  });

  it('reports unsubscribed only after the browser subscription is gone', async () => {
    const gone = { value: false };
    const subscription = { ...browserSubscription(), unsubscribe: vi.fn<() => Promise<boolean>>(slowly(gone)) };
    const seen: boolean[] = [];
    await runPushEffect(deps({ current: async () => subscription }), { kind: 'unsubscribe', endpoint: JSON_A.endpoint }, () => seen.push(gone.value));
    expect(seen).toEqual([true]);
  });
});

describe('a register whose answer was lost (specs/push-subscription.qnt serverLost)', () => {
  it('deletes the row the server may have stored before dropping the browser subscription', async () => {
    const unregister = vi.fn<PushDeps['unregister']>(async () => undefined);
    const subscription = browserSubscription();
    const pendingDelete = pendingMarker();
    const given = deps({ subscribe: async () => subscription, register: async () => Promise.reject(new TypeError('network')), unregister, pendingDelete });
    expect(await run({ kind: 'subscribe' }, given)).toEqual([{ kind: 'subscribeFailed', reason: 'failed' }]);
    expect(unregister).toHaveBeenCalledExactlyOnceWith(JSON_A.endpoint);
    expect(subscription.unsubscribe).toHaveBeenCalledOnce();
    expect(pendingDelete.read()).toEqual([]);
  });

  it('marks the row pending when that delete fails too', async () => {
    const pendingDelete = pendingMarker();
    const given = deps({ register: async () => Promise.reject(new TypeError('network')), unregister: async () => Promise.reject(new TypeError('network')), pendingDelete });
    await run({ kind: 'subscribe' }, given);
    expect(pendingDelete.read()).toEqual([JSON_A.endpoint]);
  });

  it('leaves the server alone when the server answered (it stored nothing)', async () => {
    const unregister = vi.fn<PushDeps['unregister']>(async () => undefined);
    const given = deps({ register: async () => Promise.reject(new ApiError(409, 'PUSH_SUBSCRIPTION_LIMIT')), unregister });
    await run({ kind: 'subscribe' }, given);
    expect(unregister).not.toHaveBeenCalled();
  });

  it('clears only the registered endpoint from the pending set once a register succeeds', async () => {
    const pendingDelete = pendingMarker(['https://fcm.googleapis.com/fcm/send/old', JSON_A.endpoint]);
    await run({ kind: 'subscribe' }, deps({ pendingDelete }));
    expect(pendingDelete.read()).toEqual(['https://fcm.googleapis.com/fcm/send/old']);
  });

  it('clears only the stopped endpoint from the pending set once the device turns off', async () => {
    const pendingDelete = pendingMarker([JSON_A.endpoint, 'https://fcm.googleapis.com/fcm/send/old']);
    await run({ kind: 'unsubscribe', endpoint: JSON_A.endpoint }, deps({ pendingDelete }));
    expect(pendingDelete.read()).toEqual(['https://fcm.googleapis.com/fcm/send/old']);
  });

  it.each([
    ['503 STORAGE_UNAVAILABLE', new ApiError(503, 'STORAGE_UNAVAILABLE')],
    ['502 from the edge', new ApiError(502, 'BAD_GATEWAY')],
    ['524 timeout', new ApiError(524, 'TIMEOUT')],
    ['500, the first server error', new ApiError(500, 'INTERNAL')],
  ])('treats a server error (%s) as unanswered: the row may have been committed, so it is deleted', async (_name, error) => {
    const unregister = vi.fn<PushDeps['unregister']>(async () => undefined);
    await run({ kind: 'subscribe' }, deps({ register: async () => Promise.reject(error), unregister }));
    expect(unregister).toHaveBeenCalledExactlyOnceWith(JSON_A.endpoint);
  });

  it('treats a 499 as a definite refusal (the 4xx edge)', async () => {
    const unregister = vi.fn<PushDeps['unregister']>(async () => undefined);
    await run({ kind: 'subscribe' }, deps({ register: async () => Promise.reject(new ApiError(499, 'X')), unregister }));
    expect(unregister).not.toHaveBeenCalled();
  });
});

describe('probe with a pending delete (specs/push-subscription.qnt reconcile)', () => {
  it('deletes the pending row first, clears the marker, and goes on probing', async () => {
    const unregister = vi.fn<PushDeps['unregister']>(async () => undefined);
    const pendingDelete = pendingMarker(['https://fcm.googleapis.com/fcm/send/old', 'https://fcm.googleapis.com/fcm/send/older']);
    expect(await run({ kind: 'probe' }, deps({ unregister, pendingDelete }))).toEqual([{ kind: 'probed', result: { kind: 'ready', endpoint: null } }]);
    expect(unregister.mock.calls).toEqual([['https://fcm.googleapis.com/fcm/send/old'], ['https://fcm.googleapis.com/fcm/send/older']]);
    expect(pendingDelete.read()).toEqual([]);
  });

  it('shows the button failed and pressed when the row still cannot be deleted, so a press removes it', async () => {
    const pendingDelete = pendingMarker(['https://fcm.googleapis.com/fcm/send/ok', 'https://fcm.googleapis.com/fcm/send/old']);
    const unregister = vi.fn<PushDeps['unregister']>(async (endpoint) => (endpoint.endsWith('/old') ? Promise.reject(new TypeError('network')) : undefined));
    const given = deps({ unregister, pendingDelete });
    expect(await run({ kind: 'probe' }, given)).toEqual([{ kind: 'probed', result: { kind: 'unsynced', endpoint: 'https://fcm.googleapis.com/fcm/send/old' } }]);
    expect(pendingDelete.read()).toEqual(['https://fcm.googleapis.com/fcm/send/old']);
  });

  it('reconciles before the support check, so a device that lost Push support still deletes its pending row', async () => {
    const unregister = vi.fn<PushDeps['unregister']>(async () => undefined);
    const pendingDelete = pendingMarker([JSON_A.endpoint]);
    expect(await run({ kind: 'probe' }, deps({ support: () => 'unsupported', unregister, pendingDelete }))).toEqual([{ kind: 'probed', result: { kind: 'unsupported' } }]);
    expect(unregister).toHaveBeenCalledExactlyOnceWith(JSON_A.endpoint);
    expect(pendingDelete.read()).toEqual([]);
  });
});

describe('a renewal over the write limit', () => {
  it('leaves the button on and the browser subscribed, and asks the server to delete nothing', async () => {
    const subscription = browserSubscription();
    const unregister = vi.fn<PushDeps['unregister']>(async () => undefined);
    const offIntent = intent();
    const given = deps({ current: async () => subscription, register: async () => Promise.reject(new ApiError(429, 'RATE_LIMITED')), unregister, offIntent });
    const [answer] = await run({ kind: 'probe' }, given);

    expect(answer === undefined ? undefined : transition({ kind: 'renewing', endpoint: JSON_A.endpoint, request: 'started' }, answer)).toEqual({ kind: 'on', endpoint: JSON_A.endpoint });
    expect([subscription.unsubscribe.mock.calls, unregister.mock.calls, offIntent.write.mock.calls]).toEqual([[], [], []]);
  });
});

describe('reconcile order', () => {
  it('waits for the server delete before dropping the browser subscription', async () => {
    let finishDelete: () => void = () => undefined;
    const unregister = vi.fn<PushDeps['unregister']>(
      async () =>
        new Promise<void>((resolve) => {
          finishDelete = resolve;
        }),
    );
    const subscription = browserSubscription();
    const given = deps({ subscribe: async () => subscription, register: async () => Promise.reject(new TypeError('network')), unregister });
    const seen: PushEvent[] = [];
    const done = runPushEffect(given, { kind: 'subscribe' }, (event) => seen.push(event));
    await vi.waitFor(() => expect(unregister).toHaveBeenCalledOnce());
    await Promise.resolve();
    expect(subscription.unsubscribe).not.toHaveBeenCalled();
    finishDelete();
    await done;
    expect(subscription.unsubscribe).toHaveBeenCalledOnce();
  });

  it('calls no delete on a probe with nothing pending', async () => {
    const unregister = vi.fn<PushDeps['unregister']>(async () => undefined);
    await run({ kind: 'probe' }, deps({ unregister }));
    expect(unregister).not.toHaveBeenCalled();
  });
});
