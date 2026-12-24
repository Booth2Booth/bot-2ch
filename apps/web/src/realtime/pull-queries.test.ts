import { QueryClient, QueryObserver } from '@tanstack/react-query';
import { describe, expect, it, vi } from 'vitest';
import { ApiError } from '../features/api/client';
import { pullQueries } from './pull-queries';

const refusal = new ApiError(429, 'RATE_LIMITED', 60);
const BOARD = { queryKey: ['board'], exact: true } as const;
const LIST = { queryKey: ['board', 'threads'] } as const;

/** Both queries are on screen and hold data; `answers` decides every read after that. */
const shown = (answers: { readonly board: () => Promise<string>; readonly list: () => Promise<string> }) => {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Number.POSITIVE_INFINITY } } });
  const board = vi.fn<() => Promise<string>>(answers.board);
  const list = vi.fn<() => Promise<string>>(answers.list);
  queryClient.setQueryData(BOARD.queryKey, 'old');
  queryClient.setQueryData(LIST.queryKey, 'old');
  new QueryObserver(queryClient, { queryKey: BOARD.queryKey, queryFn: board }).subscribe(() => undefined);
  new QueryObserver(queryClient, { queryKey: LIST.queryKey, queryFn: list }).subscribe(() => undefined);
  return { queryClient, board, list };
};

const answer = async () => 'new';
const failing = (error: Error) => async () => Promise.reject(error);

describe('pullQueries', () => {
  it('reads each query once and has nothing more to pull', async () => {
    const { queryClient, board, list } = shown({ board: answer, list: answer });

    await expect(pullQueries(queryClient, [BOARD, LIST])).resolves.toEqual({ hasMore: false });

    expect([board.mock.calls.length, list.mock.calls.length]).toEqual([1, 1]);
    expect(queryClient.getQueryData(LIST.queryKey)).toBe('new');
  });

  it('fails on a refusal, also one that names no wait, and leaves the queries after it', async () => {
    const unnamed = new ApiError(429, 'RATE_LIMITED');
    const { queryClient, list } = shown({ board: failing(unnamed), list: answer });

    await expect(pullQueries(queryClient, [BOARD, LIST])).rejects.toBe(unnamed);

    expect(list).not.toHaveBeenCalled();
  });

  it('while one query waits out its refusal fails with it and reads none', async () => {
    const { queryClient, board, list } = shown({ board: answer, list: failing(refusal) });
    await expect(pullQueries(queryClient, [BOARD, LIST])).rejects.toBe(refusal);

    await expect(pullQueries(queryClient, [BOARD, LIST])).rejects.toBe(refusal);

    expect([board.mock.calls.length, list.mock.calls.length]).toEqual([1, 1]);
  });

  it('settles on any other failure, which its view shows, and reads the rest', async () => {
    const gone = new ApiError(404, 'NOT_FOUND');
    const { queryClient, list } = shown({ board: failing(gone), list: answer });

    await expect(pullQueries(queryClient, [BOARD, LIST])).resolves.toEqual({ hasMore: false });

    expect(queryClient.getQueryState(BOARD.queryKey)?.error).toBe(gone);
    expect(list).toHaveBeenCalledOnce();
  });
});
