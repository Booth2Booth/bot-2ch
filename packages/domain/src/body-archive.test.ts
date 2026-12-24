import { describe, expect, it } from 'vitest';
import { BODY_ARCHIVE_WAIT_MS, bodyArchiveOf, fx, transition } from './body-archive';
import type { BodyArchive, BodyArchiveEvent } from './body-archive';

const DUE = 1_000 + BODY_ARCHIVE_WAIT_MS;

const inline: BodyArchive = { kind: 'inline', createdAt: 1_000, chars: 281 };
const archiving: BodyArchive = { kind: 'archiving' };
const stored: BodyArchive = { kind: 'stored', key: 'bodies/A' };
const archived: BodyArchive = { kind: 'archived' };

const sweep: BodyArchiveEvent = { kind: 'sweep', now: DUE };
const put: BodyArchiveEvent = { kind: 'stored', key: 'bodies/B' };
const switched: BodyArchiveEvent = { kind: 'switched' };

describe('transition', () => {
  it.each<[string, BodyArchive, BodyArchiveEvent, BodyArchive]>([
    ['a body is due 90 days after its post', inline, sweep, archiving],
    ['not a moment before', inline, { kind: 'sweep', now: DUE - 1 }, inline],
    ['a body no longer than its excerpt stays', { ...inline, chars: 280 }, sweep, { ...inline, chars: 280 }],
    ['an unread body cannot be stored', inline, put, inline],
    ['nor switched', inline, switched, inline],
    ['the PUT gives the key', archiving, put, { kind: 'stored', key: 'bodies/B' }],
    ['a second sweep changes nothing', archiving, sweep, archiving],
    ['no switch without an object', archiving, switched, archiving],
    ['the switch ends it', stored, switched, archived],
    ['the first key stays', stored, put, stored],
    ['a sweep leaves a stored body alone', stored, sweep, stored],
    ['archived is the end: sweep', archived, sweep, archived],
    ['archived is the end: stored', archived, put, archived],
    ['archived is the end: switched', archived, switched, archived],
  ])('%s', (_name, state, event, next) => {
    expect(transition(state, event)).toEqual(next);
  });
});

describe('fx', () => {
  it.each<[BodyArchive['kind'], BodyArchive, ReturnType<typeof fx>]>([
    ['inline', inline, []],
    ['archiving', archiving, [{ kind: 'putBody' }]],
    ['stored', stored, [{ kind: 'switchBody', key: 'bodies/A' }]],
    ['archived', archived, []],
  ])('%s', (_name, state, effects) => {
    expect(fx(state)).toEqual(effects);
  });
});

it('rebuilds the state from the row', () => {
  expect(bodyArchiveOf({ createdAt: 1_000, chars: 281, r2Key: null })).toEqual(inline);
  expect(bodyArchiveOf({ createdAt: 1_000, chars: 281, r2Key: 'bodies/A' })).toEqual(archived);
});

it('waits 90 days', () => {
  expect(BODY_ARCHIVE_WAIT_MS).toBe(7_776_000_000);
});
