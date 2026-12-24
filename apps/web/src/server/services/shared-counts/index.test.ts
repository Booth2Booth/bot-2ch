import { StorageUnavailableError } from '@bot-2ch/domain/errors';
import { err, errAsync, ok, okAsync } from 'neverthrow';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CountRepository, SharedAnswers } from '../../repositories/ports';
import { createSharedCounts, SHARED_FOR_MS } from './index';

const NOW = 1_700_000_000_000;
const DAY = 86_400_000;
const FIRST = [{ id: 'A', count: 2, lastPostedAt: 5 }];
const LATER = [{ id: 'B', count: 1, lastPostedAt: 6 }];

/** A data center's cache, and one service per request over it. */
const setup = () => {
  let stored: Readonly<Record<string, string>> = {};
  let deferred: readonly Promise<unknown>[] = [];
  const clock = { now: NOW };
  const answers = {
    get: vi.fn<SharedAnswers['get']>((key) => okAsync(stored[key] ?? null)),
    put: vi.fn<SharedAnswers['put']>((key, text) => {
      stored = { ...stored, [key]: text };
      return okAsync(undefined);
    }),
  };
  const counts = {
    postsPerThread: vi.fn<CountRepository['postsPerThread']>(() => okAsync(LATER)).mockReturnValueOnce(okAsync(FIRST)),
    threadsPerBoard: vi.fn<CountRepository['threadsPerBoard']>(() => okAsync([{ slug: 'news', threads: 3 }])),
  };
  const defer = (promise: Promise<unknown>) => {
    deferred = [...deferred, promise];
  };
  const request = () => createSharedCounts({ counts, answers, now: () => clock.now, defer });
  const settle = async () => {
    for (const promise of deferred) await promise;
  };
  return { answers, counts, clock, request, settle };
};

let logged = vi.spyOn(console, 'error');
beforeEach(() => {
  logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
});
afterEach(() => vi.restoreAllMocks());

describe('sharedCounts.postsPerThread', () => {
  it('counts the window up to now and keeps the count for a minute, after the response', async () => {
    const { request, counts, answers } = setup();

    expect(await request().postsPerThread('24h')).toEqual(ok({ until: NOW, counts: FIRST }));
    expect(counts.postsPerThread.mock.calls).toEqual([[NOW - DAY, NOW]]);
    expect(answers.put.mock.calls).toEqual([['posts-24h', JSON.stringify({ until: NOW, counts: FIRST }), 60]]);
  });

  it('answers another request within the minute from the same count, with the end it was counted at', async () => {
    const { request, counts, clock } = setup();
    await request().postsPerThread('24h');
    clock.now = NOW + SHARED_FOR_MS - 1;

    expect(await request().postsPerThread('24h')).toEqual(ok({ until: NOW, counts: FIRST }));
    expect(counts.postsPerThread).toHaveBeenCalledOnce();
  });

  it.each([
    ['a minute old, even when the cache still has it', SHARED_FOR_MS],
    ['from a clock ahead of ours', -1],
  ])('counts again when the count is %s', async (_name, elapsed) => {
    const { request, clock } = setup();
    await request().postsPerThread('24h');
    clock.now = NOW + elapsed;

    expect(await request().postsPerThread('24h')).toEqual(ok({ until: NOW + elapsed, counts: LATER }));
  });

  it('answers a count taken in the same millisecond', async () => {
    const { request } = setup();
    await request().postsPerThread('24h');

    expect(await request().postsPerThread('24h')).toEqual(ok({ until: NOW, counts: FIRST }));
  });

  it('keeps the windows apart', async () => {
    const { request, counts } = setup();
    await request().postsPerThread('24h');

    expect(await request().postsPerThread('1h')).toEqual(ok({ until: NOW, counts: LATER }));
    expect(counts.postsPerThread.mock.calls[1]).toEqual([NOW - DAY / 24, NOW]);
  });

  it.each(['not json', '{}', '{"until":1700000000000,"counts":[{"id":"A"}]}', 'null'])('counts again over a stored %j', async (text) => {
    const { request, answers } = setup();
    answers.get.mockReturnValue(okAsync(text));

    expect(await request().postsPerThread('24h')).toEqual(ok({ until: NOW, counts: FIRST }));
  });

  it('never shares a failed count', async () => {
    const { request, counts, answers } = setup();
    const outage = new StorageUnavailableError();
    counts.postsPerThread.mockReset().mockReturnValueOnce(errAsync(outage)).mockReturnValue(okAsync(LATER));

    expect(await request().postsPerThread('24h')).toEqual(err(outage));
    expect(answers.put).not.toHaveBeenCalled();
    expect(await request().postsPerThread('24h')).toEqual(ok({ until: NOW, counts: LATER }));
  });

  it('counts for itself when the cache fails, and logs why', async () => {
    const { request, answers, settle } = setup();
    const cause = new Error('no cache');
    answers.get.mockReturnValue(errAsync(new StorageUnavailableError({ cause })));
    answers.put.mockReturnValue(errAsync(new StorageUnavailableError({ cause })));

    expect(await request().postsPerThread('24h')).toEqual(ok({ until: NOW, counts: FIRST }));
    await settle();
    expect(logged.mock.calls).toEqual([
      ['[shared-counts] read failed', cause],
      ['[shared-counts] write failed', cause],
    ]);
  });
});

describe('sharedCounts.postsPerThreadUntil (a later page)', () => {
  it('takes the shared count that ends where the cursor says', async () => {
    const { request, counts, clock } = setup();
    await request().postsPerThread('24h');
    clock.now = NOW + 5;

    expect(await request().postsPerThreadUntil('24h', NOW)).toEqual(ok({ until: NOW, counts: FIRST }));
    expect(counts.postsPerThread).toHaveBeenCalledOnce();
  });

  it('counts the cursor’s own window otherwise, and keeps the shared count as it is', async () => {
    const { request, counts, answers } = setup();
    await request().postsPerThread('24h');

    expect(await request().postsPerThreadUntil('24h', NOW - 9)).toEqual(ok({ until: NOW - 9, counts: LATER }));
    expect(counts.postsPerThread.mock.calls[1]).toEqual([NOW - 9 - DAY, NOW - 9]);
    expect(answers.put).toHaveBeenCalledOnce();
  });

  it('counts the cursor’s window when nothing is shared', async () => {
    const { request, answers } = setup();

    expect(await request().postsPerThreadUntil('24h', NOW - 9)).toEqual(ok({ until: NOW - 9, counts: FIRST }));
    expect(answers.put).not.toHaveBeenCalled();
  });
});

describe('sharedCounts.threadsPerBoard', () => {
  it('counts once a minute, apart from the posts', async () => {
    const { request, counts, answers, clock } = setup();

    expect(await request().threadsPerBoard()).toEqual(ok([{ slug: 'news', threads: 3 }]));
    expect(await request().threadsPerBoard()).toEqual(ok([{ slug: 'news', threads: 3 }]));
    expect(counts.threadsPerBoard).toHaveBeenCalledOnce();
    expect(answers.put.mock.calls.map(([key]) => key)).toEqual(['threads']);

    clock.now = NOW + SHARED_FOR_MS;
    await request().threadsPerBoard();
    expect(counts.threadsPerBoard).toHaveBeenCalledTimes(2);
  });
});
