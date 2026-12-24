// @vitest-environment jsdom
import type { Page, PageCursor, Thread, ThreadID } from '@bot-2ch/domain/model';
import { QueryClient, QueryClientProvider, QueryObserver } from '@tanstack/react-query';
import { act, cleanup, renderHook } from '@testing-library/react';
import { createElement } from 'react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../features/api/client';
import { createQueryClient, refetchUnlessWaiting } from '../features/api/query-client';
import type { ThreadListData } from '../features/board/cache';
import { thread } from '../server/domain.fixture';
import { FakeSocket, socketFactory } from './fake-socket.fixture';
import { useBoardStream } from './use-board-stream';

let sockets: ReturnType<typeof socketFactory>['sockets'];
let openSocket: ReturnType<typeof socketFactory>['openSocket'];

const wrapper = (client: QueryClient) =>
  function Wrapper({ children }: { readonly children: ReactNode }) {
    return createElement(QueryClientProvider, { client }, children);
  };

const flush = async () =>
  act(async () => {
    for (let i = 0; i < 5; i += 1) await Promise.resolve();
  });

beforeEach(() => {
  ({ sockets, openSocket } = socketFactory());
  vi.useFakeTimers();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('useBoardStream', () => {
  const key = ['board', 'news', 'threads', 'bump'] as const;
  const boardKey = ['board', 'news'] as const;
  const id = (c: string) => `01JFZ8Y3X5K7M9N0P1Q2R3S4T${c}` as ThreadID;
  const row = (c: string, bumped: number, count = 1): Thread => ({ ...thread, id: id(c), lastPostedAt: bumped, postCount: count });
  const page = (items: readonly Thread[]): Page<Thread> => ({ items, nextCursor: null as PageCursor | null });
  const list = (items: readonly Thread[]): ThreadListData => ({ pages: [page(items)], pageParams: [undefined] });
  const ids = (client: QueryClient) => client.getQueryData<ThreadListData>(key)?.pages.flatMap((p) => p.items.map((t) => t.id));

  it('writes board frames into the cached list and re-sorts it', () => {
    const client = new QueryClient();
    client.setQueryData(key, list([row('A', 30), row('B', 20)]));

    renderHook(() => useBoardStream({ board: thread.board, sort: 'bump', queryKey: key, boardKey, openSocket }), { wrapper: wrapper(client) });
    expect(sockets()[0]?.url).toBe('ws://localhost:3000/ws/boards/news');
    act(() => sockets()[0]?.fire('message', JSON.stringify({ type: 'threads', upserted: [row('B', 40, 2)], deleted: [] })));

    expect(ids(client)).toEqual([id('B'), id('A')]);
  });

  it('settles a stray deletion notice (there is no post to re-read) and keeps applying frames', async () => {
    const client = new QueryClient();
    client.setQueryData(key, list([row('A', 30), row('B', 20)]));

    renderHook(() => useBoardStream({ board: thread.board, sort: 'bump', queryKey: key, boardKey, openSocket }), { wrapper: wrapper(client) });
    act(() => sockets()[0]?.fire('message', '{"type":"deleted","no":2}'));
    await flush();
    act(() => sockets()[0]?.fire('message', JSON.stringify({ type: 'threads', upserted: [row('B', 40, 2)], deleted: [] })));

    expect(ids(client)).toEqual([id('B'), id('A')]);
  });

  it('pulls the board again on a boardDeleted frame, leaving the list as it is', () => {
    const client = new QueryClient();
    client.setQueryData(key, list([row('A', 30)]));
    const invalidate = vi.spyOn(client, 'invalidateQueries').mockReturnValue(new Promise<void>(() => undefined));

    renderHook(() => useBoardStream({ board: thread.board, sort: 'bump', queryKey: key, boardKey, openSocket }), { wrapper: wrapper(client) });
    act(() => sockets()[0]?.fire('message', '{"type":"boardDeleted"}'));

    expect(invalidate).toHaveBeenCalledExactlyOnceWith({ queryKey: boardKey, exact: true, predicate: refetchUnlessWaiting });
    expect(ids(client)).toEqual([id('A')]);
  });

  it('pulls the board as well as the list when the socket opens, so a missed boardDeleted is caught', async () => {
    const client = new QueryClient();
    const invalidate = vi.spyOn(client, 'invalidateQueries').mockResolvedValue(undefined);

    renderHook(() => useBoardStream({ board: thread.board, sort: 'bump', queryKey: key, boardKey, openSocket }), { wrapper: wrapper(client) });
    act(() => sockets()[0]?.fire('open'));
    await flush();

    expect(invalidate.mock.calls).toEqual([
      [{ queryKey: boardKey, exact: true }, { throwOnError: true }],
      [{ queryKey: key }, { throwOnError: true }],
    ]);
  });

  it('refetches the list only after the board refetch lands, and keeps that pull in flight', async () => {
    const client = new QueryClient();
    let boardRefetches = 0;
    let listRefetches = 0;
    vi.spyOn(client, 'invalidateQueries').mockImplementation(async (filters) => {
      if (filters?.queryKey !== boardKey) {
        listRefetches += 1;
        return undefined;
      }
      boardRefetches += 1;
      return new Promise<void>(() => undefined);
    });

    renderHook(() => useBoardStream({ board: thread.board, sort: 'bump', queryKey: key, boardKey, openSocket }), { wrapper: wrapper(client) });
    act(() => sockets()[0]?.fire('open'));
    await flush();
    act(() => {
      window.dispatchEvent(new Event('online'));
    });
    await flush();

    expect([boardRefetches, listRefetches]).toEqual([1, 0]);
  });

  it('refetches the list when the socket opens', async () => {
    const client = new QueryClient();
    const invalidate = vi.spyOn(client, 'invalidateQueries').mockResolvedValue(undefined);

    renderHook(() => useBoardStream({ board: thread.board, sort: 'bump', queryKey: key, boardKey, openSocket }), { wrapper: wrapper(client) });
    act(() => sockets()[0]?.fire('open'));
    await flush();

    expect(invalidate).toHaveBeenCalledWith({ queryKey: key }, { throwOnError: true });
  });

  it('puts frames that arrived during a refetch back on top of its result', async () => {
    const client = new QueryClient();
    client.setQueryData(key, list([row('A', 30), row('B', 20)]));
    let land: () => void = () => undefined;
    vi.spyOn(client, 'invalidateQueries').mockImplementation(async (filters) =>
      filters?.queryKey === boardKey
        ? undefined
        : new Promise<void>((resolve) => {
            land = () => {
              // The refetch read D1 before B was bumped, and lands after B's frame.
              client.setQueryData(key, list([row('A', 30), row('B', 20)]));
              resolve();
            };
          }),
    );

    renderHook(() => useBoardStream({ board: thread.board, sort: 'bump', queryKey: key, boardKey, openSocket }), { wrapper: wrapper(client) });
    act(() => sockets()[0]?.fire('open'));
    await flush();
    act(() => sockets()[0]?.fire('message', JSON.stringify({ type: 'threads', upserted: [row('B', 40, 2)], deleted: [] })));
    await act(async () => {
      land();
      await Promise.resolve();
    });
    await flush();

    expect(ids(client)).toEqual([id('B'), id('A')]);
  });

  it('keeps one refetch in flight: an online event while it runs only marks a follow-up', async () => {
    const client = new QueryClient();
    const invalidate = vi.spyOn(client, 'invalidateQueries').mockReturnValue(new Promise<void>(() => undefined));

    renderHook(() => useBoardStream({ board: thread.board, sort: 'bump', queryKey: key, boardKey, openSocket }), { wrapper: wrapper(client) });
    act(() => sockets()[0]?.fire('open'));
    await flush();
    act(() => {
      window.dispatchEvent(new Event('online'));
    });
    await flush();

    expect(invalidate).toHaveBeenCalledOnce();
  });

  it('settles after one refetch (the list is never cut)', async () => {
    const client = new QueryClient();
    // A second refetch would hang instead of looping, so a pull loop shows up as a second call.
    let listRefetches = 0;
    vi.spyOn(client, 'invalidateQueries').mockImplementation(async (filters) => {
      if (filters?.queryKey === boardKey) return undefined;
      listRefetches += 1;
      return listRefetches === 1 ? undefined : new Promise<void>(() => undefined);
    });

    renderHook(() => useBoardStream({ board: thread.board, sort: 'bump', queryKey: key, boardKey, openSocket }), { wrapper: wrapper(client) });
    act(() => sockets()[0]?.fire('open'));
    await flush();

    expect(listRefetches).toBe(1);
  });

  it('leaves a refused read alone until its Retry-After: neither a pull nor a signal repeats it (issue #141)', async () => {
    const client = new QueryClient();
    const read = vi.fn<() => Promise<never>>(async () => Promise.reject(new ApiError(429, 'RATE_LIMITED', 60)));
    const leave = new QueryObserver(client, { queryKey: boardKey, queryFn: read, retry: false }).subscribe(() => undefined);
    renderHook(() => useBoardStream({ board: thread.board, sort: 'bump', queryKey: key, boardKey, openSocket }), { wrapper: wrapper(client) });
    await act(async () => vi.advanceTimersByTimeAsync(0));

    act(() => sockets()[0]?.fire('open'));
    act(() => sockets()[0]?.fire('message', '{"type":"boardDeleted"}'));
    await act(async () => vi.advanceTimersByTimeAsync(59_000));
    expect(read).toHaveBeenCalledOnce();

    await act(async () => vi.advanceTimersByTimeAsync(46_000));
    expect(read).toHaveBeenCalledTimes(2);
    leave();
  });

  describe('while a list on screen waits out a refusal (issue #141)', () => {
    const threads = (item: Thread) => JSON.stringify({ type: 'threads', upserted: [item], deleted: [] });
    const refused = async () => Promise.reject(new ApiError(429, 'RATE_LIMITED', 60));

    /** The list shows A and B, and its first read was refused. */
    const setup = async () => {
      vi.spyOn(Math, 'random').mockReturnValue(0.5);
      const client = createQueryClient();
      client.setQueryData(key, list([row('A', 30), row('B', 20)]));
      const read = vi.fn<() => Promise<ThreadListData>>(refused);
      const boardRead = vi.fn<() => Promise<string>>(async () => 'board');
      const leaves = [
        new QueryObserver(client, { queryKey: key, queryFn: read }).subscribe(() => undefined),
        new QueryObserver(client, { queryKey: boardKey, queryFn: boardRead }).subscribe(() => undefined),
      ];
      renderHook(() => useBoardStream({ board: thread.board, sort: 'bump', queryKey: key, boardKey, openSocket }), { wrapper: wrapper(client) });
      await act(async () => vi.advanceTimersByTimeAsync(0));
      const leave = () => {
        for (const stop of leaves) stop();
      };
      return { client, read, boardRead, leave };
    };

    it('reads nothing on open, online or focus, also after a frame wrote the list', async () => {
      const { client, read, boardRead, leave } = await setup();

      act(() => sockets()[0]?.fire('message', threads(row('B', 40, 2))));
      expect(ids(client)).toEqual([id('B'), id('A')]);
      act(() => sockets()[0]?.fire('open'));
      act(() => void window.dispatchEvent(new Event('online')));
      act(() => void window.dispatchEvent(new Event('visibilitychange')));
      await act(async () => vi.advanceTimersByTimeAsync(59_000));

      expect(read).toHaveBeenCalledOnce();
      // Focus reads the board itself, which was not refused; the pulls do not.
      expect(boardRead.mock.calls.length).toBeLessThanOrEqual(2);
      leave();
    });

    it('reads a row missed while the socket was down once the wait is over, though frames keep coming', async () => {
      const { client, read, leave } = await setup();
      act(() => sockets()[0]?.fire('open'));
      await act(async () => vi.advanceTimersByTimeAsync(1));
      read.mockImplementation(async () => list([row('C', 35), row('A', 30), row('B', 20)]));

      for (let sent = 0; sent < 8; sent += 1) {
        act(() => sockets()[0]?.fire('message', threads(row('B', 40 + sent, 2))));
        await act(async () => vi.advanceTimersByTimeAsync(10_000));
      }

      expect(ids(client)).toEqual([id('B'), id('C'), id('A')]);
      expect(read).toHaveBeenCalledTimes(2);
      leave();
    });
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
    renderHook(() => useBoardStream({ board: thread.board, sort: 'bump', queryKey: key, boardKey }), { wrapper: wrapper(new QueryClient()) });
    vi.unstubAllGlobals();

    expect(made.map((s) => s.url)).toEqual(['ws://localhost:3000/ws/boards/news']);
  });

  it('re-sorts with the new order when the sort changes', async () => {
    const client = new QueryClient();
    client.setQueryData(key, list([row('A', 30), row('B', 20)]));
    const { rerender } = renderHook(({ sort }: { readonly sort: 'bump' | 'new' }) => useBoardStream({ board: thread.board, sort, queryKey: key, boardKey, openSocket }), {
      wrapper: wrapper(client),
      initialProps: { sort: 'bump' },
    });

    rerender({ sort: 'new' });
    act(() =>
      sockets()[1]?.fire(
        'message',
        JSON.stringify({
          type: 'threads',
          upserted: [
            { ...row('A', 50, 2), createdAt: 1 },
            { ...row('B', 20), createdAt: 2 },
          ],
          deleted: [],
        }),
      ),
    );
    await flush();

    expect(sockets()[0]?.closed).toBe(true);
    expect(ids(client)).toEqual([id('B'), id('A')]);
  });
});
