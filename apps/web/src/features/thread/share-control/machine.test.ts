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
const revoking: ShareControlState = { kind: 'revoking', url, link: 'offered', request: 'requested' };
const revokeSent: ShareControlState = { kind: 'revoking', url, link: 'offered', request: 'sent' };
const confirmingEnded: ShareControlState = { kind: 'confirming', url, read: 'ended' };
const revokingEnded: ShareControlState = { kind: 'revoking', url, link: 'ended', request: 'requested' };
const revokeSentEnded: ShareControlState = { kind: 'revoking', url, link: 'ended', request: 'sent' };
const refreshing: ShareControlState = { kind: 'refreshing', request: 'requested' };
const refreshSent: ShareControlState = { kind: 'refreshing', request: 'sent' };
const publishFailed: ShareControlState = { kind: 'failed', reason: 'failed', retry: { kind: 'publish', read: 'requested' } };
const publishFailedSent: ShareControlState = { kind: 'failed', reason: 'failed', retry: { kind: 'publish', read: 'sent' } };
const publishFailedLost: ShareControlState = { kind: 'failed', reason: 'failed', retry: { kind: 'publish', read: 'lost' } };
const publishFailedChecked: ShareControlState = { kind: 'failed', reason: 'failed', retry: { kind: 'publish', read: 'checked' } };
const publishBanned: ShareControlState = { kind: 'failed', reason: 'banned', retry: { kind: 'publish', read: 'requested' } };
const publishLimited: ShareControlState = { kind: 'failed', reason: 'limited', retry: { kind: 'publish', read: 'requested' } };
const revokeFailed: ShareControlState = { kind: 'failed', reason: 'failed', retry: { kind: 'revoke', url, link: 'offered' } };
const revokeBanned: ShareControlState = { kind: 'failed', reason: 'banned', retry: { kind: 'revoke', url, link: 'offered' } };
const revokeLimited: ShareControlState = { kind: 'failed', reason: 'limited', retry: { kind: 'revoke', url, link: 'offered' } };
const revokeFailedEnded: ShareControlState = { kind: 'failed', reason: 'failed', retry: { kind: 'revoke', url, link: 'ended' } };
const unknown: ShareControlState = { kind: 'unknown' };
const checkingPrivate: ShareControlState = { kind: 'checking', url: null, request: 'requested' };
const checkingPrivateSent: ShareControlState = { kind: 'checking', url: null, request: 'sent' };
const checkingPrivateLost: ShareControlState = { kind: 'checking', url: null, request: 'lost' };
const checkingPublic: ShareControlState = { kind: 'checking', url, request: 'requested' };
const checkingPublicSent: ShareControlState = { kind: 'checking', url, request: 'sent' };
const checkingPublicLost: ShareControlState = { kind: 'checking', url, request: 'lost' };
const checkingOther: ShareControlState = { kind: 'checking', url: other, request: 'requested' };
const checkingOtherSent: ShareControlState = { kind: 'checking', url: other, request: 'sent' };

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
  ['confirming ended', confirmingEnded],
  ['revoking requested', revoking],
  ['revoking sent', revokeSent],
  ['revoking ended requested', revokingEnded],
  ['revoking ended sent', revokeSentEnded],
  ['refreshing requested', refreshing],
  ['refreshing sent', refreshSent],
  ['failed publish requested', publishFailed],
  ['failed publish sent', publishFailedSent],
  ['failed publish lost', publishFailedLost],
  ['failed publish checked', publishFailedChecked],
  ['failed revoke', revokeFailed],
  ['failed revoke ended', revokeFailedEnded],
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
  ['written', { kind: 'written', left: { kind: 'unknown' } }],
  ['written with a link', { kind: 'written', left: { kind: 'live', url: other } }],
  ['written, link ended', { kind: 'written', left: { kind: 'ended', url } }],
  ['written, another link ended', { kind: 'written', left: { kind: 'ended', url: other } }],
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
  ['rejected banned', { kind: 'answered', answer: { kind: 'rejected', failure: 'banned' } }],
  ['rejected limited', { kind: 'answered', answer: { kind: 'rejected', failure: 'limited' } }],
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

  // Another control's publish or revoke is over: what the page read before may be old. A read still out was cancelled by it.
  'unknown + written': loading,
  'private + written': checkingPrivate,
  'public + written': checkingPublic,
  'public copying + written': checkingPublic,
  'public copied + written': checkingPublic,
  'public copy failed + written': checkingPublic,
  'confirming + written': confirmingUnchecked,
  'checking private lost + written': checkingPrivate,
  'checking public lost + written': checkingPublic,

  // It names the link in the cache, which the page shows while it reads it, and still does when that read fails.
  'unknown + written with a link': loading,
  'private + written with a link': checkingOther,
  'public + written with a link': checkingOther,
  'public copying + written with a link': checkingOther,
  'public copied + written with a link': checkingOther,
  'public copy failed + written with a link': checkingOther,
  'confirming + written with a link': confirmingUnchecked,
  'checking private requested + written with a link': checkingOther,
  'checking private sent + written with a link': checkingOtherSent,
  'checking private lost + written with a link': checkingOther,
  'checking public requested + written with a link': checkingOther,
  'checking public sent + written with a link': checkingOtherSent,
  'checking public lost + written with a link': checkingOther,
  'failed publish lost + written with a link': publishFailed,
  'failed publish checked + written with a link': publishFailed,

  // It names the link its revoke ended: that one is not offered again, even when the read fails. Any other stays.
  'unknown + written, link ended': loading,
  'private + written, link ended': checkingPrivate,
  'public + written, link ended': checkingPrivate,
  'public copying + written, link ended': checkingPrivate,
  'public copied + written, link ended': checkingPrivate,
  'public copy failed + written, link ended': checkingPrivate,
  'confirming + written, link ended': confirmingEnded,
  'confirming unchecked + written, link ended': confirmingEnded,
  'revoking requested + written, link ended': revokingEnded,
  'revoking sent + written, link ended': revokeSentEnded,
  'failed revoke + written, link ended': revokeFailedEnded,
  'checking private lost + written, link ended': checkingPrivate,
  'checking public requested + written, link ended': checkingPrivate,
  'checking public sent + written, link ended': checkingPrivateSent,
  'checking public lost + written, link ended': checkingPrivate,
  'failed publish lost + written, link ended': publishFailed,
  'failed publish checked + written, link ended': publishFailed,
  'unknown + written, another link ended': loading,
  'private + written, another link ended': checkingPrivate,
  'public + written, another link ended': checkingPublic,
  'public copying + written, another link ended': checkingPublic,
  'public copied + written, another link ended': checkingPublic,
  'public copy failed + written, another link ended': checkingPublic,
  'confirming + written, another link ended': confirmingUnchecked,
  'checking private lost + written, another link ended': checkingPrivate,
  'checking public lost + written, another link ended': checkingPublic,
  'failed publish lost + written, another link ended': publishFailed,
  'failed publish checked + written, another link ended': publishFailed,

  // A dialog on a link that has ended stays open; closing it leaves the link behind.
  'confirming ended + cancelled': checkingPrivate,
  'confirming ended + confirmed': revokingEnded,
  'revoking ended requested + issued': revokeSentEnded,
  'revoking ended requested + revoked': refreshing,
  'revoking ended requested + rejected unavailable': unavailable,
  'revoking ended requested + rejected failed': revokeFailedEnded,
  'revoking ended requested + rejected banned': { ...revokeFailedEnded, reason: 'banned' },
  'revoking ended requested + rejected limited': { ...revokeFailedEnded, reason: 'limited' },
  'revoking ended sent + revoked': refreshing,
  'revoking ended sent + rejected unavailable': unavailable,
  'revoking ended sent + rejected failed': revokeFailedEnded,
  'revoking ended sent + rejected banned': { ...revokeFailedEnded, reason: 'banned' },
  'revoking ended sent + rejected limited': { ...revokeFailedEnded, reason: 'limited' },
  'failed revoke ended + cancelled': checkingPrivate,
  'failed revoke ended + confirmed': revokingEnded,

  // A publish the page gave up on may land after every read of it.
  'private + focused': checkingPrivate,
  'private + publishPressed': publishing,

  'publishing requested + issued': publishSent,
  'publishing requested + published': { kind: 'public', url: other, copy: 'waiting' },
  'publishing requested + rejected unavailable': unavailable,
  'publishing requested + rejected failed': publishFailed,
  'publishing requested + rejected banned': publishBanned,
  'publishing requested + rejected limited': publishLimited,
  'publishing sent + published': { kind: 'public', url: other, copy: 'waiting' },
  'publishing sent + rejected unavailable': unavailable,
  'publishing sent + rejected failed': publishFailed,
  'publishing sent + rejected banned': publishBanned,
  'publishing sent + rejected limited': publishLimited,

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
  'confirming unchecked + confirmed': revoking,

  'revoking requested + issued': revokeSent,
  'revoking requested + revoked': refreshing,
  'revoking requested + rejected unavailable': unavailable,
  'revoking requested + rejected failed': revokeFailed,
  'revoking requested + rejected banned': revokeBanned,
  'revoking requested + rejected limited': revokeLimited,
  'revoking sent + revoked': refreshing,
  'revoking sent + rejected unavailable': unavailable,
  'revoking sent + rejected failed': revokeFailed,
  'revoking sent + rejected banned': revokeBanned,
  'revoking sent + rejected limited': revokeLimited,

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

  // A failed publish may have gone through: its words stay while the status is read, and a link found replaces them.
  'failed publish requested + issued': publishFailedSent,
  'failed publish requested + publishPressed': publishing,
  'failed publish requested + checked private': publishFailedChecked,
  'failed publish requested + checked public': { kind: 'public', url: other, copy: 'settled' },
  'failed publish requested + checkFailed unavailable': unavailable,
  'failed publish requested + checkFailed failed': publishFailedLost,
  'failed publish requested + checkFailed cancelled': publishFailed,
  'failed publish sent + publishPressed': publishing,
  'failed publish sent + checked private': publishFailedChecked,
  'failed publish sent + checked public': { kind: 'public', url: other, copy: 'settled' },
  'failed publish sent + checkFailed unavailable': unavailable,
  'failed publish sent + checkFailed failed': publishFailedLost,
  'failed publish sent + checkFailed cancelled': publishFailed,
  'failed publish lost + publishPressed': publishing,
  'failed publish lost + focused': publishFailed,
  'failed publish lost + written': publishFailed,
  'failed publish lost + checked private': publishFailedChecked,
  'failed publish lost + checked public': { kind: 'public', url: other, copy: 'settled' },
  'failed publish lost + checkFailed unavailable': unavailable,
  'failed publish lost + checkFailed failed': publishFailedLost,
  'failed publish lost + checkFailed cancelled': publishFailed,
  'failed publish checked + publishPressed': publishing,
  'failed publish checked + focused': publishFailed,
  'failed publish checked + written': publishFailed,
  'failed publish checked + checked private': publishFailedChecked,
  'failed publish checked + checked public': { kind: 'public', url: other, copy: 'settled' },
  'failed publish checked + checkFailed unavailable': unavailable,
  'failed publish checked + checkFailed failed': publishFailedLost,
  'failed publish checked + checkFailed cancelled': publishFailed,

  'failed revoke + confirmed': revoking,
  // The server may have ended the link before the answer was lost: closing the dialog reads it.
  'failed revoke + cancelled': checkingPublic,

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
    ['revoking ended requested: still sent, for its answer', revokingEnded, [{ kind: 'revoke', url }]],
    ['refreshing requested: read the share again', refreshing, [{ kind: 'load' }]],
    ['refreshing sent', refreshSent, []],
    ['failed publish requested: read what the thread is now', publishFailed, [{ kind: 'check' }]],
    ['failed publish sent', publishFailedSent, []],
    ['failed publish lost: waits for the focus', publishFailedLost, []],
    ['failed publish checked', publishFailedChecked, []],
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

describe('written, naming the link shown as live', () => {
  const left: ShareControlEvent = { kind: 'written', left: { kind: 'live', url } };
  it.each<[string, ShareControlState, ShareControlState]>([
    ['confirming', confirming, confirmingUnchecked],
    ['revoking', revokeSent, revokeSent],
    ['a failed revoke', revokeFailed, revokeFailed],
  ])('does not take it for one that ended: %s', (_name, state, expected) => {
    expect(transition(state, left)).toEqual(expected);
  });
});

describe('a failed publish', () => {
  it.each(['banned', 'limited', 'failed'] as const)('keeps its words (%s) through a read that finds no link', (reason) => {
    const state: ShareControlState = { kind: 'failed', reason, retry: { kind: 'publish', read: 'sent' } };
    expect(transition(state, { kind: 'answered', answer: { kind: 'checked', url: null } })).toEqual({ kind: 'failed', reason, retry: { kind: 'publish', read: 'checked' } });
  });
});

describe('shareControlFrom', () => {
  it.each([null, url])('shows the cached status %s and reads it again', (cached) => {
    expect(shareControlFrom(cached)).toEqual({ kind: 'checking', url: cached, request: 'requested' });
  });
});
