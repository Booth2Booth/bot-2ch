import { describe, expect, it } from 'vitest';
import { type ShareControlEvent, type ShareControlState, fx, initialShareControl, transition, shareControlFrom } from './machine';

const url = 'https://share.example/s/token';
const other = 'https://share.example/s/other';

const idle: ShareControlState = { kind: 'idle' };
const loading: ShareControlState = { kind: 'loading', request: 'requested' };
const loadSent: ShareControlState = { kind: 'loading', request: 'sent' };
const unavailable: ShareControlState = { kind: 'unavailable' };
const unshared: ShareControlState = { kind: 'private' };
const publishing: ShareControlState = { kind: 'publishing', request: 'requested' };
const publishSent: ShareControlState = { kind: 'publishing', request: 'sent' };
const shared: ShareControlState = { kind: 'public', url, copy: 'settled' };
const copying: ShareControlState = { kind: 'public', url, copy: 'waiting' };
const copied: ShareControlState = { kind: 'public', url, copy: 'copied' };
const copyFailed: ShareControlState = { kind: 'public', url, copy: 'failed' };
const confirming: ShareControlState = { kind: 'confirming', url };
const revoking: ShareControlState = { kind: 'revoking', url, request: 'requested' };
const revokeSent: ShareControlState = { kind: 'revoking', url, request: 'sent' };
const refreshing: ShareControlState = { kind: 'refreshing', request: 'requested' };
const refreshSent: ShareControlState = { kind: 'refreshing', request: 'sent' };
const publishFailed: ShareControlState = { kind: 'failed', retry: { kind: 'publish' } };
const revokeFailed: ShareControlState = { kind: 'failed', retry: { kind: 'revoke', url } };
const unknown: ShareControlState = { kind: 'unknown' };

const STATES: readonly (readonly [string, ShareControlState])[] = [
  ['idle', idle],
  ['loading requested', loading],
  ['loading sent', loadSent],
  ['unavailable', unavailable],
  ['private', unshared],
  ['publishing requested', publishing],
  ['publishing sent', publishSent],
  ['public', shared],
  ['public copying', copying],
  ['public copied', copied],
  ['public copy failed', copyFailed],
  ['confirming', confirming],
  ['revoking requested', revoking],
  ['revoking sent', revokeSent],
  ['refreshing requested', refreshing],
  ['refreshing sent', refreshSent],
  ['failed publish', publishFailed],
  ['failed revoke', revokeFailed],
  ['unknown', unknown],
];

const EVENTS: readonly (readonly [string, ShareControlEvent])[] = [
  ['mounted', { kind: 'mounted' }],
  ['issued', { kind: 'issued' }],
  ['focused', { kind: 'focused' }],
  ['loaded private', { kind: 'answered', answer: { kind: 'loaded', url: null } }],
  ['loaded public', { kind: 'answered', answer: { kind: 'loaded', url: other } }],
  ['loadFailed unavailable', { kind: 'answered', answer: { kind: 'loadFailed', failure: 'unavailable' } }],
  ['loadFailed failed', { kind: 'answered', answer: { kind: 'loadFailed', failure: 'failed' } }],
  ['published', { kind: 'answered', answer: { kind: 'published', url: other } }],
  ['revoked', { kind: 'answered', answer: { kind: 'revoked' } }],
  ['rejected unavailable', { kind: 'answered', answer: { kind: 'rejected', failure: 'unavailable' } }],
  ['rejected failed', { kind: 'answered', answer: { kind: 'rejected', failure: 'failed' } }],
  ['copied', { kind: 'copied', url, outcome: 'copied' }],
  ['copy failed', { kind: 'copied', url, outcome: 'failed' }],
  ['copied another URL', { kind: 'copied', url: other, outcome: 'copied' }],
  ['publishPressed', { kind: 'pressed', button: 'publish' }],
  ['revokePressed', { kind: 'pressed', button: 'revoke' }],
  ['confirmed', { kind: 'pressed', button: 'confirm' }],
  ['cancelled', { kind: 'pressed', button: 'cancel' }],
];

/** Every (state, event) that moves; any pair not listed keeps the state as it is. */
const MOVES: Readonly<Record<string, ShareControlState>> = {
  'idle + mounted': loading,

  'loading requested + issued': loadSent,
  'loading requested + loaded private': unshared,
  'loading requested + loaded public': { kind: 'public', url: other, copy: 'settled' },
  'loading requested + loadFailed unavailable': unavailable,
  'loading requested + loadFailed failed': unknown,
  'loading sent + loaded private': unshared,
  'loading sent + loaded public': { kind: 'public', url: other, copy: 'settled' },
  'loading sent + loadFailed unavailable': unavailable,
  'loading sent + loadFailed failed': unknown,

  'unknown + focused': loading,

  'private + publishPressed': publishing,

  'publishing requested + issued': publishSent,
  'publishing requested + published': { kind: 'public', url: other, copy: 'waiting' },
  'publishing requested + rejected unavailable': unavailable,
  'publishing requested + rejected failed': publishFailed,
  'publishing sent + published': { kind: 'public', url: other, copy: 'waiting' },
  'publishing sent + rejected unavailable': unavailable,
  'publishing sent + rejected failed': publishFailed,

  'public + revokePressed': confirming,

  // Only the write of the URL on the page moves it; the dialog opened before that drops the notice.
  'public copying + copied': copied,
  'public copying + copy failed': copyFailed,
  'public copying + revokePressed': confirming,
  'public copied + issued': shared,
  'public copied + revokePressed': confirming,
  'public copy failed + issued': shared,
  'public copy failed + revokePressed': confirming,

  'confirming + cancelled': shared,
  'confirming + confirmed': revoking,

  'revoking requested + issued': revokeSent,
  'revoking requested + revoked': refreshing,
  'revoking requested + rejected unavailable': unavailable,
  'revoking requested + rejected failed': revokeFailed,
  'revoking sent + revoked': refreshing,
  'revoking sent + rejected unavailable': unavailable,
  'revoking sent + rejected failed': revokeFailed,

  // Another reader may have published the thread again since: the read after a revoke says what it has now.
  'refreshing requested + issued': refreshSent,
  'refreshing requested + loaded private': unshared,
  'refreshing requested + loaded public': { kind: 'public', url: other, copy: 'settled' },
  'refreshing requested + loadFailed unavailable': unavailable,
  'refreshing requested + loadFailed failed': unknown,
  'refreshing sent + loaded private': unshared,
  'refreshing sent + loaded public': { kind: 'public', url: other, copy: 'settled' },
  'refreshing sent + loadFailed unavailable': unavailable,
  'refreshing sent + loadFailed failed': unknown,

  'failed publish + publishPressed': publishing,

  'failed revoke + confirmed': revoking,
  'failed revoke + cancelled': shared,
};

const TABLE = STATES.flatMap(([stateName, state]) =>
  EVENTS.map(([eventName, event]) => {
    const name = `${stateName} + ${eventName}`;
    return [name, state, event, MOVES[name]] as const;
  }),
);

describe('initialShareControl', () => {
  it('starts idle: nothing is read before the page hydrates', () => {
    expect(initialShareControl).toEqual(idle);
  });
});

describe('transition', () => {
  it('lists only pairs that exist', () => {
    const names = new Set(TABLE.map(([name]) => name));
    expect(Object.keys(MOVES).filter((name) => !names.has(name))).toEqual([]);
  });

  it.each(TABLE.filter(([, , , expected]) => expected !== undefined))('%s', (_name, state, event, expected) => {
    expect(transition(state, event)).toEqual(expected);
  });

  // An ignored event returns the very same state, so the driver's subscribers see no change.
  it.each(TABLE.filter(([, , , expected]) => expected === undefined))('%s: ignored', (_name, state, event) => {
    expect(transition(state, event)).toBe(state);
  });
});

describe('fx', () => {
  it.each<[string, ShareControlState, readonly unknown[]]>([
    ['idle', idle, []],
    ['loading requested: read the share', loading, [{ kind: 'load' }]],
    ['loading sent', loadSent, []],
    ['unavailable', unavailable, []],
    ['private', unshared, []],
    ['publishing requested: publish', publishing, [{ kind: 'publish' }]],
    ['publishing sent', publishSent, []],
    ['public', shared, []],
    ['public copying: nothing to say yet', copying, []],
    ['public copied: say so once', copied, [{ kind: 'report', outcome: 'copied' }]],
    ['public copy failed: say so once', copyFailed, [{ kind: 'report', outcome: 'failed' }]],
    ['confirming', confirming, []],
    ['revoking requested: revoke the link shown', revoking, [{ kind: 'revoke', url }]],
    ['revoking sent', revokeSent, []],
    ['refreshing requested: read the share again', refreshing, [{ kind: 'load' }]],
    ['refreshing sent', refreshSent, []],
    ['failed publish', publishFailed, []],
    ['failed revoke', revokeFailed, []],
    ['unknown', unknown, []],
  ])('%s', (_name, state, expected) => {
    expect(fx(state)).toEqual(expected);
  });
});

describe('shareControlFrom', () => {
  it.each([null, 'https://share.example/s/t'])('starts where its own read of %s would have ended', (url) => {
    const read = transition({ kind: 'loading', request: 'sent' }, { kind: 'answered', answer: { kind: 'loaded', url } });

    expect(shareControlFrom(url)).toEqual(read);
    expect(shareControlFrom(url).kind).toBe(url === null ? 'private' : 'public');
  });
});
