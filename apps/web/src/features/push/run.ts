import { ApiError } from '../api/client';
import type { PushSubscriptionJSON } from '../api/client';
import { createDriver } from '../automaton/driver';
import type { Driver } from '../automaton/driver';
import { fx, initialPush, transition } from './machine';
import type { ProbeResult, PushEffect, PushEvent, PushFailure, PushState } from './machine';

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
  /**
   * This device's persisted "off" intent (specs/push-subscription.qnt): written before a browser subscription can be
   * left without its server row, so the probe never re-registers a device the user turned off. Never throws.
   */
  readonly offIntent: { readonly read: () => boolean; readonly write: (off: boolean) => void };
  /** Server rows unanswered registers may have left, deleted by the next probe (specs/push-subscription.qnt). Never throws. */
  readonly pendingDelete: { readonly read: () => readonly string[]; readonly add: (endpoint: string) => void; readonly remove: (endpoint: string) => void };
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

/** The server refused the endpoint itself (another account's, or the cap) or a banned reader, so it holds no row of ours for it. */
const refusedByServer = (error: unknown): boolean => {
  if (error instanceof ApiError && error.code === 'PRINCIPAL_BANNED') return true;
  const failure = failureOf(error);
  return failure === 'taken' || failure === 'limit';
};

/** The server re-learns an existing browser subscription (it may have dropped it after failures). */
const resync = async (deps: PushDeps, subscription: BrowserSubscription): Promise<ProbeResult> => {
  try {
    await deps.register(subscription.toJSON());
    return { kind: 'ready', endpoint: subscription.endpoint };
  } catch (error) {
    return refusedByServer(error) ? { kind: 'ready', endpoint: null } : { kind: 'unsynced', endpoint: subscription.endpoint };
  }
};

const currentSubscription = async (deps: PushDeps): Promise<BrowserSubscription | null> => {
  try {
    return await deps.current();
  } catch {
    return null;
  }
};

/** A subscription this device turned off is left alone: only a press turns it back on. */
const readyResult = async (deps: PushDeps): Promise<ProbeResult> => {
  const existing = await currentSubscription(deps);
  if (existing === null || deps.offIntent.read()) return { kind: 'ready', endpoint: null };
  return resync(deps, existing);
};

/** Whether the call went through; a failure of any kind counts as not. */
const succeeded = async (call: () => Promise<void>): Promise<boolean> => {
  try {
    await call();
    return true;
  } catch {
    return false;
  }
};

/** Rows unanswered registers may have left go first, one by one; the first that cannot shows the button it is still there. */
const reconciled = async (deps: PushDeps, pending: readonly string[]): Promise<ProbeResult | null> => {
  const [endpoint, ...rest] = pending;
  if (endpoint === undefined) return null;
  if (!(await succeeded(async () => deps.unregister(endpoint)))) return { kind: 'unsynced', endpoint };
  deps.pendingDelete.remove(endpoint);
  return reconciled(deps, rest);
};

/** The API needs no service worker, so a device that lost Push support still deletes what it left. */
const probe = async (deps: PushDeps, dispatch: Dispatch): Promise<void> => {
  const unresolved = await reconciled(deps, deps.pendingDelete.read());
  const support = deps.support();
  if (support !== 'ok') return dispatch({ kind: 'probed', result: { kind: support } });
  if (unresolved !== null) return dispatch({ kind: 'probed', result: unresolved });
  if (deps.permission() === 'denied') return dispatch({ kind: 'probed', result: { kind: 'denied' } });
  return dispatch({ kind: 'probed', result: await readyResult(deps) });
};

/** Whether the browser dropped its subscription; a throw or `false` means it kept it. */
const dropped = async (subscription: BrowserSubscription): Promise<boolean> => {
  try {
    return await subscription.unsubscribe();
  } catch {
    return false;
  }
};

/** Only a 4xx is a definite refusal; a 5xx or no answer may follow a committed row, so the row is deleted too, or kept pending. */
const dropServerRowIfUnanswered = async (deps: PushDeps, error: unknown, endpoint: string): Promise<void> => {
  if (error instanceof ApiError && error.status < 500) return;
  if (!(await succeeded(async () => deps.unregister(endpoint)))) deps.pendingDelete.add(endpoint);
};

/** Registering failed: drop the browser subscription too; if that fails as well, fence the leftover and keep the first reason. */
const register = async (deps: PushDeps, subscription: BrowserSubscription, dispatch: Dispatch): Promise<void> => {
  try {
    await deps.register(subscription.toJSON());
  } catch (error) {
    await dropServerRowIfUnanswered(deps, error, subscription.endpoint);
    if (!(await dropped(subscription))) deps.offIntent.write(true);
    return dispatch({ kind: 'subscribeFailed', reason: failureOf(error) });
  }
  deps.offIntent.write(false);
  deps.pendingDelete.remove(subscription.endpoint);
  return dispatch({ kind: 'subscribed', endpoint: subscription.endpoint });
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

/** Whether the browser holds no subscription afterwards; one it cannot even read counts as kept. */
const browserDropped = async (deps: PushDeps): Promise<boolean> => {
  try {
    const existing = await deps.current();
    return existing === null || (await dropped(existing));
  } catch {
    return false;
  }
};

/** The server row goes first, then the intent, then the browser subscription (specs/push-subscription.qnt). */
const unsubscribe = async (deps: PushDeps, endpoint: string, dispatch: Dispatch): Promise<void> => {
  try {
    await deps.unregister(endpoint);
  } catch {
    return dispatch({ kind: 'unsubscribeFailed' });
  }
  deps.offIntent.write(true);
  deps.pendingDelete.remove(endpoint);
  return dispatch((await browserDropped(deps)) ? { kind: 'unsubscribed' } : { kind: 'unsubscribeKept' });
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
