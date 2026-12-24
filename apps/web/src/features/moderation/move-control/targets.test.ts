import type { BoardSlug, ThreadID } from '@bot-2ch/domain/model';
import { QueryClient, QueryObserver } from '@tanstack/react-query';
import { describe, expect, it, vi } from 'vitest';
import { THREAD_ID, board, thread, visiblePost } from '../../../server/domain.fixture';
import { type ApiFetch, createApiClient } from '../../api/client';
import { boardQueryKey } from '../../api/queries';
import { threadListKey } from '../../board/cache';
import { sharesKey } from '../../share/cache';
import { type ThreadPostsData, latestThread, threadPostsKey } from '../../thread/cache';
import type { Move, MoveState } from './machine';
import { destinationsOf, rereadBoards, relocate, sendMove, submittable } from './targets';

const from = 'news' as BoardSlug;
const to = 'tech' as BoardSlug;
const elsewhere = 'food' as BoardSlug;
const threadID: ThreadID = THREAD_ID;
const move: Move = { threadID, from, to, reason: 'wrong board' };

const textOf = (input: RequestInfo | URL): string => (input instanceof Request ? input.url : String(input));

describe('sendMove', () => {
  it('posts the destination and the reason with the CSRF header', async () => {
    const fetch = vi.fn<ApiFetch>(async () => new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } }));

    await sendMove(createApiClient(fetch), move);

    expect(fetch).toHaveBeenCalledOnce();
    const [input, init] = fetch.mock.calls[0] ?? [];
    expect(input === undefined ? undefined : textOf(input)).toBe(`/api/threads/${threadID}/move`);
    expect(init?.method).toBe('POST');
    expect(init?.body).toBe(JSON.stringify({ board: to, reason: 'wrong board' }));
    expect(new Headers(init?.headers).get('x-bot2ch-csrf')).toBe('1');
  });
});

const activity = (slug: BoardSlug, title: string) => ({ board: { ...board, slug, title }, threadCount: 1 });
const ALL = [activity(to, '技術'), activity(from, 'ニュース'), activity(elsewhere, '料理')];
const listed = {
  kind: 'listed',
  options: [
    { id: 'tech', label: '技術 /tech/' },
    { id: 'food', label: '料理 /food/' },
  ],
} as const;

describe('destinationsOf', () => {
  it('offers every board but the one the thread is on, in order, as title and slug', () => {
    expect(destinationsOf({ isFetchedAfterMount: true, data: ALL }, from)).toEqual(listed);
  });

  it('keeps offering the boards it has when reading them again failed', () => {
    expect(destinationsOf({ isFetchedAfterMount: true, data: ALL }, from)).toEqual(listed);
  });

  it.each([
    ['pending', { isFetchedAfterMount: false, data: undefined }, 'loading'],
    ['failed', { isFetchedAfterMount: true, data: undefined }, 'failed'],
    ['only the thread’s own board', { isFetchedAfterMount: true, data: [activity(from, 'ニュース')] }, 'none'],
    ['no board at all', { isFetchedAfterMount: true, data: [] }, 'none'],
  ] as const)('%s: %o', (_name, query, kind) => {
    expect(destinationsOf(query, from)).toEqual({ kind });
  });
});

describe('submittable', () => {
  const editing = (destination: BoardSlug, reason = 'wrong board'): MoveState => ({ kind: 'editing', target: { threadID, from }, input: { to: destination, reason } });
  const offered = destinationsOf({ isFetchedAfterMount: true, data: ALL }, from);

  it('takes a destination that is offered', () => {
    expect(submittable(editing(to), offered)).toBe(true);
  });

  it('takes an offered destination again after a failure', () => {
    const failed: MoveState = { kind: 'failed', target: { threadID, from }, input: { to, reason: 'wrong board' }, failure: 'unavailable', reread: 'none' };
    expect(submittable(failed, offered)).toBe(true);
  });

  it('refuses one that left the list', () => {
    expect(submittable(editing('gone' as BoardSlug), offered)).toBe(false);
  });

  it('refuses what the machine refuses', () => {
    expect(submittable(editing(to, ' '), offered)).toBe(false);
  });

  it.each(['loading', 'failed', 'none'] as const)('refuses while the list is %s', (kind) => {
    expect(submittable(editing(to), { kind })).toBe(false);
  });

  it('refuses in a state with nothing to send', () => {
    expect(submittable({ kind: 'idle' }, offered)).toBe(false);
  });
});

describe('rereadBoards', () => {
  it('reads the board list on screen again, and nothing else', async () => {
    const cache = new QueryClient();
    const boards = vi.fn<() => Promise<never[]>>(async () => []);
    const other = vi.fn<() => Promise<never[]>>(async () => []);
    const watch = (queryKey: readonly string[], queryFn: () => Promise<never[]>) => new QueryObserver(cache, { queryKey, queryFn, staleTime: Number.POSITIVE_INFINITY }).subscribe(() => undefined);
    const stops = [watch(['activity', 'boards'], boards), watch(['viewer'], other)];
    await expect.poll(() => cache.isFetching()).toBe(0);

    rereadBoards(cache);

    await expect.poll(() => boards.mock.calls.length).toBe(2);
    expect(other).toHaveBeenCalledOnce();
    for (const stop of stops) stop();
  });
});

const isStale = (cache: QueryClient, key: readonly unknown[]): boolean | undefined => cache.getQueryState(key)?.isInvalidated;

const moved: ThreadPostsData = { pages: [{ thread: { ...thread, board: from }, posts: [visiblePost], nextAfterNo: null, nextBeforeNo: null }], pageParams: [{ kind: 'head' }] };

const STALE = [
  ['the board it left', boardQueryKey(from)],
  ['the board it went to', boardQueryKey(to)],
  ['the rankings', ['hot', '24h', null, null, null, 8]],
  ['the board activity', ['activity', 'boards']],
  ['the published threads', sharesKey],
  ['a search', ['search', 'q', null]],
  ['a trip’s posts', ['trip', 'AbCdEfGhIj', 'posts']],
  ['the calls to a trip', ['trip', 'AbCdEfGhIj', 'mentions']],
] as const;

const LISTS = [threadListKey(from, 'bump'), threadListKey(from, 'new'), threadListKey(to, 'bump'), threadListKey(to, 'new')];
const UNTOUCHED = [threadListKey(elsewhere, 'bump'), boardQueryKey(elsewhere), ['viewer'], ['thread', threadID, 'share'], ['thread', threadID, 'digest']] as const;

const seeded = (): QueryClient => {
  const cache = new QueryClient();
  cache.setQueryData(threadPostsKey(threadID), moved);
  for (const key of [...LISTS, ...UNTOUCHED, ...STALE.map(([, key]) => key)]) cache.setQueryData(key, []);
  return cache;
};

describe('relocate', () => {
  it('drops the thread lists of both boards', () => {
    const cache = seeded();

    relocate(cache, move);

    expect(LISTS.map((key) => cache.getQueryData(key))).toEqual([undefined, undefined, undefined, undefined]);
  });

  it('leaves a list that is on screen, for the board room to fix', () => {
    const cache = seeded();
    const stop = new QueryObserver(cache, { queryKey: threadListKey(from, 'bump'), queryFn: async () => [], staleTime: Number.POSITIVE_INFINITY }).subscribe(() => undefined);

    relocate(cache, move);

    expect(cache.getQueryData(threadListKey(from, 'bump'))).toEqual([]);
    stop();
  });

  it.each(STALE)('marks %s stale', (_name, key) => {
    const cache = seeded();

    relocate(cache, move);

    expect(isStale(cache, key)).toBe(true);
    expect(cache.getQueryData(key)).toEqual([]);
  });

  it('does not read anything again on the spot', () => {
    const cache = seeded();
    const read = vi.fn<() => Promise<never[]>>(async () => []);
    const stop = new QueryObserver(cache, { queryKey: ['activity', 'boards'], queryFn: read, staleTime: Number.POSITIVE_INFINITY }).subscribe(() => undefined);

    relocate(cache, move);

    expect(read).not.toHaveBeenCalled();
    stop();
  });

  it('leaves what names no board of the two', () => {
    const cache = seeded();

    relocate(cache, move);

    expect(UNTOUCHED.map((key) => isStale(cache, key))).toEqual(UNTOUCHED.map(() => false));
  });

  it('puts the cached thread on its new board', () => {
    const cache = seeded();

    relocate(cache, move);

    const data = cache.getQueryData<ThreadPostsData>(threadPostsKey(threadID));
    expect(data === undefined ? undefined : latestThread(data)?.board).toBe(to);
  });

  it('adds no thread cache where there was none', () => {
    const cache = new QueryClient();

    relocate(cache, move);

    expect(cache.getQueryState(threadPostsKey(threadID))).toBeUndefined();
  });
});
