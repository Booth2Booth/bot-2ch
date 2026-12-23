import { describe, expect, it } from 'vitest';
import { fx, initialPush, transition } from './machine';
import type { PushEvent, PushState } from './machine';

const ISSUED: PushEvent = { kind: 'issued' };
const PRESSED: PushEvent = { kind: 'pressed' };
const MOUNTED: PushEvent = { kind: 'mounted' };

const states: Record<string, PushState> = {
  idle: { kind: 'idle' },
  checkingRequested: { kind: 'checking', request: 'requested' },
  checkingStarted: { kind: 'checking', request: 'started' },
  unsupported: { kind: 'unsupported' },
  needsInstall: { kind: 'needsInstall' },
  denied: { kind: 'denied' },
  off: { kind: 'off' },
  subscribingRequested: { kind: 'subscribing', request: 'requested' },
  subscribingStarted: { kind: 'subscribing', request: 'started' },
  on: { kind: 'on', endpoint: 'E' },
  renewingRequested: { kind: 'renewing', endpoint: 'E', request: 'requested' },
  renewingStarted: { kind: 'renewing', endpoint: 'E', request: 'started' },
  unsubscribingRequested: { kind: 'unsubscribing', endpoint: 'E', request: 'requested' },
  unsubscribingStarted: { kind: 'unsubscribing', endpoint: 'E', request: 'started' },
  failedOff: { kind: 'failed', from: { kind: 'off' }, reason: 'taken' },
  failedOn: { kind: 'failed', from: { kind: 'on', endpoint: 'E' }, reason: 'failed' },
  failedKept: { kind: 'failed', from: { kind: 'off' }, reason: 'kept' },
  failedUnsynced: { kind: 'failed', from: { kind: 'on', endpoint: 'E' }, reason: 'unsynced' },
};

const events: Record<string, PushEvent> = {
  mounted: MOUNTED,
  shown: { kind: 'shown' },
  issued: ISSUED,
  pressed: PRESSED,
  probedUnsupported: { kind: 'probed', result: { kind: 'unsupported' } },
  probedNeedsInstall: { kind: 'probed', result: { kind: 'needsInstall' } },
  probedDenied: { kind: 'probed', result: { kind: 'denied' } },
  probedOff: { kind: 'probed', result: { kind: 'ready', endpoint: null } },
  probedOn: { kind: 'probed', result: { kind: 'ready', endpoint: 'E' } },
  probedUnsynced: { kind: 'probed', result: { kind: 'unsynced', endpoint: 'E' } },
  subscribed: { kind: 'subscribed', endpoint: 'E2' },
  subscribeDenied: { kind: 'subscribeFailed', reason: 'denied' },
  subscribeTaken: { kind: 'subscribeFailed', reason: 'taken' },
  unsubscribed: { kind: 'unsubscribed' },
  unsubscribeFailed: { kind: 'unsubscribeFailed' },
  unsubscribeKept: { kind: 'unsubscribeKept' },
};

// Every (state, event) pair: the ones not listed keep the state.
const changes: Record<string, Record<string, PushState>> = {
  idle: { mounted: states.checkingRequested as PushState },
  checkingRequested: {
    issued: states.checkingStarted as PushState,
    probedUnsupported: states.unsupported as PushState,
    probedNeedsInstall: states.needsInstall as PushState,
    probedDenied: states.denied as PushState,
    probedOff: states.off as PushState,
    probedOn: states.on as PushState,
    probedUnsynced: states.failedUnsynced as PushState,
  },
  checkingStarted: {
    probedUnsupported: states.unsupported as PushState,
    probedNeedsInstall: states.needsInstall as PushState,
    probedDenied: states.denied as PushState,
    probedOff: states.off as PushState,
    probedOn: states.on as PushState,
    probedUnsynced: states.failedUnsynced as PushState,
  },
  off: { pressed: states.subscribingRequested as PushState },
  subscribingRequested: {
    issued: states.subscribingStarted as PushState,
    subscribed: { kind: 'on', endpoint: 'E2' },
    subscribeDenied: states.denied as PushState,
    subscribeTaken: { kind: 'failed', from: { kind: 'off' }, reason: 'taken' },
  },
  subscribingStarted: { subscribed: { kind: 'on', endpoint: 'E2' }, subscribeDenied: states.denied as PushState, subscribeTaken: { kind: 'failed', from: { kind: 'off' }, reason: 'taken' } },
  on: { pressed: states.unsubscribingRequested as PushState, shown: states.renewingRequested as PushState },
  // A renewal that got no answer (offline on wake) is no news: the bell stays on, and the next one tries again.
  renewingRequested: {
    issued: states.renewingStarted as PushState,
    probedUnsupported: states.unsupported as PushState,
    probedNeedsInstall: states.needsInstall as PushState,
    probedDenied: states.denied as PushState,
    probedOff: states.off as PushState,
    probedOn: states.on as PushState,
    probedUnsynced: states.on as PushState,
  },
  renewingStarted: {
    probedUnsupported: states.unsupported as PushState,
    probedNeedsInstall: states.needsInstall as PushState,
    probedDenied: states.denied as PushState,
    probedOff: states.off as PushState,
    probedOn: states.on as PushState,
    probedUnsynced: states.on as PushState,
  },
  unsubscribingRequested: {
    issued: states.unsubscribingStarted as PushState,
    unsubscribed: states.off as PushState,
    unsubscribeFailed: states.failedOn as PushState,
    unsubscribeKept: states.failedKept as PushState,
  },
  unsubscribingStarted: { unsubscribed: states.off as PushState, unsubscribeFailed: states.failedOn as PushState, unsubscribeKept: states.failedKept as PushState },
  failedOff: { pressed: states.subscribingRequested as PushState },
  failedKept: { pressed: states.subscribingRequested as PushState },
  failedUnsynced: { pressed: states.unsubscribingRequested as PushState },
  failedOn: { pressed: states.unsubscribingRequested as PushState },
};

const table = Object.entries(states).flatMap(([stateName, state]) =>
  Object.entries(events).map(([eventName, event]) => ({ stateName, eventName, state, event, expected: changes[stateName]?.[eventName] ?? state })),
);

describe('transition', () => {
  it.each(table)('$stateName + $eventName', ({ state, event, expected }) => {
    expect(transition(state, event)).toEqual(expected);
  });

  it('starts idle, so the server render shows nothing', () => {
    expect(initialPush).toEqual({ kind: 'idle' });
  });
});

describe('fx', () => {
  it.each([
    ['checkingRequested', [{ kind: 'probe' }]],
    ['renewingRequested', [{ kind: 'probe' }]],
    ['renewingStarted', []],
    ['subscribingRequested', [{ kind: 'subscribe' }]],
    ['unsubscribingRequested', [{ kind: 'unsubscribe', endpoint: 'E' }]],
    ['idle', []],
    ['checkingStarted', []],
    ['unsupported', []],
    ['needsInstall', []],
    ['denied', []],
    ['off', []],
    ['subscribingStarted', []],
    ['on', []],
    ['unsubscribingStarted', []],
    ['failedOff', []],
    ['failedOn', []],
    ['failedKept', []],
    ['failedUnsynced', []],
  ] as const)('%s', (name, effects) => {
    expect(fx(states[name] as PushState)).toEqual(effects);
  });
});
