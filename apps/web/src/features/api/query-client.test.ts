import { QueryClient } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from './client';
import { createQueryClient, isRefused, isWaitingOut, refusedWords, retryUnlessFinal, tryOnce, writeKeepingWait } from './query-client';

const refusal = new ApiError(429, 'RATE_LIMITED', 60);
const down = new ApiError(503, 'STORAGE_UNAVAILABLE');

describe('retryUnlessFinal', () => {
  it.each<[string, boolean, number, Error, boolean]>([
    ['a 404 at once', false, 0, new ApiError(404, 'BOARD_NOT_FOUND'), false],
    ['a refused read at once', false, 0, refusal, false],
    ['a refused read that names no wait', false, 0, new ApiError(429, 'RATE_LIMITED'), false],
    ['a 503 the first time', false, 0, down, true],
    ['a network failure the third time', false, 2, new TypeError('offline'), true],
    ['anything after three retries', false, 3, down, false],
    ['a 503 during SSR: the server keeps its default of no retry', true, 0, down, false],
    ['a network failure during SSR', true, 0, new TypeError('offline'), false],
  ])('%s', (_name, onServer, failureCount, error, expected) => {
    expect(retryUnlessFinal(onServer)(failureCount, error)).toBe(expected);
  });
});

describe('isRefused', () => {
  it.each([
    [refusal, true],
    [down, false],
    [Object.assign(new Error('x'), { status: 429 }), false],
    [null, false],
  ])('%s: %s', (error, expected) => {
    expect(isRefused(error)).toBe(expected);
  });
});

describe('refusedWords', () => {
  it.each<[string, unknown, string | undefined]>([
    ['a minute', refusal, '読み込みが多すぎます。1 分ほど待ってから、もう一度読み込んでください。'],
    ['under a minute', new ApiError(429, 'RATE_LIMITED', 59), '読み込みが多すぎます。59 秒ほど待ってから、もう一度読み込んでください。'],
    ['over a minute, rounded up', new ApiError(429, 'RATE_LIMITED', 61), '読み込みが多すぎます。2 分ほど待ってから、もう一度読み込んでください。'],
    ['no wait named', new ApiError(429, 'RATE_LIMITED'), '読み込みが多すぎます。少し待ってから、もう一度読み込んでください。'],
    ['another failure', down, undefined],
  ])('%s', (_name, error, expected) => {
    expect(refusedWords(error)).toBe(expected);
  });
});

describe('isWaitingOut', () => {
  beforeEach(() => void vi.useFakeTimers({ now: 100_000 }));
  afterEach(() => void vi.useRealTimers());

  it.each<[string, unknown, number, boolean]>([
    ['until the wait is over', refusal, 40_001, true],
    ['not once it is over', refusal, 40_000, false],
    ['for a minute when no wait was named', new ApiError(429, 'RATE_LIMITED'), 40_001, true],
    ['not after that minute', new ApiError(429, 'RATE_LIMITED'), 40_000, false],
    ['not when the wait named is none', new ApiError(429, 'RATE_LIMITED', 0), 100_000, false],
    ['not for another failure', new ApiError(503, 'STORAGE_UNAVAILABLE', 60), 100_000, false],
    ['not when the clock was set back past the refusal', refusal, 100_001, false],
    ['from the moment of the refusal', refusal, 100_000, true],
    ['not without a failure', null, 0, false],
  ])('%s', (_name, error, errorUpdatedAt, expected) => {
    expect(isWaitingOut({ state: { error, errorUpdatedAt } })).toBe(expected);
  });
});

describe('writeKeepingWait', () => {
  const failed = async (error: Error) => {
    const queryClient = new QueryClient();
    queryClient.setQueryData(['another entry, cached first'], 'other');
    queryClient.setQueryData(['list'], 'old');
    await queryClient.prefetchQuery({ queryKey: ['list'], queryFn: async () => Promise.reject(error), retry: false });
    return queryClient;
  };
  const write = (queryClient: QueryClient) => writeKeepingWait<string>(queryClient, ['list'], (cached) => `${cached} new`);

  it.each<[string, Error, 'error' | 'success']>([
    ['keeps a refusal whose wait lasts', refusal, 'error'],
    ['clears another failure, as a plain write does', down, 'success'],
  ])('%s', async (_name, error, status) => {
    const queryClient = await failed(error);

    write(queryClient);

    const state = queryClient.getQueryState(['list']);
    expect(state).toMatchObject({ data: 'old new', status, error: status === 'error' ? error : null });
    expect(state !== undefined && isWaitingOut({ state })).toBe(status === 'error');
  });

  it('writes an entry that was never read', () => {
    const queryClient = new QueryClient();
    writeKeepingWait<string>(queryClient, ['list'], () => 'new');
    expect(queryClient.getQueryData(['list'])).toBe('new');
  });
});

describe('createQueryClient', () => {
  it('gives each caller its own cache', () => {
    expect(createQueryClient()).toBeInstanceOf(QueryClient);
    expect(createQueryClient().getQueryCache()).not.toBe(createQueryClient().getQueryCache());
  });

  it.each(['refetchOnWindowFocus', 'refetchOnReconnect'] as const)('%s waits out a refusal, and else reads as the library does', async (option) => {
    const queryClient = createQueryClient();
    const decide = queryClient.getDefaultOptions().queries?.[option];
    const decided = async (key: string, error: Error) => {
      const queryFn = async () => Promise.reject(error);
      await queryClient.prefetchQuery({ queryKey: [key], queryFn, retry: false });
      const query = queryClient.getQueryCache().find({ queryKey: [key] });
      return typeof decide === 'function' && query !== undefined ? decide(query) : undefined;
    };

    expect(await decided('refused', refusal)).toBe(false);
    expect(await decided('down', down)).toBe(true);
  });

  // This suite runs in node, as the Worker does.
  it('retries nothing during SSR', async () => {
    const queryFn = vi.fn<() => Promise<string>>(async () => Promise.reject(down));

    await expect(createQueryClient().fetchQuery({ queryKey: ['x'], queryFn })).rejects.toBe(down);

    expect(queryFn).toHaveBeenCalledOnce();
  });
});

describe('tryOnce', () => {
  it('reads once whatever the client or the options say, and keeps the rest', async () => {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: 3, retryDelay: 0 } } });
    const queryFn = vi.fn<() => Promise<string>>(async () => Promise.reject(down));
    const options = tryOnce<{ readonly queryKey: readonly string[]; readonly queryFn: () => Promise<string>; readonly retry: boolean | number }>({ queryKey: ['x'], queryFn, retry: 2 });

    await expect(queryClient.fetchQuery(options)).rejects.toBe(down);

    expect(options.queryKey).toEqual(['x']);
    expect(queryFn).toHaveBeenCalledOnce();
  });
});
