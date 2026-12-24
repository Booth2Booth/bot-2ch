import { describe, expect, it } from 'vitest';
import type { TextErasure, TextErasureEvent } from './text-erasure';
import { fx, TEXT_ERASURE_WAIT_MS, textErasureOf, transition } from './text-erasure';

const DAY = 24 * 60 * 60 * 1000;
const AT = 1000;
const DUE = AT + 30 * DAY;

const live: TextErasure = { kind: 'live' };
const waiting: TextErasure = { kind: 'waiting', deletedAt: AT };
const erasing: TextErasure = { kind: 'erasing', deletedAt: AT };
const erased: TextErasure = { kind: 'erased' };

const deleted: TextErasureEvent = { kind: 'deleted', at: AT };
const early: TextErasureEvent = { kind: 'sweep', now: DUE - 1 };
const due: TextErasureEvent = { kind: 'sweep', now: DUE };
const done: TextErasureEvent = { kind: 'erased' };

it('waits 30 days', () => {
  expect(TEXT_ERASURE_WAIT_MS).toBe(30 * DAY);
});

describe('transition', () => {
  it.each<readonly [string, TextErasure, TextErasureEvent, TextErasure]>([
    ['live + deleted', live, deleted, waiting],
    ['live + sweep', live, due, live],
    ['live + erased', live, done, live],
    ['waiting + deleted again', waiting, { kind: 'deleted', at: AT + 5 }, waiting],
    ['waiting + sweep a millisecond early', waiting, early, waiting],
    ['waiting + sweep on time', waiting, due, erasing],
    ['waiting + erased', waiting, done, waiting],
    ['erasing + deleted', erasing, deleted, erasing],
    ['erasing + sweep', erasing, due, erasing],
    ['erasing + erased', erasing, done, erased],
    ['erased + deleted', erased, deleted, erased],
    ['erased + sweep', erased, due, erased],
    ['erased + erased', erased, done, erased],
  ])('%s', (_name, state, event, next) => {
    expect(transition(state, event)).toEqual(next);
  });
});

describe('fx', () => {
  it.each<readonly [TextErasure, readonly unknown[]]>([
    [live, []],
    [waiting, []],
    [erasing, [{ kind: 'eraseText' }]],
    [erased, []],
  ])('%o', (state, effects) => {
    expect(fx(state)).toEqual(effects);
  });
});

describe('textErasureOf', () => {
  it.each<readonly [string, number | null, number | null, TextErasure]>([
    ['a live row', null, null, live],
    ['a deleted one', AT, null, waiting],
    ['one deleted at 0', 0, null, { kind: 'waiting', deletedAt: 0 }],
    ['an erased one', AT, DUE, erased],
    ['one erased at 0', AT, 0, erased],
  ])('%s', (_name, deletedAt, erasedAt, state) => {
    expect(textErasureOf(deletedAt, erasedAt)).toEqual(state);
  });
});
