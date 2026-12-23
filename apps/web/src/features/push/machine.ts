// The notification button (docs/superpowers/specs/2026-12-20-pwa-webpush-design.md §9; specs/push-subscription.qnt).
// run.ts does the browser and server steps inside each effect and answers with an event.

type Request = 'requested' | 'started';

/** Why a subscribe or unsubscribe did not go through. `denied` (permission refused) has its own state. */
export type PushFailure = 'denied' | 'taken' | 'limit' | 'unavailable' | 'failed';

/** `unsynced`: the browser is subscribed but re-registering it failed, so whether the server still pushes is unknown. */
export type ProbeResult =
  | { readonly kind: 'unsupported' }
  | { readonly kind: 'needsInstall' }
  | { readonly kind: 'denied' }
  | { readonly kind: 'ready'; readonly endpoint: string | null }
  | { readonly kind: 'unsynced'; readonly endpoint: string };

/**
 * `kept`: notifications are off on the server, but the browser could not drop its own subscription.
 * `unsynced`: the probe could not re-register this browser; the server may still push, and a press turns it off.
 */
export type FailedReason = Exclude<PushFailure, 'denied'> | 'kept' | 'unsynced';

export type PushState =
  | { readonly kind: 'idle' }
  | { readonly kind: 'checking'; readonly request: Request }
  | { readonly kind: 'unsupported' }
  | { readonly kind: 'needsInstall' }
  | { readonly kind: 'denied' }
  | { readonly kind: 'off' }
  | { readonly kind: 'subscribing'; readonly request: Request }
  | { readonly kind: 'on'; readonly endpoint: string }
  /** On, and registering again to keep the server's 30-day lease. */
  | { readonly kind: 'renewing'; readonly endpoint: string; readonly request: Request }
  | { readonly kind: 'unsubscribing'; readonly endpoint: string; readonly request: Request }
  | { readonly kind: 'failed'; readonly from: { readonly kind: 'off' } | { readonly kind: 'on'; readonly endpoint: string }; readonly reason: FailedReason };

export type PushEvent =
  | { readonly kind: 'mounted' }
  | { readonly kind: 'shown' }
  | { readonly kind: 'issued' }
  | { readonly kind: 'pressed' }
  | { readonly kind: 'probed'; readonly result: ProbeResult }
  | { readonly kind: 'subscribed'; readonly endpoint: string }
  | { readonly kind: 'subscribeFailed'; readonly reason: PushFailure }
  | { readonly kind: 'unsubscribed' }
  | { readonly kind: 'unsubscribeFailed' }
  | { readonly kind: 'unsubscribeKept' };

export type PushEffect = { readonly kind: 'probe' } | { readonly kind: 'subscribe' } | { readonly kind: 'unsubscribe'; readonly endpoint: string };

export const initialPush: PushState = { kind: 'idle' };

const probed = (result: ProbeResult): PushState => {
  switch (result.kind) {
    case 'unsupported':
    case 'needsInstall':
    case 'denied':
      return { kind: result.kind };
    case 'ready':
      return result.endpoint === null ? { kind: 'off' } : { kind: 'on', endpoint: result.endpoint };
    case 'unsynced':
      return { kind: 'failed', from: { kind: 'on', endpoint: result.endpoint }, reason: 'unsynced' };
    default: {
      const _exhaustive: never = result;
      return _exhaustive;
    }
  }
};

// oxlint-disable-next-line complexity -- one case label per event kind; two of them change the state
const fromChecking = (state: Extract<PushState, { kind: 'checking' }>, event: PushEvent): PushState => {
  switch (event.kind) {
    case 'issued':
      return { ...state, request: 'started' };
    case 'probed':
      return probed(event.result);
    case 'mounted':
    case 'shown':
    case 'pressed':
    case 'subscribed':
    case 'subscribeFailed':
    case 'unsubscribed':
    case 'unsubscribeFailed':
    case 'unsubscribeKept':
      return state;
    default: {
      const _exhaustive: never = event;
      return _exhaustive;
    }
  }
};

// oxlint-disable-next-line complexity -- one case label per event kind; three of them change the state
const fromSubscribing = (state: Extract<PushState, { kind: 'subscribing' }>, event: PushEvent): PushState => {
  switch (event.kind) {
    case 'issued':
      return { ...state, request: 'started' };
    case 'subscribed':
      return { kind: 'on', endpoint: event.endpoint };
    case 'subscribeFailed':
      return event.reason === 'denied' ? { kind: 'denied' } : { kind: 'failed', from: { kind: 'off' }, reason: event.reason };
    case 'mounted':
    case 'shown':
    case 'pressed':
    case 'probed':
    case 'unsubscribed':
    case 'unsubscribeFailed':
    case 'unsubscribeKept':
      return state;
    default: {
      const _exhaustive: never = event;
      return _exhaustive;
    }
  }
};

// oxlint-disable-next-line complexity -- one case label per event kind; four of them change the state
const fromUnsubscribing = (state: Extract<PushState, { kind: 'unsubscribing' }>, event: PushEvent): PushState => {
  switch (event.kind) {
    case 'issued':
      return { ...state, request: 'started' };
    case 'unsubscribed':
      return { kind: 'off' };
    case 'unsubscribeFailed':
      return { kind: 'failed', from: { kind: 'on', endpoint: state.endpoint }, reason: 'failed' };
    case 'unsubscribeKept':
      return { kind: 'failed', from: { kind: 'off' }, reason: 'kept' };
    case 'mounted':
    case 'shown':
    case 'pressed':
    case 'probed':
    case 'subscribed':
    case 'subscribeFailed':
      return state;
    default: {
      const _exhaustive: never = event;
      return _exhaustive;
    }
  }
};

/** A press starts the opposite of the settled state; a failed state retries what failed. */
const onPress = (state: PushState, next: PushState, event: PushEvent): PushState => (event.kind === 'pressed' ? next : state);

/** A press waits for the answer, so a register can never land after the delete of an unsubscribe. */
const fromRenewing = (state: Extract<PushState, { kind: 'renewing' }>, event: PushEvent): PushState => {
  if (event.kind === 'issued') return { ...state, request: 'started' };
  if (event.kind !== 'probed') return state;
  return event.result.kind === 'unsynced' ? { kind: 'on', endpoint: state.endpoint } : probed(event.result);
};

const fromOn = (state: Extract<PushState, { kind: 'on' }>, event: PushEvent): PushState => {
  if (event.kind === 'shown') return { kind: 'renewing', endpoint: state.endpoint, request: 'requested' };
  return onPress(state, { kind: 'unsubscribing', endpoint: state.endpoint, request: 'requested' }, event);
};

// oxlint-disable-next-line complexity -- one case label per state kind, routed to per-state handlers
export const transition = (state: PushState, event: PushEvent): PushState => {
  switch (state.kind) {
    case 'idle':
      return event.kind === 'mounted' ? { kind: 'checking', request: 'requested' } : state;
    case 'checking':
      return fromChecking(state, event);
    case 'unsupported':
    case 'needsInstall':
    case 'denied':
      return state;
    case 'off':
      return onPress(state, { kind: 'subscribing', request: 'requested' }, event);
    case 'subscribing':
      return fromSubscribing(state, event);
    case 'on':
      return fromOn(state, event);
    case 'renewing':
      return fromRenewing(state, event);
    case 'unsubscribing':
      return fromUnsubscribing(state, event);
    case 'failed':
      return onPress(state, state.from.kind === 'off' ? { kind: 'subscribing', request: 'requested' } : { kind: 'unsubscribing', endpoint: state.from.endpoint, request: 'requested' }, event);
    default: {
      const _exhaustive: never = state;
      return _exhaustive;
    }
  }
};

// oxlint-disable-next-line complexity -- one case label per state kind; only the four request states have effects
export const fx = (state: PushState): readonly PushEffect[] => {
  switch (state.kind) {
    case 'checking':
    case 'renewing':
      return state.request === 'requested' ? [{ kind: 'probe' }] : [];
    case 'subscribing':
      return state.request === 'requested' ? [{ kind: 'subscribe' }] : [];
    case 'unsubscribing':
      return state.request === 'requested' ? [{ kind: 'unsubscribe', endpoint: state.endpoint }] : [];
    case 'idle':
    case 'unsupported':
    case 'needsInstall':
    case 'denied':
    case 'off':
    case 'on':
    case 'failed':
      return [];
    default: {
      const _exhaustive: never = state;
      return _exhaustive;
    }
  }
};
