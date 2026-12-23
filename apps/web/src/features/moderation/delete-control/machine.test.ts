import type { BoardSlug, PostNo, ThreadID } from '@bot-2ch/domain/model';
import { describe, expect, it } from 'vitest';
import { type DeleteEvent, type DeleteState, type DeleteTarget, type Deletion, canSubmit, confirmTextOf, fx, initialDelete, transition } from './machine';

const slug = 'news' as BoardSlug;
const threadID = '01J8Z3K4M5N6P7Q8R9S0T1V2W3' as ThreadID;
const target: DeleteTarget = { kind: 'board', board: slug };
const thread: DeleteTarget = { kind: 'thread', threadID, board: slug };
const post: DeleteTarget = { kind: 'post', threadID, no: 3 as PostNo };
const deletion: Deletion = { target, reason: 'spam' };
const ready = { reason: 'spam', typed: 'news' };
const blank = { reason: '', typed: '' };

const idle: DeleteState = { kind: 'idle' };
const confirming: DeleteState = { kind: 'confirming', target, input: ready };
const unready: DeleteState = { kind: 'confirming', target, input: { reason: 'spam', typed: 'new' } };
const requested: DeleteState = { kind: 'submitting', target, input: ready, request: 'requested' };
const sent: DeleteState = { kind: 'submitting', target, input: ready, request: 'sent' };
const failed: DeleteState = { kind: 'failed', target, input: ready, failure: 'unavailable' };
const done: DeleteState = { kind: 'done', deletion, follow: 'requested' };
const navigated: DeleteState = { kind: 'done', deletion, follow: 'issued' };
const waiting: DeleteState = { kind: 'detached', answer: { kind: 'waiting', deletion } };
const deleted: DeleteState = { kind: 'detached', answer: { kind: 'deleted', deletion } };
const settled: DeleteState = { kind: 'detached', answer: { kind: 'settled' } };

const open: DeleteEvent = { kind: 'open', target };
const cancel: DeleteEvent = { kind: 'cancel' };
const reason: DeleteEvent = { kind: 'reasonChanged', value: 'closed' };
const typed: DeleteEvent = { kind: 'typedChanged', value: 'ne' };
const submit: DeleteEvent = { kind: 'submit' };
const succeeded: DeleteEvent = { kind: 'succeeded' };
const forbidden: DeleteEvent = { kind: 'rejected', failure: 'forbidden' };
const notFound: DeleteEvent = { kind: 'rejected', failure: 'notFound' };
const issued: DeleteEvent = { kind: 'issued' };
const detached: DeleteEvent = { kind: 'detached' };

describe('initialDelete', () => {
  it('starts closed', () => {
    expect(initialDelete).toEqual(idle);
  });
});

describe('transition', () => {
  it.each<[string, DeleteState, DeleteEvent, DeleteState]>([
    ['idle + open: empty fields', idle, open, { kind: 'confirming', target, input: blank }],
    ['idle + cancel', idle, cancel, idle],
    ['idle + reasonChanged', idle, reason, idle],
    ['idle + typedChanged', idle, typed, idle],
    ['idle + submit', idle, submit, idle],
    ['idle + succeeded', idle, succeeded, idle],
    ['idle + rejected', idle, forbidden, idle],
    ['idle + issued', idle, issued, idle],

    ['confirming + open', confirming, open, confirming],
    ['confirming + cancel', confirming, cancel, idle],
    ['confirming + reasonChanged', confirming, reason, { kind: 'confirming', target, input: { reason: 'closed', typed: 'news' } }],
    ['confirming + typedChanged', confirming, typed, { kind: 'confirming', target, input: { reason: 'spam', typed: 'ne' } }],
    ['confirming + submit when ready', confirming, submit, requested],
    ['confirming + submit before the slug matches', unready, submit, unready],
    ['confirming + succeeded', confirming, succeeded, confirming],
    ['confirming + rejected', confirming, forbidden, confirming],
    ['confirming + issued', confirming, issued, confirming],

    ['submitting + open', sent, open, sent],
    ['submitting + cancel: cannot be dismissed', sent, cancel, sent],
    ['submitting + reasonChanged', sent, reason, sent],
    ['submitting + typedChanged', sent, typed, sent],
    ['submitting + submit: one request at a time', sent, submit, sent],
    ['submitting + issued: the request is out', requested, issued, sent],
    ['submitting sent + issued', sent, issued, sent],
    ['submitting + succeeded', sent, succeeded, done],
    ['submitting requested + succeeded', requested, succeeded, done],
    ['submitting + rejected notFound: already gone', sent, notFound, done],
    ['submitting + rejected forbidden', sent, forbidden, { kind: 'failed', target, input: ready, failure: 'forbidden' }],
    ['submitting + rejected invalid', sent, { kind: 'rejected', failure: 'invalid' }, { kind: 'failed', target, input: ready, failure: 'invalid' }],
    ['submitting + rejected unavailable', sent, { kind: 'rejected', failure: 'unavailable' }, failed],

    ['failed + open', failed, open, failed],
    ['failed + cancel', failed, cancel, idle],
    ['failed + reasonChanged clears the failure', failed, reason, { kind: 'confirming', target, input: { reason: 'closed', typed: 'news' } }],
    ['failed + typedChanged clears the failure', failed, typed, { kind: 'confirming', target, input: { reason: 'spam', typed: 'ne' } }],
    ['failed + submit retries', failed, submit, requested],
    ['failed + submit when the input no longer fits', { ...failed, input: { reason: ' ', typed: 'news' } }, submit, { ...failed, input: { reason: ' ', typed: 'news' } }],
    ['failed + succeeded', failed, succeeded, failed],
    ['failed + rejected', failed, notFound, failed],
    ['failed + issued', failed, issued, failed],

    ['done + open', done, open, done],
    ['done + cancel', done, cancel, done],
    ['done + reasonChanged', done, reason, done],
    ['done + typedChanged', done, typed, done],
    ['done + submit', done, submit, done],
    ['done + succeeded', done, succeeded, done],
    ['done + rejected', done, forbidden, done],
    ['done + issued: the navigation is out', done, issued, navigated],
    ['done issued + issued', navigated, issued, navigated],

    ['idle + detached', idle, detached, settled],
    ['confirming + detached', confirming, detached, settled],
    ['failed + detached', failed, detached, settled],
    ['submitting sent + detached: the answer is still on the wire', sent, detached, waiting],
    ['submitting requested + detached', requested, detached, waiting],
    ['done + detached: never navigate again', done, detached, settled],
    ['done issued + detached', navigated, detached, settled],
    ['detached waiting + succeeded: forget, but stay on the page', waiting, succeeded, deleted],
    ['detached waiting + rejected notFound: already gone', waiting, notFound, deleted],
    ['detached waiting + rejected forbidden', waiting, forbidden, settled],
    ['detached waiting + issued', waiting, issued, waiting],
    ['detached waiting + open', waiting, open, waiting],
    ['detached waiting + cancel', waiting, cancel, waiting],
    ['detached waiting + reasonChanged', waiting, reason, waiting],
    ['detached waiting + typedChanged', waiting, typed, waiting],
    ['detached waiting + submit', waiting, submit, waiting],
    ['detached waiting + detached', waiting, detached, waiting],
    ['detached deleted + issued: the caches are forgotten', deleted, issued, settled],
    ['detached deleted + succeeded', deleted, succeeded, deleted],
    ['detached deleted + detached', deleted, detached, deleted],
    ['detached settled + succeeded', settled, succeeded, settled],
    ['detached settled + rejected', settled, notFound, settled],
    ['detached settled + issued', settled, issued, settled],
    ['detached settled + open', settled, open, settled],
  ])('%s', (_name, state, event, expected) => {
    expect(transition(state, event)).toEqual(expected);
  });

  it('returns the same state for an ignored event', () => {
    expect(transition(sent, cancel)).toBe(sent);
    expect(transition(unready, submit)).toBe(unready);
    expect(transition(sent, issued)).toBe(sent);
    expect(transition(navigated, issued)).toBe(navigated);
    expect(transition(waiting, issued)).toBe(waiting);
    expect(transition(settled, succeeded)).toBe(settled);
  });
});

describe('fx', () => {
  it.each<[string, DeleteState, readonly unknown[]]>([
    ['idle', idle, []],
    ['confirming', confirming, []],
    ['submitting requested: send the request', requested, [{ kind: 'delete', deletion }]],
    ['submitting sent', sent, []],
    ['failed', failed, []],
    [
      'done requested: forget the board, then leave its page',
      done,
      [
        { kind: 'forget', deletion },
        { kind: 'leave', target },
      ],
    ],
    ['done issued', navigated, []],
    ['detached waiting', waiting, []],
    ['detached deleted: forget the board, no navigation', deleted, [{ kind: 'forget', deletion }]],
    ['detached settled', settled, []],
  ])('%s', (_name, state, expected) => {
    expect(fx(state)).toEqual(expected);
  });

  it('sends the reason without surrounding spaces', () => {
    expect(fx({ ...requested, input: { reason: '  spam ', typed: 'news' } })).toEqual([{ kind: 'delete', deletion }]);
  });
});

describe('a thread and a post', () => {
  it.each<[string, DeleteTarget]>([
    ['a thread', thread],
    ['a post', post],
  ])('%s: opens on its target and needs a reason alone', (_name, one) => {
    const opened = transition(idle, { kind: 'open', target: one });

    expect(opened).toEqual({ kind: 'confirming', target: one, input: blank });
    expect(canSubmit(opened)).toBe(false);
    const filled = transition(opened, reason);
    expect(canSubmit(filled)).toBe(true);
    expect(transition(filled, submit)).toEqual({ kind: 'submitting', target: one, input: { reason: 'closed', typed: '' }, request: 'requested' });
  });

  it('leaves the page after a thread, as after a board', () => {
    const over: DeleteState = { kind: 'done', deletion: { target: thread, reason: 'spam' }, follow: 'requested' };

    expect(fx(over)).toEqual([
      { kind: 'forget', deletion: { target: thread, reason: 'spam' } },
      { kind: 'leave', target: thread },
    ]);
    expect(transition(over, issued)).toEqual({ ...over, follow: 'issued' });
  });

  it('keeps the page after a post: the dialog closes and may open on another', () => {
    const over: DeleteState = { kind: 'done', deletion: { target: post, reason: 'spam' }, follow: 'requested' };

    expect(fx(over)).toEqual([{ kind: 'forget', deletion: { target: post, reason: 'spam' } }]);
    expect(transition(over, issued)).toEqual(idle);
  });

  it('only forgets a post whose answer comes after the view is gone', () => {
    const gone = transition({ kind: 'submitting', target: post, input: { reason: ' spam ', typed: '' }, request: 'sent' }, detached);

    const answered = transition(gone, succeeded);
    expect(fx(answered)).toEqual([{ kind: 'forget', deletion: { target: post, reason: 'spam' } }]);
    expect(transition(answered, issued)).toEqual(settled);
  });
});

describe('confirmTextOf', () => {
  it.each<[string, DeleteTarget, string | undefined]>([
    ['a board: its slug', target, 'news'],
    ['a thread: nothing to type', thread, undefined],
    ['a post: nothing to type', post, undefined],
  ])('%s', (_name, one, expected) => {
    expect(confirmTextOf(one)).toBe(expected);
  });
});

describe('canSubmit', () => {
  it.each<[string, DeleteState, boolean]>([
    ['the slug and a reason', confirming, true],
    ['a slug that does not match', unready, false],
    ['the slug in another case', { ...confirming, input: { reason: 'spam', typed: 'NEWS' } }, false],
    ['the slug with spaces around it', { ...confirming, input: { reason: 'spam', typed: ' news' } }, false],
    ['an empty reason', { ...confirming, input: { reason: '', typed: 'news' } }, false],
    ['a blank reason', { ...confirming, input: { reason: '   ', typed: 'news' } }, false],
    ['a reason of 500 characters', { ...confirming, input: { reason: 'a'.repeat(500), typed: 'news' } }, true],
    ['a reason of 501 characters', { ...confirming, input: { reason: 'a'.repeat(501), typed: 'news' } }, false],
    ['a retry after a failure', failed, true],
    ['idle', idle, false],
    ['submitting', sent, false],
    ['done', done, false],
    ['detached', waiting, false],
  ])('%s', (_name, state, expected) => {
    expect(canSubmit(state)).toBe(expected);
  });
});
