import type { BoardSlug, Post, PostNo, ThreadID } from '@bot-2ch/domain/model';
import { QueryClient, QueryObserver } from '@tanstack/react-query';
import { describe, expect, it, vi } from 'vitest';
import { THREAD_ID, thread, visiblePost } from '../../../server/domain.fixture';
import { type ApiFetch, createApiClient } from '../../api/client';
import { postQueryKey } from '../../api/queries';
import { threadListKey } from '../../board/cache';
import { type ThreadPostsData, findLoadedPost, latestThread, threadPostsKey } from '../../thread/cache';
import type { DeleteTarget } from './machine';
import { forgetDeleted, placeAfter, removeTarget } from './targets';

const slug = 'news' as BoardSlug;
const other = 'tech' as BoardSlug;
const threadID: ThreadID = THREAD_ID;
const no = 3 as PostNo;
const board: DeleteTarget = { kind: 'board', board: slug };
const oneThread: DeleteTarget = { kind: 'thread', threadID, board: slug };
const onePost: DeleteTarget = { kind: 'post', threadID, no };

const textOf = (input: RequestInfo | URL): string => (input instanceof Request ? input.url : String(input));
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

describe('removeTarget', () => {
  it.each<[string, DeleteTarget, string]>([
    ['a board', board, '/api/boards/news'],
    ['a thread', oneThread, `/api/threads/${threadID}`],
    ['a post', onePost, `/api/threads/${threadID}/posts/3`],
  ])('%s: sends DELETE with the reason and the CSRF header', async (_name, target, path) => {
    const fetch = vi.fn<ApiFetch>(async () => json({ deleted: {} }));

    await removeTarget(createApiClient(fetch), { target, reason: 'spam' });

    expect(fetch).toHaveBeenCalledOnce();
    const [input, init] = fetch.mock.calls[0] ?? [];
    expect(input === undefined ? undefined : textOf(input)).toBe(path);
    expect(init?.method).toBe('DELETE');
    expect(init?.body).toBe(JSON.stringify({ reason: 'spam' }));
    expect(new Headers(init?.headers).get('x-bot2ch-csrf')).toBe('1');
  });

  it.each<[string, DeleteTarget]>([
    ['a board', board],
    ['a thread', oneThread],
    ['a post', onePost],
  ])('%s: a refusal is thrown with its status', async (_name, target) => {
    const client = createApiClient(async () => json({ error: 'FORBIDDEN' }, 403));

    await expect(removeTarget(client, { target, reason: 'spam' })).rejects.toMatchObject({ status: 403 });
  });
});

const isStale = (cache: QueryClient, key: readonly unknown[]): boolean | undefined => cache.getQueryState(key)?.isInvalidated;

const HOT = ['hot', '24h', null, null, 8];
const ACTIVITY = ['activity', 'boards'];

const seeded = (): QueryClient => {
  const cache = new QueryClient();
  const post: Post = { ...visiblePost, no };
  const data: ThreadPostsData = { pages: [{ thread, posts: [{ ...post, no: 2 as PostNo }, post], nextAfterNo: null, nextBeforeNo: null }], pageParams: [{ kind: 'head' }] };
  cache.setQueryData(threadPostsKey(threadID), data);
  cache.setQueryData(postQueryKey(threadID, no), post);
  cache.setQueryData(HOT, {});
  cache.setQueryData(ACTIVITY, []);
  cache.setQueryData(['board', slug], {});
  cache.setQueryData(['board', other], {});
  cache.setQueryData(threadListKey(slug, 'bump'), {});
  cache.setQueryData(threadListKey(other, 'bump'), {});
  return cache;
};

describe('forgetDeleted', () => {
  it('a board: the board, its ranking and the board list are read again', () => {
    const cache = seeded();

    forgetDeleted(cache, { target: board, reason: 'spam' }, 9);

    expect([HOT, ACTIVITY, ['board', slug], ['board', other]].map((key) => isStale(cache, key))).toEqual([true, true, true, false]);
  });

  it('a board: reads nothing on the page that is going away', () => {
    const cache = seeded();
    const queryFn = vi.fn<() => Promise<unknown>>(async () => ({}));
    const stop = new QueryObserver(cache, { queryKey: ['board', slug], queryFn, staleTime: Number.POSITIVE_INFINITY }).subscribe(() => undefined);

    forgetDeleted(cache, { target: board, reason: 'spam' }, 9);

    expect(queryFn).not.toHaveBeenCalled();
    stop();
  });

  it('a thread: its board lists it no more, and the thread itself shows as deleted', () => {
    const cache = seeded();

    forgetDeleted(cache, { target: oneThread, reason: 'spam' }, 9);

    expect(cache.getQueryData(threadListKey(slug, 'bump'))).toBeUndefined();
    expect(cache.getQueryData(threadListKey(other, 'bump'))).toEqual({});
    expect(cache.getQueryData(['board', slug])).toEqual({});
    expect([HOT, ACTIVITY].map((key) => isStale(cache, key))).toEqual([true, true]);
    const data = cache.getQueryData<ThreadPostsData>(threadPostsKey(threadID));
    expect(data === undefined ? undefined : latestThread(data)?.state).toEqual({ kind: 'deleted', deletedAt: 9 });
  });

  it('a post: shows as deleted in the thread and in its preview, and nothing else changes', () => {
    const cache = seeded();

    forgetDeleted(cache, { target: onePost, reason: 'spam' }, 9);

    const gone = { kind: 'deleted', deletedAt: 9, reason: 'spam' };
    const data = cache.getQueryData<ThreadPostsData>(threadPostsKey(threadID));
    expect(findLoadedPost(data, 3)?.state).toEqual(gone);
    expect(findLoadedPost(data, 2)?.state).toEqual(visiblePost.state);
    expect(cache.getQueryData<Post>(postQueryKey(threadID, no))?.state).toEqual(gone);
    expect([HOT, ACTIVITY].map((key) => isStale(cache, key))).toEqual([false, false]);
  });

  it.each<[string, DeleteTarget]>([
    ['a thread', oneThread],
    ['a post', onePost],
  ])('%s: leaves an empty cache empty', (_name, target) => {
    const cache = new QueryClient();

    forgetDeleted(cache, { target, reason: 'spam' }, 9);

    expect(cache.getQueryData(threadPostsKey(threadID))).toBeUndefined();
    expect(cache.getQueryData(postQueryKey(threadID, no))).toBeUndefined();
  });

  it('a post outside the loaded pages changes nothing in them', () => {
    const cache = seeded();
    const before = cache.getQueryData<ThreadPostsData>(threadPostsKey(threadID));

    forgetDeleted(cache, { target: { kind: 'post', threadID, no: 90 as PostNo }, reason: 'spam' }, 9);

    expect(cache.getQueryData(threadPostsKey(threadID))).toEqual(before);
  });
});

describe('placeAfter', () => {
  it.each<[string, DeleteTarget, unknown]>([
    ['a board: the list of boards', board, { to: '/' }],
    ['a thread: its board', oneThread, { to: '/$board', params: { board: slug } }],
    ['a post: where the reader is', onePost, undefined],
  ])('%s', (_name, target, expected) => {
    expect(placeAfter(target)).toEqual(expected);
  });
});
