import { describe, expect, it } from 'vitest';
import { EMBED_GRACE_MS, EMBED_RETRY_MS, fx, MAX_EMBED_FAILURES, transition } from './post-embedding';
import type { PostEmbedding, PostEmbeddingEvent } from './post-embedding';

const pending = (attempts: number): PostEmbedding => ({ kind: 'pending', attempts });
const embedded: PostEmbedding = { kind: 'embedded' };
const abandoned: PostEmbedding = { kind: 'abandoned' };
const removing: PostEmbedding = { kind: 'removing' };
const removed: PostEmbedding = { kind: 'removed' };

describe('transition', () => {
  it.each<readonly [PostEmbedding, PostEmbeddingEvent['kind'], PostEmbedding]>([
    [pending(0), 'embedded', embedded],
    [pending(0), 'failed', pending(1)],
    [pending(MAX_EMBED_FAILURES - 2), 'failed', pending(MAX_EMBED_FAILURES - 1)],
    [pending(MAX_EMBED_FAILURES - 1), 'failed', abandoned],
    [pending(3), 'moved', pending(0)],
    [pending(3), 'deleted', removing],
    [pending(3), 'cleared', pending(3)],
    [embedded, 'embedded', embedded],
    [embedded, 'failed', embedded],
    [embedded, 'moved', pending(0)],
    [embedded, 'deleted', removing],
    [embedded, 'cleared', embedded],
    [abandoned, 'embedded', abandoned],
    [abandoned, 'failed', abandoned],
    [abandoned, 'moved', pending(0)],
    [abandoned, 'deleted', removing],
    [abandoned, 'cleared', abandoned],
    [removing, 'embedded', removing],
    [removing, 'failed', removing],
    [removing, 'moved', removing],
    [removing, 'deleted', removing],
    [removing, 'cleared', removed],
    [removed, 'embedded', removed],
    [removed, 'failed', removed],
    [removed, 'moved', removed],
    [removed, 'deleted', removed],
    [removed, 'cleared', removed],
  ])('%j on %s', (state, kind, next) => {
    expect(transition(state, { kind })).toEqual(next);
  });
});

describe('fx', () => {
  it.each([
    [pending(2), [{ kind: 'embed' }]],
    [embedded, []],
    [abandoned, []],
    [removing, [{ kind: 'removeVectors' }]],
    [removed, []],
  ])('%j', (state, effects) => {
    expect(fx(state)).toEqual(effects);
  });
});

it('gives up after 5 failures, and waits longer than a cron run (15 minutes) after a move, a deletion or a failure', () => {
  expect(MAX_EMBED_FAILURES).toBe(5);
  expect(EMBED_GRACE_MS).toBe(1_200_000);
  expect(EMBED_RETRY_MS).toBe(1_800_000);
});
