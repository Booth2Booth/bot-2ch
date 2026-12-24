// @vitest-environment jsdom
import { QueryClient, QueryClientProvider, QueryObserver } from '@tanstack/react-query';
import { act, cleanup, renderHook } from '@testing-library/react';
import { createElement } from 'react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../features/api/client';
import { thread } from '../server/domain.fixture';
import { refetchUnlessWaiting } from '../features/api/query-client';
import { FakeSocket, socketFactory } from './fake-socket.fixture';
import { useBoardRefresh } from './use-board-refresh';

let sockets: ReturnType<typeof socketFactory>['sockets'];
let openSocket: ReturnType<typeof socketFactory>['openSocket'];

const wrapper = (client: QueryClient) =>
  function Wrapper({ children }: { readonly children: ReactNode }) {
    return createElement(QueryClientProvider, { client }, children);
  };

beforeEach(() => {
  ({ sockets, openSocket } = socketFactory());
  vi.useFakeTimers();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('useBoardRefresh', () => {
  const key = ['hot', '24h', null, 'news', 50] as const;

  it('follows the board room and marks the list stale on each frame (signal + pull)', () => {
    const client = new QueryClient();
    client.setQueryData(key, { window: '24h', threads: [] });
    const invalidate = vi.spyOn(client, 'invalidateQueries');

    renderHook(() => useBoardRefresh({ board: thread.board, queryKey: key, openSocket }), { wrapper: wrapper(client) });
    expect(sockets()[0]?.url).toBe('ws://localhost:3000/ws/boards/news');
    act(() => sockets()[0]?.fire('message', JSON.stringify({ type: 'threads', upserted: [thread], deleted: [] })));

    expect(invalidate).toHaveBeenCalledWith({ queryKey: key, predicate: refetchUnlessWaiting });
    expect(client.getQueryState(key)?.isInvalidated).toBe(true);
  });

  it('pulls the list once when the socket opens', async () => {
    const client = new QueryClient();
    const invalidate = vi
      .spyOn(client, 'invalidateQueries')
      .mockResolvedValueOnce(undefined)
      .mockReturnValue(new Promise<void>(() => undefined));

    renderHook(() => useBoardRefresh({ board: thread.board, queryKey: key, openSocket }), { wrapper: wrapper(client) });
    act(() => sockets()[0]?.fire('open'));
    await act(async () => {
      for (let i = 0; i < 5; i += 1) await Promise.resolve();
    });

    expect(invalidate.mock.calls).toEqual([[{ queryKey: key }, { throwOnError: true }]]);
  });

  it('keeps one pull in flight: an online event while it runs only marks a follow-up', async () => {
    const client = new QueryClient();
    const invalidate = vi.spyOn(client, 'invalidateQueries').mockReturnValue(new Promise<void>(() => undefined));

    renderHook(() => useBoardRefresh({ board: thread.board, queryKey: key, openSocket }), { wrapper: wrapper(client) });
    act(() => sockets()[0]?.fire('open'));
    await act(async () => {
      for (let i = 0; i < 5; i += 1) await Promise.resolve();
    });
    act(() => {
      window.dispatchEvent(new Event('online'));
    });
    await act(async () => {
      for (let i = 0; i < 5; i += 1) await Promise.resolve();
    });

    expect(invalidate).toHaveBeenCalledOnce();
  });

  it('leaves a refused read alone until its Retry-After: neither a pull nor a signal repeats it (issue #141)', async () => {
    const client = new QueryClient();
    const read = vi.fn<() => Promise<never>>(async () => Promise.reject(new ApiError(429, 'RATE_LIMITED', 60)));
    const leave = new QueryObserver(client, { queryKey: key, queryFn: read, retry: false }).subscribe(() => undefined);
    renderHook(() => useBoardRefresh({ board: thread.board, queryKey: key, openSocket }), { wrapper: wrapper(client) });
    await act(async () => vi.advanceTimersByTimeAsync(0));

    act(() => sockets()[0]?.fire('open'));
    act(() => sockets()[0]?.fire('message', JSON.stringify({ type: 'threads', upserted: [thread], deleted: [] })));
    await act(async () => vi.advanceTimersByTimeAsync(59_000));
    expect(read).toHaveBeenCalledOnce();

    await act(async () => vi.advanceTimersByTimeAsync(46_000));
    expect(read).toHaveBeenCalledTimes(2);
    leave();
  });

  it('reads the refused list again soon after its Retry-After, without waiting for a signal or the next tick', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.5);
    const client = new QueryClient();
    const read = vi.fn<() => Promise<string>>(async () => Promise.reject(new ApiError(429, 'RATE_LIMITED', 60)));
    const leave = new QueryObserver(client, { queryKey: key, queryFn: read, retry: false }).subscribe(() => undefined);
    renderHook(() => useBoardRefresh({ board: thread.board, queryKey: key, openSocket }), { wrapper: wrapper(client) });
    await act(async () => vi.advanceTimersByTimeAsync(0));
    read.mockImplementation(async () => 'ranking');

    act(() => sockets()[0]?.fire('open'));
    await act(async () => vi.advanceTimersByTimeAsync(76_000));

    expect(client.getQueryData(key)).toBe('ranking');
    expect(read).toHaveBeenCalledTimes(2);
    leave();
  });

  it('dials with WebSocket by default', () => {
    let made: readonly FakeSocket[] = [];
    vi.stubGlobal(
      'WebSocket',
      class extends FakeSocket {
        constructor(url: string) {
          super(url);
          made = [...made, this];
        }
      },
    );
    renderHook(() => useBoardRefresh({ board: thread.board, queryKey: key }), { wrapper: wrapper(new QueryClient()) });
    vi.unstubAllGlobals();

    expect(made.map((socket) => socket.url)).toEqual(['ws://localhost:3000/ws/boards/news']);
  });

  it('follows the other board when the filter changes', async () => {
    const client = new QueryClient();
    const { rerender } = renderHook(({ board }: { readonly board: typeof thread.board }) => useBoardRefresh({ board, queryKey: key, openSocket }), {
      wrapper: wrapper(client),
      initialProps: { board: thread.board },
    });

    rerender({ board: 'other' as typeof thread.board });
    await act(async () => {
      await Promise.resolve();
    });

    expect(sockets().map((socket) => [socket.url, socket.closed])).toEqual([
      ['ws://localhost:3000/ws/boards/news', true],
      ['ws://localhost:3000/ws/boards/other', false],
    ]);
  });

  it('closes the socket when unmounted', async () => {
    const client = new QueryClient();
    const { unmount } = renderHook(() => useBoardRefresh({ board: thread.board, queryKey: key, openSocket }), { wrapper: wrapper(client) });

    unmount();
    await act(async () => {
      await Promise.resolve();
    });

    expect(sockets()[0]?.closed).toBe(true);
  });
});
