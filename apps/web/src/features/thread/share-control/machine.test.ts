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
const confirming: ShareControlState = { kind: 'confirming', url, read: 'checked' };
const confirmingUnchecked: ShareControlState = { kind: 'confirming', url, read: 'unchecked' };
const revoking: ShareControlState = { kind: 'revoking', url, read: 'checked', request: 'requested' };
const revokeSent: ShareControlState = { kind: 'revoking', url, read: 'checked', request: 'sent' };
const revokingUnchecked: ShareControlState = { kind: 'revoking', url, read: 'unchecked', request: 'requested' };
const revokeSentUnchecked: ShareControlState = { kind: 'revoking', url, read: 'unchecked', request: 'sent' };
const refreshing: ShareControlState = { kind: 'refreshing', request: 'requested' };
const refreshSent: ShareControlState = { kind: 'refreshing', request: 'sent' };
const publishFailed: ShareControlState = { kind: 'failed', retry: { kind: 'publish' } };
const revokeFailed: ShareControlState = { kind: 'failed', retry: { kind: 'revoke', url, read: 'checked' } };
const revokeFailedUnchecked: ShareControlState = { kind: 'failed', retry: { kind: 'revoke', url, read: 'unchecked' } };
const unknown: ShareControlState = { kind: 'unknown' };
const checkingPrivate: ShareControlState = { kind: 'checking', url: null, request: 'requested' };
const checkingPrivateSent: ShareControlState = { kind: 'checking', url: null, request: 'sent' };
const checkingPrivateLost: ShareControlState = { kind: 'checking', url: null, request: 'lost' };
const checkingPublic: ShareControlState = { kind: 'checking', url, request: 'requested' };
const checkingPublicSent: ShareControlState = { kind: 'checking', url, request: 'sent' };
const checkingPublicLost: ShareControlState = { kind: 'checking', url, request: 'lost' };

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
  ['confirming unchecked', confirmingUnchecked],
  ['revoking requested', revoking],
  ['revoking sent', revokeSent],
  ['revoking unchecked requested', revokingUnchecked],
  ['revoking unchecked sent', revokeSentUnchecked],
  ['refreshing requested', refreshing],
  ['refreshing sent', refreshSent],
  ['failed publish', publishFailed],
  ['failed revoke', revokeFailed],
  ['failed revoke unchecked', revokeFailedUnchecked],
  ['unknown', unknown],
  ['checking private requested', checkingPrivate],
  ['checking private sent', checkingPrivateSent],
  ['checking private lost', checkingPrivateLost],
  ['checking public requested', checkingPublic],
  ['checking public sent', checkingPublicSent],
  ['checking public lost', checkingPublicLost],
];

const EVENTS: readonly (readonly [string, ShareControlEvent])[] = [
  ['mounted', { kind: 'mounted' }],
  ['issued', { kind: 'issued' }],
  ['focused', { kind: 'focused' }],
  ['loaded private', { kind: 'answered', answer: { kind: 'loaded', url: null } }],
  ['loaded public', { kind: 'answered', answer: { kind: 'loaded', url: other } }],
  ['loadFailed unavailable', { kind: 'answered', answer: { kind: 'loadFailed', failure: 'unavailable' } }],
  ['loadFailed failed', { kind: 'answered', answer: { kind: 'loadFailed', failure: 'failed' } }],
  ['loadFailed cancelled', { kind: 'answered', answer: { kind: 'loadFailed', failure: 'cancelled' } }],
  ['checked private', { kind: 'answered', answer: { kind: 'checked', url: null } }],
  ['checked public', { kind: 'answered', answer: { kind: 'checked', url: other } }],
  ['checkFailed unavailable', { kind: 'answered', answer: { kind: 'checkFailed', failure: 'unavailable' } }],
  ['checkFailed failed', { kind: 'answered', answer: { kind: 'checkFailed', failure: 'failed' } }],
  ['checkFailed cancelled', { kind: 'answered', answer: { kind: 'checkFailed', failure: 'cancelled' } }],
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
  'loading requested + loadFailed cancelled': loading,
  'loading sent + loaded private': unshared,
  'loading sent + loaded public': { kind: 'public', url: other, copy: 'settled' },
  'loading sent + loadFailed unavailable': unavailable,
  'loading sent + loadFailed failed': unknown,
  'loading sent + loadFailed cancelled': loading,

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
  // The link came from the cache and nothing has read it since: closing the dialog reads it.
  'confirming unchecked + cancelled': checkingPublic,
  'confirming unchecked + confirmed': revokingUnchecked,

  'revoking requested + issued': revokeSent,
  'revoking requested + revoked': refreshing,
  'revoking requested + rejected unavailable': unavailable,
  'revoking requested + rejected failed': revokeFailed,
  'revoking sent + revoked': refreshing,
  'revoking sent + rejected unavailable': unavailable,
  'revoking sent + rejected failed': revokeFailed,
  'revoking unchecked requested + issued': revokeSentUnchecked,
  'revoking unchecked requested + revoked': refreshing,
  'revoking unchecked requested + rejected unavailable': unavailable,
  'revoking unchecked requested + rejected failed': revokeFailedUnchecked,
  'revoking unchecked sent + revoked': refreshing,
  'revoking unchecked sent + rejected unavailable': unavailable,
  'revoking unchecked sent + rejected failed': revokeFailedUnchecked,

  // Another reader may have published the thread again since: the read after a revoke says what it has now.
  'refreshing requested + issued': refreshSent,
  'refreshing requested + loaded private': unshared,
  'refreshing requested + loaded public': { kind: 'public', url: other, copy: 'settled' },
  'refreshing requested + loadFailed unavailable': unavailable,
  'refreshing requested + loadFailed failed': unknown,
  'refreshing requested + loadFailed cancelled': refreshing,
  'refreshing sent + loaded private': unshared,
  'refreshing sent + loaded public': { kind: 'public', url: other, copy: 'settled' },
  'refreshing sent + loadFailed unavailable': unavailable,
  'refreshing sent + loadFailed failed': unknown,
  'refreshing sent + loadFailed cancelled': refreshing,

  'failed publish + publishPressed': publishing,

  'failed revoke + confirmed': revoking,
  'failed revoke + cancelled': shared,
  'failed revoke unchecked + confirmed': revokingUnchecked,
  'failed revoke unchecked + cancelled': checkingPublic,

  // A cached status keeps its buttons working while it is read again; a press leaves the read behind.
  // A read another control cancelled is no answer: it is sent again.
  'checking private requested + issued': checkingPrivateSent,
  'checking private requested + publishPressed': publishing,
  'checking private requested + checked private': unshared,
  'checking private requested + checked public': { kind: 'public', url: other, copy: 'settled' },
  'checking private requested + checkFailed unavailable': unavailable,
  'checking private requested + checkFailed failed': checkingPrivateLost,
  'checking private requested + checkFailed cancelled': checkingPrivate,
  'checking private sent + publishPressed': publishing,
  'checking private sent + checked private': unshared,
  'checking private sent + checked public': { kind: 'public', url: other, copy: 'settled' },
  'checking private sent + checkFailed unavailable': unavailable,
  'checking private sent + checkFailed failed': checkingPrivateLost,
  'checking private sent + checkFailed cancelled': checkingPrivate,
  'checking private lost + focused': checkingPrivate,
  'checking private lost + publishPressed': publishing,
  'checking private lost + checked private': unshared,
  'checking private lost + checked public': { kind: 'public', url: other, copy: 'settled' },
  'checking private lost + checkFailed unavailable': unavailable,
  'checking private lost + checkFailed failed': checkingPrivateLost,
  'checking private lost + checkFailed cancelled': checkingPrivate,
  'checking public requested + issued': checkingPublicSent,
  'checking public requested + revokePressed': confirmingUnchecked,
  'checking public requested + checked private': unshared,
  'checking public requested + checked public': { kind: 'public', url: other, copy: 'settled' },
  'checking public requested + checkFailed unavailable': unavailable,
  'checking public requested + checkFailed failed': checkingPublicLost,
  'checking public requested + checkFailed cancelled': checkingPublic,
  'checking public sent + revokePressed': confirmingUnchecked,
  'checking public sent + checked private': unshared,
  'checking public sent + checked public': { kind: 'public', url: other, copy: 'settled' },
  'checking public sent + checkFailed unavailable': unavailable,
  'checking public sent + checkFailed failed': checkingPublicLost,
  'checking public sent + checkFailed cancelled': checkingPublic,
  'checking public lost + focused': checkingPublic,
  'checking public lost + revokePressed': confirmingUnchecked,
  'checking public lost + checked private': unshared,
  'checking public lost + checked public': { kind: 'public', url: other, copy: 'settled' },
  'checking public lost + checkFailed unavailable': unavailable,
  'checking public lost + checkFailed failed': checkingPublicLost,
  'checking public lost + checkFailed cancelled': checkingPublic,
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
    ['revoking an unchecked link: revoke it all the same', revokingUnchecked, [{ kind: 'revoke', url }]],
    ['refreshing requested: read the share again', refreshing, [{ kind: 'load' }]],
    ['refreshing sent', refreshSent, []],
    ['failed publish', publishFailed, []],
    ['failed revoke', revokeFailed, []],
    ['confirming unchecked: the check waits for the dialog', confirmingUnchecked, []],
    ['unknown', unknown, []],
    ['checking requested: read the cached status again', checkingPublic, [{ kind: 'check' }]],
    ['checking sent', checkingPublicSent, []],
    ['checking lost: waits for the focus', checkingPublicLost, []],
  ])('%s', (_name, state, expected) => {
    expect(fx(state)).toEqual(expected);
  });
});

describe('shareControlFrom', () => {
  it.each([null, url])('shows the cached status %s and reads it again', (cached) => {
    expect(shareControlFrom(cached)).toEqual({ kind: 'checking', url: cached, request: 'requested' });
  });
});
