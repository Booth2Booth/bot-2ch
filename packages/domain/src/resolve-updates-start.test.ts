import { err, ok } from 'neverthrow';
import { describe, expect, it } from 'vitest';
import { encodeUpdatesCursor } from './cursor';
import { ValidationError } from './errors';
import type { BoardSlug, Trip, UpdatesCursor } from './model';
import { resolveUpdatesStart } from './resolve-updates-start';
import type { UpdatesStartInput } from './resolve-updates-start';
import { encodeUpdatesToken } from './updates-token';

const AT = 1_766_275_200_000;
const B = 'dev' as BoardSlug;
const OTHER_BOARD = 'misc' as BoardSlug;
const T = 'AbCdEfGhIj' as Trip;
const OTHER_TRIP = 'KlMnOpQrSt' as Trip;

const BOTH = { path: 'since_time', message: 'pass either since or since_time, not both' };
const BOARD_ON_GLOBAL = { path: 'board', message: 'this since follows all boards; omit board, or start again without since' };
const FOLLOWS_B = { path: 'board', message: 'this since follows board dev; pass board dev, or start again without since' };
const FOLLOWS_T = { path: 'trip', message: 'this since follows trip AbCdEfGhIj; omit trip, or start again without since' };
const INVALID = { path: 'since', message: 'invalid cursor' };

/** The result and its issues: toEqual on an Error compares the message only. */
const refusal = (input: UpdatesStartInput) => {
  const result = resolveUpdatesStart(input);
  return {
    result,
    issues: result.match(
      () => [],
      (error) => error.issues,
    ),
  };
};
const refused = (issue: { readonly path: string; readonly message: string }) => ({ result: err(new ValidationError([issue])), issues: [issue] });

describe('resolveUpdatesStart: the start (spec §5.3)', () => {
  it('starts from the recent posts without since or since_time, on the board and trip of the arguments', () => {
    expect(resolveUpdatesStart({})).toEqual(ok({ start: { kind: 'recent' } }));
    expect(resolveUpdatesStart({ board: B, trip: T })).toEqual(ok({ start: { kind: 'recent' }, board: B, trip: T }));
  });

  it('starts from the time of since_time, on the board and trip of the arguments', () => {
    expect(resolveUpdatesStart({ sinceTime: AT })).toEqual(ok({ start: { kind: 'time', at: AT } }));
    expect(resolveUpdatesStart({ sinceTime: 0, board: B, trip: T })).toEqual(ok({ start: { kind: 'time', at: 0 }, board: B, trip: T }));
  });

  it('starts both streams at X from a u1_X cursor', () => {
    expect(resolveUpdatesStart({ since: encodeUpdatesCursor(42) })).toEqual(ok({ start: { kind: 'at', u: 42, c: 42 } }));
    expect(resolveUpdatesStart({ since: encodeUpdatesCursor(0) })).toEqual(ok({ start: { kind: 'at', u: 0, c: 0 } }));
  });

  it('takes the board and trip of the arguments with a u1_ cursor, which binds neither', () => {
    expect(resolveUpdatesStart({ since: encodeUpdatesCursor(42), board: B, trip: T })).toEqual(ok({ start: { kind: 'at', u: 42, c: 42 }, board: B, trip: T }));
  });

  it('starts at u and c of a g1_ token, each on its own', () => {
    expect(resolveUpdatesStart({ since: encodeUpdatesToken({ u: 9, c: 4 }) })).toEqual(ok({ start: { kind: 'at', u: 9, c: 4 } }));
  });

  it('follows the board of a board-scoped token called with that board', () => {
    expect(resolveUpdatesStart({ since: encodeUpdatesToken({ u: 9, c: 4, board: B }), board: B })).toEqual(ok({ start: { kind: 'at', u: 9, c: 4 }, board: B }));
  });
});

describe('resolveUpdatesStart: the board of a g1_ token', () => {
  it('refuses a board with a token for all boards', () => {
    expect(refusal({ since: encodeUpdatesToken({ u: 9, c: 4 }), board: B })).toEqual(refused(BOARD_ON_GLOBAL));
  });

  it('refuses a board-scoped token called without a board', () => {
    expect(refusal({ since: encodeUpdatesToken({ u: 9, c: 4, board: B }) })).toEqual(refused(FOLLOWS_B));
  });

  it('refuses a board-scoped token called with another board', () => {
    expect(refusal({ since: encodeUpdatesToken({ u: 9, c: 4, board: B }), board: OTHER_BOARD })).toEqual(refused(FOLLOWS_B));
  });

  it('checks the board before the trip', () => {
    expect(refusal({ since: encodeUpdatesToken({ u: 9, c: 4, board: B, trip: T }), trip: OTHER_TRIP })).toEqual(refused(FOLLOWS_B));
  });
});

describe('resolveUpdatesStart: the trip of a g1_ token', () => {
  it('binds the trip of the arguments when the token has none', () => {
    expect(resolveUpdatesStart({ since: encodeUpdatesToken({ u: 9, c: 4 }), trip: T })).toEqual(ok({ start: { kind: 'at', u: 9, c: 4 }, trip: T }));
  });

  it('keeps no trip when neither the token nor the arguments have one', () => {
    expect(resolveUpdatesStart({ since: encodeUpdatesToken({ u: 9, c: 4 }) })).toEqual(ok({ start: { kind: 'at', u: 9, c: 4 } }));
  });

  it('follows the trip of the token without a trip argument', () => {
    expect(resolveUpdatesStart({ since: encodeUpdatesToken({ u: 9, c: 4, trip: T }) })).toEqual(ok({ start: { kind: 'at', u: 9, c: 4 }, trip: T }));
  });

  it('follows the trip of the token given the same trip', () => {
    expect(resolveUpdatesStart({ since: encodeUpdatesToken({ u: 9, c: 4, trip: T }), trip: T })).toEqual(ok({ start: { kind: 'at', u: 9, c: 4 }, trip: T }));
  });

  it('refuses another trip', () => {
    expect(refusal({ since: encodeUpdatesToken({ u: 9, c: 4, trip: T }), trip: OTHER_TRIP })).toEqual(refused(FOLLOWS_T));
  });

  it('follows both the board and the trip of a token that has them', () => {
    expect(resolveUpdatesStart({ since: encodeUpdatesToken({ u: 9, c: 4, board: B, trip: T }), board: B })).toEqual(ok({ start: { kind: 'at', u: 9, c: 4 }, board: B, trip: T }));
  });
});

describe('resolveUpdatesStart: broken input', () => {
  it.each(['x1_0', 'g1_', 'g1_e30', 'u1_-1'])('refuses the broken cursor %j on since', (since) => {
    expect(refusal({ since: since as UpdatesCursor })).toEqual(refused(INVALID));
  });

  it.each([encodeUpdatesCursor(1), encodeUpdatesToken({ u: 1, c: 1 }), 'x1_0' as UpdatesCursor])('refuses since %j with since_time on since_time', (since) => {
    expect(refusal({ since, sinceTime: AT })).toEqual(refused(BOTH));
  });
});
