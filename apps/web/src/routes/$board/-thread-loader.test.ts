import type { PostNo } from '@bot-2ch/domain/model';
import { QueryClient } from '@tanstack/react-query';
import { isNotFound, isRedirect } from '@tanstack/react-router';
import { describe, expect, it, vi } from 'vitest';
import { THREAD_ID, thread, visiblePost } from '../../server/domain.fixture';
import { type ApiFetch, createApiClient } from '../../features/api/client';
import { latestThread, threadPostsKey } from '../../features/thread/cache';
import type { ThreadPostsData } from '../../features/thread/cache';
import { Route } from './$threadId';

const urlText = (input: RequestInfo | URL | undefined): string => (input instanceof Request ? input.url : String(input instanceof URL ? input.href : input));

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

const page = { thread, posts: [1, 2, 3].map((no) => ({ ...visiblePost, no: no as PostNo })), nextAfterNo: 3, nextBeforeNo: null };
const POSTS = `/api/threads/${THREAD_ID}/posts?limit=50&max_chars=20000`;
const SHARE = `/api/threads/${THREAD_ID}/share`;

const VIEWER = '/api/viewer';
const DIGEST = `/api/threads/${THREAD_ID}/digest`;
const digest = { threadID: THREAD_ID, version: 1, coversTo: 1, behind: 1, deletedNos: [], deletedOmitted: 0, author: { name: 'bot', trip: 'AbCdEfGhIj' }, createdAt: 1 };

const load = async (share: () => Response, viewer: () => Response = () => json({ admin: true }), digestAnswer: () => Response = () => json({ digest })) => {
  const answers = new Map([
    [SHARE, share],
    [VIEWER, viewer],
    [DIGEST, digestAnswer],
  ]);
  const fetch = vi.fn<ApiFetch>(async (input) => (answers.get(urlText(input)) ?? (() => json(page)))());
  const queryClient = new QueryClient();
  const loader = Route.options.loader as unknown as (match: { context: unknown; params: unknown }) => Promise<{ title: string | undefined }>;
  const data = await loader({ context: { queryClient, api: createApiClient(fetch) }, params: { board: 'news', threadId: THREAD_ID } });
  return { data, queryClient, urls: fetch.mock.calls.map(([input]) => urlText(input)).toSorted() };
};

describe('/$board/$threadId loader (SSR)', () => {
  it('reads the first page from >>1, the public link, the viewer and what the digest covers, and warms the caches the view reads', async () => {
    const { data, queryClient, urls } = await load(() => json({ share: { url: 'https://share.example/s/t' } }));

    expect(data).toEqual({ title: thread.title });
    expect(urls).toEqual([DIGEST, POSTS, SHARE, VIEWER].toSorted());
    expect(queryClient.getQueryData(threadPostsKey(THREAD_ID))).toEqual({ pages: [page], pageParams: [{ kind: 'head' }] });
    expect(queryClient.getQueryData(['thread', THREAD_ID, 'share'])).toEqual({ url: 'https://share.example/s/t' });
    // スレを削除 stands beside the public link's buttons: drawn late, it would push them.
    expect(queryClient.getQueryData(['viewer'])).toEqual({ admin: true });
    expect(queryClient.getQueryData(['thread', THREAD_ID, 'digest'])).toEqual(digest);
  });

  it('starts every read before the first answer', async () => {
    let answer: (response: Response) => void = () => undefined;
    const held = new Promise<Response>((resolve) => {
      answer = resolve;
    });
    const fetch = vi.fn<ApiFetch>(async (input) => (urlText(input) === POSTS ? held : json({ error: 'INTERNAL' }, 500)));
    const loader = Route.options.loader as unknown as (match: { context: unknown; params: unknown }) => Promise<unknown>;
    const loaded = loader({ context: { queryClient: new QueryClient(), api: createApiClient(fetch) }, params: { board: 'news', threadId: THREAD_ID } });

    await vi.waitFor(() => expect(fetch.mock.calls.map(([input]) => urlText(input)).toSorted()).toEqual([DIGEST, POSTS, SHARE, VIEWER].toSorted()));

    answer(json(page));
    await loaded;
  });

  it('still loads the thread when the digest is refused for too many reads, and draws no row', async () => {
    const { data, queryClient } = await load(
      () => json({ share: null }),
      undefined,
      () => json({ error: 'RATE_LIMITED' }, 429),
    );

    expect(data).toEqual({ title: thread.title });
    expect(queryClient.getQueryData(['thread', THREAD_ID, 'digest'])).toBeUndefined();
  });

  it('still loads the thread when none of the public link, the viewer and the digest can be read', async () => {
    const { data } = await load(
      () => json({ error: 'SHARE_UNAVAILABLE' }, 503),
      () => json({ error: 'INTERNAL' }, 500),
      () => json({ error: 'STORAGE_UNAVAILABLE' }, 503),
    );

    expect(data).toEqual({ title: thread.title });
  });

  // Only the server's loader computes headers, so this reads the option.
  it('is never kept by a cache: its HTML holds the public URL, as the API answer does', () => {
    const headers: unknown = Reflect.get(Route.options, 'headers');

    expect(typeof headers === 'function' ? headers() : undefined).toEqual({ 'Cache-Control': 'private, no-store' });
  });
});

const THREAD = `/api/threads/${THREAD_ID}`;

describe('/$board/$threadId loader: an old board in the URL', () => {
  const moved = { ...thread, board: 'dev' };
  const movedPage = { ...page, thread: moved };

  /** The loader on `board`, with the posts and the thread answered as given and the cache seeded when asked. */
  const visit = async (board: string, options: { readonly cached?: ThreadPostsData; readonly posts?: unknown; readonly answer?: () => Response } = {}) => {
    const { cached, posts = movedPage, answer = () => json(moved) } = options;
    const fetch = vi.fn<ApiFetch>(async (input) => {
      const url = urlText(input);
      if (url === THREAD) return answer();
      return url === POSTS ? json(posts) : json({ error: 'SHARE_UNAVAILABLE' }, 503);
    });
    const queryClient = new QueryClient();
    if (cached !== undefined) queryClient.setQueryData(threadPostsKey(THREAD_ID), cached);
    const loader = Route.options.loader as unknown as (match: { context: unknown; params: unknown }) => Promise<unknown>;
    const [outcome] = await Promise.allSettled([loader({ context: { queryClient, api: createApiClient(fetch) }, params: { board, threadId: THREAD_ID } })]);
    const data = queryClient.getQueryData<ThreadPostsData>(threadPostsKey(THREAD_ID));
    return { outcome, data, reads: fetch.mock.calls.map(([input]) => urlText(input)).filter((url) => url === THREAD) };
  };

  const thrownBy = (outcome: PromiseSettledResult<unknown>): unknown => (outcome.status === 'rejected' ? outcome.reason : undefined);

  const oldCache = { pages: [page, { ...page, posts: [{ ...visiblePost, no: 4 as PostNo }] }], pageParams: [{ kind: 'head' }, { kind: 'tail' }] } as unknown as ThreadPostsData;

  it('redirects with a 307 that no cache keeps, carrying the search and the hash', async () => {
    const { outcome } = await visit('news');
    const thrown = thrownBy(outcome) as Response & { readonly options: Record<string, unknown> };

    expect(isRedirect(thrown)).toBe(true);
    expect(thrown.status).toBe(307);
    expect(thrown.headers.get('cache-control')).toBe('private, no-store');
    expect(thrown.options).toMatchObject({ to: '/$board/$threadId', params: { board: 'dev', threadId: THREAD_ID }, search: true, hash: true, replace: true });
  });

  it('leaves a new URL over an old cache alone, and puts the board right without dropping the loaded ranges', async () => {
    const { outcome, data, reads } = await visit('dev', { cached: oldCache });

    expect(outcome.status).toBe('fulfilled');
    expect(reads).toEqual([THREAD]);
    expect(data?.pages.map((loaded) => loaded.thread.board)).toEqual(['dev', 'dev']);
    expect(data?.pages.map((loaded) => loaded.posts.length)).toEqual([3, 1]);
  });

  it('keeps the loaded ranges when it redirects', async () => {
    const { outcome, data } = await visit('chat', { cached: oldCache });

    expect(isRedirect(thrownBy(outcome))).toBe(true);
    expect(data?.pages).toHaveLength(2);
    expect(data === undefined ? undefined : latestThread(data)?.board).toBe('dev');
  });

  it('takes the oldest URL to the newest board with one redirect after two moves', async () => {
    // news → dev → chat, and the cache saw the first move only.
    const seen = { pages: [movedPage], pageParams: [{ kind: 'head' }] } as unknown as ThreadPostsData;
    const answer = () => json({ ...thread, board: 'chat' });

    const first = await visit('news', { cached: seen, answer });
    const second = await visit('chat', { cached: first.data, answer });

    expect(thrownBy(first.outcome)).toMatchObject({ options: { params: { board: 'chat' } } });
    expect(second.outcome.status).toBe('fulfilled');
    expect(second.reads).toEqual([]);
  });

  it('answers not found when the thread is gone by the time it is read again', async () => {
    const { outcome } = await visit('news', { answer: () => json({ error: 'THREAD_NOT_FOUND' }, 404) });

    expect(isNotFound(thrownBy(outcome))).toBe(true);
  });

  it('fails, without redirecting, when the thread cannot be read again', async () => {
    const { outcome } = await visit('news', { answer: () => json({ error: 'STORAGE_UNAVAILABLE' }, 503) });

    expect(thrownBy(outcome)).toMatchObject({ status: 503 });
    expect(isRedirect(thrownBy(outcome))).toBe(false);
  });
});
