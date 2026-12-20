import { describe, expect, it } from 'vitest';

import type { ToolError } from './mcp.ts';
import { driveCall, fx, transition, type CallEffect, type CallEvent, type CallState } from './portal-call.ts';
import { err, ok, type Result } from './result.ts';

const answered: Result<unknown, ToolError> = ok({ no: 1 });
const failed: Result<unknown, ToolError> = err({ kind: 'network', message: 'reset' });
const notLoggedIn: CallState = { kind: 'done', result: err({ kind: 'unauthorized', reason: 'notLoggedIn' }) };
const missing404: CallState = { kind: 'done', result: err({ kind: 'http', status: 404 }) };

const s = {
  needToken: { kind: 'needToken' },
  needSession: { kind: 'needSession', token: 't1', renewed: false, reopened: false },
  needSessionRenewed: { kind: 'needSession', token: 't1', renewed: true, reopened: false },
  needSessionReopened: { kind: 'needSession', token: 't1', renewed: false, reopened: true },
  calling: { kind: 'calling', token: 't1', sessionID: 's1', renewed: false, reopened: false },
  callingRenewed: { kind: 'calling', token: 't1', sessionID: 's1', renewed: true, reopened: false },
  callingReopened: { kind: 'calling', token: 't1', sessionID: 's1', renewed: false, reopened: true },
  renewingNoSession: { kind: 'renewing', rejected: 't1', sessionID: null, reopened: false },
  renewingNoSessionReopened: { kind: 'renewing', rejected: 't1', sessionID: null, reopened: true },
  renewingWithSession: { kind: 'renewing', rejected: 't1', sessionID: 's1', reopened: false },
  renewingWithSessionReopened: { kind: 'renewing', rejected: 't1', sessionID: 's1', reopened: true },
  done: { kind: 'done', result: answered },
} as const satisfies Record<string, CallState>;

const e = {
  token: { kind: 'token', token: 't2', refreshed: false },
  tokenRefreshed: { kind: 'token', token: 't2', refreshed: true },
  notLoggedIn: { kind: 'notLoggedIn' },
  refreshFailed: { kind: 'refreshFailed' },
  session: { kind: 'session', sessionID: 's2' },
  answered: { kind: 'answered', result: answered },
  failed: { kind: 'answered', result: failed },
  unauthorizedAnswer: { kind: 'unauthorizedAnswer' },
  sessionMissing: { kind: 'sessionMissing' },
} as const satisfies Record<string, CallEvent>;

const refreshUnfinished: CallState = { kind: 'done', result: err({ kind: 'network', message: 'the token refresh did not finish' }) };
const unexpected = (event: CallEvent['kind'], state: CallState['kind']): CallState => ({ kind: 'done', result: err({ kind: 'protocol', message: `unexpected ${event} while ${state}` }) });

type Row = readonly [state: keyof typeof s, event: keyof typeof e, next: CallState];

const rows: readonly Row[] = [
  ['needToken', 'token', { kind: 'needSession', token: 't2', renewed: false, reopened: false }],
  ['needToken', 'tokenRefreshed', { kind: 'needSession', token: 't2', renewed: true, reopened: false }],
  ['needToken', 'notLoggedIn', notLoggedIn],
  ['needToken', 'refreshFailed', refreshUnfinished],
  ['needToken', 'session', unexpected('session', 'needToken')],
  ['needToken', 'answered', unexpected('answered', 'needToken')],
  ['needToken', 'unauthorizedAnswer', unexpected('unauthorizedAnswer', 'needToken')],
  ['needToken', 'sessionMissing', unexpected('sessionMissing', 'needToken')],

  ['needSession', 'token', unexpected('token', 'needSession')],
  ['needSession', 'notLoggedIn', unexpected('notLoggedIn', 'needSession')],
  ['needSession', 'refreshFailed', unexpected('refreshFailed', 'needSession')],
  ['needSession', 'session', { kind: 'calling', token: 't1', sessionID: 's2', renewed: false, reopened: false }],
  ['needSessionRenewed', 'session', { kind: 'calling', token: 't1', sessionID: 's2', renewed: true, reopened: false }],
  ['needSessionReopened', 'session', { kind: 'calling', token: 't1', sessionID: 's2', renewed: false, reopened: true }],
  ['needSession', 'failed', { kind: 'done', result: failed }],
  ['needSession', 'unauthorizedAnswer', s.renewingNoSession],
  ['needSessionReopened', 'unauthorizedAnswer', s.renewingNoSessionReopened],
  ['needSessionRenewed', 'unauthorizedAnswer', notLoggedIn],
  ['needSession', 'sessionMissing', unexpected('sessionMissing', 'needSession')],

  ['calling', 'token', unexpected('token', 'calling')],
  ['calling', 'notLoggedIn', unexpected('notLoggedIn', 'calling')],
  ['calling', 'refreshFailed', unexpected('refreshFailed', 'calling')],
  ['calling', 'session', unexpected('session', 'calling')],
  ['calling', 'answered', { kind: 'done', result: answered }],
  ['calling', 'failed', { kind: 'done', result: failed }],
  ['calling', 'unauthorizedAnswer', s.renewingWithSession],
  ['callingReopened', 'unauthorizedAnswer', s.renewingWithSessionReopened],
  ['callingRenewed', 'unauthorizedAnswer', notLoggedIn],
  ['calling', 'sessionMissing', s.needSessionReopened],
  ['callingRenewed', 'sessionMissing', { kind: 'needSession', token: 't1', renewed: true, reopened: true }],
  ['callingReopened', 'sessionMissing', missing404],

  ['renewingNoSession', 'token', { kind: 'needSession', token: 't2', renewed: true, reopened: false }],
  ['renewingNoSession', 'tokenRefreshed', { kind: 'needSession', token: 't2', renewed: true, reopened: false }],
  ['renewingNoSessionReopened', 'token', { kind: 'needSession', token: 't2', renewed: true, reopened: true }],
  ['renewingWithSession', 'token', { kind: 'calling', token: 't2', sessionID: 's1', renewed: true, reopened: false }],
  ['renewingWithSessionReopened', 'token', { kind: 'calling', token: 't2', sessionID: 's1', renewed: true, reopened: true }],
  ['renewingWithSession', 'notLoggedIn', notLoggedIn],
  ['renewingWithSession', 'refreshFailed', refreshUnfinished],
  ['renewingWithSession', 'session', unexpected('session', 'renewing')],
  ['renewingWithSession', 'answered', unexpected('answered', 'renewing')],
  ['renewingWithSession', 'unauthorizedAnswer', unexpected('unauthorizedAnswer', 'renewing')],
  ['renewingWithSession', 'sessionMissing', unexpected('sessionMissing', 'renewing')],

  ['done', 'token', s.done],
  ['done', 'notLoggedIn', s.done],
  ['done', 'refreshFailed', s.done],
  ['done', 'session', s.done],
  ['done', 'answered', s.done],
  ['done', 'unauthorizedAnswer', s.done],
  ['done', 'sessionMissing', s.done],
];

describe('transition', () => {
  it.each(rows)('%s + %s', (state, event, next) => {
    expect(transition(s[state], e[event])).toEqual(next);
  });

  it('covers every state kind with every event kind', () => {
    const covered = new Set(rows.map(([state, event]) => `${s[state].kind}/${e[event].kind}`));
    const kinds = [...new Set(Object.values(s).map((state) => state.kind))];
    const events = [...new Set(Object.values(e).map((event) => event.kind))];
    expect(covered.size).toBe(kinds.length * events.length);
  });
});

describe('fx', () => {
  const effects: readonly (readonly [keyof typeof s, CallEffect])[] = [
    ['needToken', { kind: 'getToken' }],
    ['needSession', { kind: 'loadOrOpenSession', token: 't1' }],
    ['needSessionRenewed', { kind: 'loadOrOpenSession', token: 't1' }],
    ['needSessionReopened', { kind: 'reopenSession', token: 't1' }],
    ['calling', { kind: 'call', token: 't1', sessionID: 's1' }],
    ['renewingWithSession', { kind: 'renew', rejected: 't1' }],
    ['done', { kind: 'finish', result: answered }],
  ];

  it.each(effects)('%s', (state, effect) => {
    expect(fx(s[state])).toEqual(effect);
  });
});

describe('driveCall', () => {
  it('runs each effect in order and returns the finished result', async () => {
    let ran: readonly CallEffect[] = [];
    const script: readonly CallEvent[] = [e.token, e.session, e.unauthorizedAnswer, e.token, e.answered];
    const result = await driveCall(async (effect) => {
      const event = script[ran.length];
      ran = [...ran, effect];
      if (event === undefined) throw new Error('ran past the script');
      return event;
    });
    expect(result).toEqual(answered);
    expect(ran).toEqual([
      { kind: 'getToken' },
      { kind: 'loadOrOpenSession', token: 't2' },
      { kind: 'call', token: 't2', sessionID: 's2' },
      { kind: 'renew', rejected: 't2' },
      { kind: 'call', token: 't2', sessionID: 's2' },
    ]);
  });

  it('ends with a protocol error when an effect answers an event its state cannot take', async () => {
    const result = await driveCall(async () => e.session);
    expect(result).toEqual(err({ kind: 'protocol', message: 'unexpected session while needToken' }));
  });
});
