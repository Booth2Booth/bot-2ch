import { ApiError } from '../api/client';
import type { PushSubscriptionJSON } from '../api/client';
import { createDriver } from '../automaton/driver';
import type { Driver } from '../automaton/driver';
import { fx, initialPush, transition } from './machine';
import type { PushEffect, PushEvent, PushFailure, PushState } from './machine';

// The steps inside each effect of machine.ts (specs/push-subscription.qnt). Browser and API calls are injected;
// every outcome goes back as one event, so these never reject.

export type BrowserSubscription = {
  readonly endpoint: string;
  readonly toJSON: () => PushSubscriptionJSON;
  readonly unsubscribe: () => Promise<boolean>;
};

export type PushDeps = {
  /** needsInstall: iOS / iPadOS Safari outside an installed PWA, where Web Push is not offered. */
  readonly support: () => 'ok' | 'unsupported' | 'needsInstall';
  readonly permission: () => NotificationPermission;
  readonly requestPermission: () => Promise<NotificationPermission>;
  readonly current: () => Promise<BrowserSubscription | null>;
  readonly subscribe: (publicKey: string) => Promise<BrowserSubscription>;
  readonly fetchKey: () => Promise<string>;
  readonly register: (subscription: PushSubscriptionJSON) => Promise<void>;
  readonly unregister: (endpoint: string) => Promise<void>;
};

type Dispatch = (event: PushEvent) => void;

/** Only the server's own answers name a cause; anything else (network, the browser) is a plain failure. */
const failureOf = (error: unknown): Exclude<PushFailure, 'denied'> => {
  if (!(error instanceof ApiError)) return 'failed';
  switch (error.code) {
    case 'PUSH_ENDPOINT_TAKEN':
      return 'taken';
    case 'PUSH_SUBSCRIPTION_LIMIT':
      return 'limit';
    case 'PUSH_UNAVAILABLE':
      return 'unavailable';
    default:
      return 'failed';
  }
};

/** The server re-learns an existing browser subscription (it may have dropped it after failures). */
const resync = async (deps: PushDeps, subscription: BrowserSubscription): Promise<string | null> => {
  try {
    await deps.register(subscription.toJSON());
    return subscription.endpoint;
  } catch {
    return null;
  }
};

const currentEndpoint = async (deps: PushDeps): Promise<string | null> => {
  try {
    const existing = await deps.current();
    return existing === null ? null : await resync(deps, existing);
  } catch {
    return null;
  }
};

const probe = async (deps: PushDeps, dispatch: Dispatch): Promise<void> => {
  const support = deps.support();
  if (support !== 'ok') return dispatch({ kind: 'probed', result: { kind: support } });
  if (deps.permission() === 'denied') return dispatch({ kind: 'probed', result: { kind: 'denied' } });
  return dispatch({ kind: 'probed', result: { kind: 'ready', endpoint: await currentEndpoint(deps) } });
};

/** Registering failed: drop the browser subscription too, so no half-subscribed browser is left. */
const register = async (deps: PushDeps, subscription: BrowserSubscription, dispatch: Dispatch): Promise<void> => {
  try {
    await deps.register(subscription.toJSON());
    return dispatch({ kind: 'subscribed', endpoint: subscription.endpoint });
  } catch (error) {
    await subscription.unsubscribe();
    return dispatch({ kind: 'subscribeFailed', reason: failureOf(error) });
  }
};

/** null once granted; otherwise why not (a dismissed or broken prompt is a plain failure). */
const refusal = async (deps: PushDeps): Promise<'denied' | 'failed' | null> => {
  try {
    const answer = await deps.requestPermission();
    if (answer === 'granted') return null;
    return answer === 'denied' ? 'denied' : 'failed';
  } catch {
    return 'failed';
  }
};

const subscribe = async (deps: PushDeps, dispatch: Dispatch): Promise<void> => {
  const refused = await refusal(deps);
  if (refused !== null) return dispatch({ kind: 'subscribeFailed', reason: refused });
  try {
    const subscription = await deps.subscribe(await deps.fetchKey());
    return register(deps, subscription, dispatch);
  } catch (error) {
    return dispatch({ kind: 'subscribeFailed', reason: failureOf(error) });
  }
};

const unsubscribe = async (deps: PushDeps, endpoint: string, dispatch: Dispatch): Promise<void> => {
  try {
    await deps.unregister(endpoint);
  } catch {
    return dispatch({ kind: 'unsubscribeFailed' });
  }
  try {
    await (await deps.current())?.unsubscribe();
  } catch {
    // The server row is gone, so nothing is pushed even if the browser keeps its subscription.
  }
  return dispatch({ kind: 'unsubscribed' });
};

export const runPushEffect = async (deps: PushDeps, effect: PushEffect, dispatch: Dispatch): Promise<void> => {
  switch (effect.kind) {
    case 'probe':
      return probe(deps, dispatch);
    case 'subscribe':
      return subscribe(deps, dispatch);
    case 'unsubscribe':
      return unsubscribe(deps, effect.endpoint, dispatch);
    default: {
      const _exhaustive: never = effect;
      return _exhaustive;
    }
  }
};

const ISSUED: PushEvent = { kind: 'issued' };

/** The browser deps are made on the first effect: the server render creates the driver but never runs one. */
export const createPushDriver = (makeDeps: () => PushDeps): Driver<PushState, PushEvent> => {
  let deps: PushDeps | undefined;
  const depsOnce = (): PushDeps => {
    deps ??= makeDeps();
    return deps;
  };
  return createDriver<PushState, PushEvent, PushEffect>(initialPush, {
    transition,
    fx,
    issued: ISSUED,
    run: (effect, dispatch) => {
      void runPushEffect(depsOnce(), effect, dispatch);
    },
  });
};
