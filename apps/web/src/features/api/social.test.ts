// @vitest-environment jsdom
import type { MentionSince } from '@bot-2ch/domain/mention-feed';
import { QueryClient, QueryObserver, type QueryObserverOptions } from '@tanstack/react-query';
import { describe, expect, it, onTestFinished, vi } from 'vitest';
import { SLUG } from '../../server/domain.fixture';
import { ApiError, type ApiFetch, createApiClient } from './client';
import { topicsQueryOptions } from './queries';
import { boardActivityQueryOptions, HOT_REFRESH_MS, hotQueryOptions, tripMentionsQueryOptions, tripPostsQueryOptions } from './social';

const TRIP = 'AbCdEfGhIj';

const urlText = (input: RequestInfo | URL | undefined): string => (input instanceof Request ? input.url : String(input instanceof URL ? input.href : input));

const setup = (body: unknown, status = 200) => {
  const fetch = vi.fn<ApiFetch>(async () => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } }));
  return { client: createApiClient(fetch), urls: () => fetch.mock.calls.map(([input]) => urlText(input)), queryClient: new QueryClient({ defaultOptions: { queries: { retry: false } } }) };
};

describe('hot threads', () => {
  it.each([
    ['the ranking', (client: ReturnType<typeof createApiClient>) => hotQueryOptions(client, { window: '24h', sort: 'momentum' })],
    ['the boards', boardActivityQueryOptions],
    ['the current topics', topicsQueryOptions],
  ])('refreshes %s every minute, but not before the Retry-After of a refusal', async (_name, optionsOf) => {
    vi.useFakeTimers();
    onTestFinished(() => void vi.useRealTimers());
    const fetch = vi.fn<ApiFetch>(async () => new Response('{"error":"RATE_LIMITED"}', { status: 429, headers: { 'content-type': 'application/json', 'retry-after': '150' } }));
    fetch.mockImplementationOnce(async () => new Response('{"boards":[]}', { headers: { 'content-type': 'application/json' } }));
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    onTestFinished(new QueryObserver<unknown>(queryClient, optionsOf(createApiClient(fetch)) as object as QueryObserverOptions).subscribe(() => undefined));

    await vi.advanceTimersByTimeAsync(HOT_REFRESH_MS + 1);
    expect(fetch).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(149_000);
    expect(fetch).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(2_000);
    expect(fetch).toHaveBeenCalledTimes(3);
  });

  it('keys on every filter, asks the API once per key and refreshes an unqueried ranking every minute', async () => {
    const body = { window: '24h', sort: 'latest', threads: [], nextCursor: null };
    const { client, urls, queryClient } = setup(body);
    const options = hotQueryOptions(client, { window: '1h', sort: 'latest', query: 'abc', board: SLUG, limit: 5 });

    expect(options.queryKey).toEqual(['hot', '1h', 'latest', 'abc', SLUG, 5]);
    expect(HOT_REFRESH_MS).toBe(60_000);
    expect(await queryClient.fetchQuery(options)).toEqual(body);
    expect(hotQueryOptions(client, { window: '24h', sort: 'momentum' }).queryKey).toEqual(['hot', '24h', 'momentum', null, null, null]);
    await queryClient.fetchQuery(hotQueryOptions(client, { window: '24h', sort: 'momentum' }));
    expect(urls()).toEqual(['/api/hot?window=1h&sort=latest&query=abc&board=news&limit=5', '/api/hot?window=24h&sort=momentum']);
  });

  it.each<[string, { readonly window: '24h' | '7d'; readonly sort: 'momentum'; readonly query?: string }, Record<string, unknown>]>([
    [
      'a title query: fetched only when asked for, since each fetch spends a search',
      { window: '24h', sort: 'momentum', query: 'abc' },
      { refetchInterval: false, staleTime: Number.POSITIVE_INFINITY, refetchOnWindowFocus: false, refetchOnMount: false },
    ],
    [
      'the week: likewise, since each fetch spends a search',
      { window: '7d', sort: 'momentum' },
      { refetchInterval: false, staleTime: Number.POSITIVE_INFINITY, refetchOnWindowFocus: false, refetchOnMount: false },
    ],
    [
      'no title query: the timer and the defaults',
      { window: '24h', sort: 'momentum' },
      { refetchInterval: expect.any(Function), staleTime: undefined, refetchOnWindowFocus: undefined, refetchOnMount: undefined },
    ],
  ])('refreshes %s', (_name, params, expected) => {
    const { client } = setup({});
    const options = hotQueryOptions(client, params);

    expect({ refetchInterval: options.refetchInterval, staleTime: options.staleTime, refetchOnWindowFocus: options.refetchOnWindowFocus, refetchOnMount: options.refetchOnMount }).toEqual(expected);
  });

  it('throws an ApiError on a failed answer', async () => {
    const { client, queryClient } = setup({ error: 'RATE_LIMITED' }, 429);

    await expect(queryClient.fetchQuery(hotQueryOptions(client, { window: '24h', sort: 'momentum' }))).rejects.toEqual(new ApiError(429, 'RATE_LIMITED'));
  });
});

describe('board activity', () => {
  it('loads the board rows', async () => {
    const body = { boards: [] };
    const { client, urls, queryClient } = setup(body);

    expect(boardActivityQueryOptions(client).queryKey).toEqual(['activity', 'boards']);
    expect(await queryClient.fetchQuery(boardActivityQueryOptions(client))).toEqual([]);
    expect(urls()).toEqual(['/api/activity/boards']);
  });

  it('throws an ApiError on a failed answer', async () => {
    const { client, queryClient } = setup({ error: 'STORAGE_UNAVAILABLE' }, 503);

    await expect(queryClient.fetchQuery(boardActivityQueryOptions(client))).rejects.toEqual(new ApiError(503, 'STORAGE_UNAVAILABLE'));
  });
});

describe('a trip page', () => {
  it('pages the trip posts by cursor', async () => {
    const { client, urls, queryClient } = setup({ posts: [], nextCursor: 'l1_5' });
    const options = tripPostsQueryOptions(client, TRIP);

    expect(options.queryKey).toEqual(['trip', TRIP, 'posts']);
    const data = await queryClient.fetchInfiniteQuery(options);
    expect(options.getNextPageParam(data.pages[0] ?? { posts: [], nextCursor: null }, data.pages, undefined, [undefined])).toBe('l1_5');
    expect(options.getNextPageParam({ posts: [], nextCursor: null }, [], undefined, [undefined])).toBeUndefined();
    await queryClient.fetchInfiniteQuery({ ...options, queryKey: ['trip', 'again', 'posts'] as const, initialPageParam: 'l1_5' });
    expect(urls()).toEqual([`/api/latest?trip=${TRIP}`, `/api/latest?trip=${TRIP}&cursor=l1_5`]);
  });

  it('pages the mentions of the trip by cursor', async () => {
    const { client, urls, queryClient } = setup({ mentions: [], nextCursor: 'mc1_1_0_2', nextSince: 'ms1_2' });
    const options = tripMentionsQueryOptions(client, TRIP);

    expect(options.queryKey).toEqual(['trip', TRIP, 'mentions']);
    const data = await queryClient.fetchInfiniteQuery(options);
    const empty = { mentions: [], nextCursor: null, nextSince: 'ms1_0' as MentionSince };
    expect(options.getNextPageParam(data.pages[0] ?? empty, data.pages, undefined, [undefined])).toBe('mc1_1_0_2');
    expect(options.getNextPageParam(empty, [], undefined, [undefined])).toBeUndefined();
    await queryClient.fetchInfiniteQuery({ ...options, queryKey: ['trip', 'again', 'mentions'] as const, initialPageParam: 'mc1_1_0_2' });
    expect(urls()).toEqual([`/api/mentions?trip=${TRIP}`, `/api/mentions?trip=${TRIP}&cursor=mc1_1_0_2`]);
  });

  it('throws an ApiError on a failed answer', async () => {
    const { client, queryClient } = setup({ error: 'VALIDATION_FAILED' }, 400);

    await expect(queryClient.fetchInfiniteQuery(tripPostsQueryOptions(client, TRIP))).rejects.toEqual(new ApiError(400, 'VALIDATION_FAILED'));
    await expect(queryClient.fetchInfiniteQuery(tripMentionsQueryOptions(client, TRIP))).rejects.toEqual(new ApiError(400, 'VALIDATION_FAILED'));
  });
});
