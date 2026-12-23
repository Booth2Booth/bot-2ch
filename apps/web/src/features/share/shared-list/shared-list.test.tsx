// @vitest-environment jsdom
import type { BoardSlug, ThreadID } from '@bot-2ch/domain/model';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Outlet, RouterProvider, createMemoryHistory, createRootRoute, createRoute, createRouter } from '@tanstack/react-router';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { QueryBoundary } from '../../../components/query-boundary';
import type { PublishedThread, PublishedThreads } from '../../../server/services/types';
import { ApiClientProvider } from '../../api/api-context';
import { type ApiFetch, createApiClient } from '../../api/client';
import { SharedList, SharedListSkeleton } from './index';

const share = (id: string, title: string, overrides: Partial<PublishedThread> = {}): PublishedThread => ({
  threadID: id as ThreadID,
  board: 'dev' as BoardSlug,
  title,
  url: `https://share.example/s/${id}`,
  // 2026/12/19 04:01 in Tokyo.
  publishedAt: Date.UTC(2026, 11, 18, 19, 1, 0),
  ...overrides,
});

const FIRST = share('t1', '雑談スレ');
const SECOND = share('t2', 'ビルドの相談', { board: 'news' as BoardSlug });

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const urlText = (input: RequestInfo | URL): string => (input instanceof Request ? input.url : String(input));
const bodyOf = (init: RequestInit | undefined): unknown => (typeof init?.body === 'string' ? JSON.parse(init.body) : undefined);

type Answers = { readonly list: () => Response | Promise<Response>; readonly del?: () => Response | Promise<Response> };

const fakeAPI = ({ list, del = () => json({ share: null }) }: Answers) =>
  vi.fn<ApiFetch>(async (input, init) => {
    if (init?.method === 'DELETE') return del();
    return urlText(input) === '/api/shares' ? list() : json({ error: 'NOT_FOUND' }, 404);
  });

/** A server that lists what is left after each revoke. */
const statefulAPI = (initial: readonly PublishedThread[]) => {
  let shares = initial;
  return vi.fn<ApiFetch>(async (input, init) => {
    if (init?.method !== 'DELETE') return urlText(input) === '/api/shares' ? json({ shares, truncated: false }) : json({ error: 'NOT_FOUND' }, 404);
    shares = shares.filter((row) => urlText(input) !== `/api/threads/${row.threadID}/share`);
    return json({ share: null });
  });
};

const listing = (answer: Partial<PublishedThreads>) => () => json({ shares: [], truncated: false, ...answer });

const requests = (fetch: ReturnType<typeof fakeAPI>) => fetch.mock.calls.map(([input, init]) => `${init?.method ?? 'GET'} ${urlText(input)}`);

const NO_KEYS: readonly unknown[] = [];

const setup = (fetch: ApiFetch) => {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const rootRoute = createRootRoute({ component: Outlet });
  const page = () => (
    <QueryBoundary fallback={<SharedListSkeleton />} resetKeys={NO_KEYS}>
      <SharedList />
    </QueryBoundary>
  );
  const routeTree = rootRoute.addChildren([
    createRoute({ getParentRoute: () => rootRoute, path: '/', component: page }),
    createRoute({ getParentRoute: () => rootRoute, path: '/$board/$threadId', component: () => null }),
  ]);
  const router = createRouter({ routeTree, history: createMemoryHistory({ initialEntries: ['/'] }) });
  render(
    <QueryClientProvider client={queryClient}>
      <ApiClientProvider client={createApiClient(fetch)}>
        <RouterProvider router={router} />
      </ApiClientProvider>
    </QueryClientProvider>,
  );
  return queryClient;
};

const rowOf = async (title: string): Promise<HTMLElement> => {
  const row = (await screen.findByRole('link', { name: title })).closest('li');
  if (row === null) throw new Error(`no row for ${title}`);
  return row;
};

const openDialog = async (title: string): Promise<HTMLElement> => {
  fireEvent.click(within(await rowOf(title)).getByRole('button', { name: 'スレの操作' }));
  fireEvent.click(await screen.findByRole('menuitem', { name: '公開をやめる' }));
  const dialog = await screen.findByRole('alertdialog');
  // react-aria focuses the dialog a frame later; a reader's next press comes after that.
  await waitFor(() => expect(document.activeElement).toBe(within(dialog).getByRole('button', { name: 'キャンセル' })));
  return dialog;
};

const confirm = (dialog: HTMLElement) => fireEvent.click(within(dialog).getByRole('button', { name: '公開をやめる' }));

const settle = async () => act(async () => new Promise((resolve) => setTimeout(resolve, 20)));

const writeText = vi.fn<(text: string) => Promise<void>>();

beforeEach(() => {
  // A list read under Suspense is fresh for one second. On a busy machine a remount came later and read it again.
  vi.useFakeTimers({ toFake: ['Date'] });
  // jsdom has no CSS.escape; react-aria's overlays use it.
  globalThis.CSS = { escape: (value: string) => value } as typeof CSS;
  writeText.mockReset();
  writeText.mockResolvedValue(undefined);
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
  vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('SharedList', () => {
  it('lists each published thread in the order it was given, linked to the thread, with its board and time', async () => {
    setup(fakeAPI({ list: listing({ shares: [SECOND, FIRST] }) }));

    const row = await rowOf('雑談スレ');

    expect(screen.getAllByRole('link').map((link) => [link.textContent, link.getAttribute('href')])).toEqual([
      ['ビルドの相談', '/news/t2'],
      ['雑談スレ', '/dev/t1'],
    ]);
    expect(row.textContent).toContain('/dev/');
    expect(row.textContent).toMatch(/12\/19 04:01 に公開$/);
    const time = row.querySelector('time');
    expect([time?.getAttribute('datetime'), time?.getAttribute('title')]).toEqual(['2026-12-18T19:01:00.000Z', '2026/12/19(土) 04:01:00']);
  });

  it('reads the list once and no share status per row, on mount and when the window regains focus', async () => {
    const fetch = fakeAPI({ list: listing({ shares: [FIRST, SECOND] }) });
    setup(fetch);
    await rowOf('雑談スレ');

    fireEvent.focus(window);
    await settle();

    expect(requests(fetch)).toEqual(['GET /api/shares']);
  });

  it("describes a row's buttons by its title, so that equal names can be told apart", async () => {
    setup(fakeAPI({ list: listing({ shares: [FIRST, SECOND] }) }));
    await rowOf('雑談スレ');

    expect(screen.getAllByRole('button').map((button) => [button.getAttribute('aria-label'), document.getElementById(button.getAttribute('aria-describedby') ?? '')?.textContent])).toEqual([
      ['公開URLをコピー', '雑談スレ'],
      ['スレの操作', '雑談スレ'],
      ['公開URLをコピー', 'ビルドの相談'],
      ['スレの操作', 'ビルドの相談'],
    ]);
  });

  it("copies the row's public URL and says so", async () => {
    setup(fakeAPI({ list: listing({ shares: [FIRST, SECOND] }) }));

    fireEvent.click(within(await rowOf('ビルドの相談')).getByRole('button', { name: '公開URLをコピー' }));

    expect(await screen.findByText('コピーしました')).toBeTruthy();
    expect(writeText.mock.calls).toEqual([[SECOND.url]]);
  });

  it('names the thread in the confirm dialog, and a cancel sends nothing', async () => {
    const fetch = fakeAPI({ list: listing({ shares: [FIRST, SECOND] }) });
    setup(fetch);

    const dialog = await openDialog('ビルドの相談');
    expect(within(dialog).getByRole('heading').textContent).toBe('「ビルドの相談」の公開をやめますか');
    fireEvent.click(within(dialog).getByRole('button', { name: 'キャンセル' }));

    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    expect(screen.getAllByRole('listitem')).toHaveLength(2);
    expect(requests(fetch)).toEqual(['GET /api/shares']);
  });

  it('drops the row after a revoke, reads the list again, and moves the focus to the list', async () => {
    const fetch = statefulAPI([FIRST, SECOND]);
    setup(fetch);

    confirm(await openDialog('雑談スレ'));

    await waitFor(() => expect(screen.queryByRole('link', { name: '雑談スレ' })).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('region', { name: '公開中のスレ' })));
    await settle();
    expect(requests(fetch)).toEqual(['GET /api/shares', 'DELETE /api/threads/t1/share', 'GET /api/shares']);
    expect(screen.getAllByRole('listitem')).toHaveLength(1);
    expect(screen.queryByRole('alertdialog')).toBeNull();
  });

  it('names the link of the row, and lists the newer one another reader published (issue #87)', async () => {
    const NEWER = { ...FIRST, url: 'https://share.example/s/newer' };
    let shares = [FIRST, SECOND];
    const fetch = fakeAPI({ list: () => json({ shares, truncated: false }) });
    setup(fetch);
    const dialog = await openDialog('雑談スレ');

    shares = [NEWER, SECOND];
    confirm(dialog);

    await waitFor(() => expect(requests(fetch)).toEqual(['GET /api/shares', 'DELETE /api/threads/t1/share', 'GET /api/shares']));
    await settle();
    expect(bodyOf(fetch.mock.calls[1]?.[1])).toEqual({ url: FIRST.url });
    fireEvent.click(within(await rowOf('雑談スレ')).getByRole('button', { name: '公開URLをコピー' }));
    await waitFor(() => expect(writeText).toHaveBeenCalledExactlyOnceWith(NEWER.url));
  });

  it('drops the row even when the read after the revoke fails', async () => {
    let revoked = false;
    const fetch = fakeAPI({
      list: () => (revoked ? json({ error: 'STORAGE_UNAVAILABLE' }, 503) : json({ shares: [FIRST, SECOND], truncated: false })),
      del: () => {
        revoked = true;
        return json({ share: null });
      },
    });
    setup(fetch);

    confirm(await openDialog('雑談スレ'));

    await waitFor(() => expect(requests(fetch)).toHaveLength(3));
    await settle();
    expect(screen.getAllByRole('link').map((link) => link.textContent)).toEqual(['ビルドの相談']);
  });

  it('keeps the list, now empty, as the place the focus goes after the last revoke', async () => {
    setup(statefulAPI([FIRST]));

    confirm(await openDialog('雑談スレ'));

    expect(await screen.findByText(/公開中のスレはありません/)).toBeTruthy();
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('region', { name: '公開中のスレ' })));
  });

  it('never offers 外部に公開: not while the row leaves, nor after', async () => {
    const seen = vi.fn<() => void>();
    const observer = new MutationObserver(() => {
      if (screen.queryByRole('menuitem', { name: '外部に公開' }) !== null) seen();
    });
    observer.observe(document.body, { childList: true, subtree: true, attributes: true });
    setup(statefulAPI([FIRST, SECOND]));

    confirm(await openDialog('雑談スレ'));
    await waitFor(() => expect(screen.getAllByRole('listitem')).toHaveLength(1));
    await settle();
    observer.disconnect();

    expect(seen).not.toHaveBeenCalled();
  });

  it('keeps the row and says so in the dialog when the revoke fails, and revokes on the next press', async () => {
    let fail = true;
    const fetch = fakeAPI({ list: listing({ shares: [FIRST, SECOND] }), del: () => (fail ? json({ error: 'STORAGE_UNAVAILABLE' }, 503) : json({ share: null })) });
    setup(fetch);

    const dialog = await openDialog('雑談スレ');
    confirm(dialog);
    expect((await within(dialog).findByRole('alert')).textContent).toBe('公開をやめられませんでした。もう一度押してください');
    expect(document.querySelectorAll('li')).toHaveLength(2);
    expect(requests(fetch)).toEqual(['GET /api/shares', 'DELETE /api/threads/t1/share']);

    fail = false;
    confirm(dialog);
    await waitFor(() => expect(requests(fetch)).toEqual(['GET /api/shares', 'DELETE /api/threads/t1/share', 'DELETE /api/threads/t1/share', 'GET /api/shares']));
  });

  /** Confirms a revoke whose answer is lost, then cancels the dialog. */
  const loseRevokeAndCancel = async (title: string) => {
    const dialog = await openDialog(title);
    confirm(dialog);
    await within(dialog).findByRole('alert');
    fireEvent.click(within(dialog).getByRole('button', { name: 'キャンセル' }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
  };
  const lost = () => json({ error: 'STORAGE_UNAVAILABLE' }, 503);

  it('drops the row of a link that a revoke without an answer had ended, once its dialog is cancelled', async () => {
    let shares = [FIRST, SECOND];
    const fetch = fakeAPI({
      list: () => json({ shares, truncated: false }),
      del: () => {
        shares = [SECOND];
        return lost();
      },
    });
    setup(fetch);

    await loseRevokeAndCancel('雑談スレ');

    await waitFor(() => expect(screen.queryByRole('link', { name: '雑談スレ' })).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('region', { name: '公開中のスレ' })));
    expect(screen.getAllByRole('listitem')).toHaveLength(1);
    expect(requests(fetch)).toEqual(['GET /api/shares', 'DELETE /api/threads/t1/share', 'GET /api/shares']);
  });

  it('keeps the row and its buttons when the link is still there after such a revoke', async () => {
    const fetch = fakeAPI({ list: listing({ shares: [FIRST, SECOND] }), del: lost });
    setup(fetch);

    await loseRevokeAndCancel('雑談スレ');

    await waitFor(() => expect(requests(fetch)).toHaveLength(3));
    await settle();
    expect(within(await rowOf('雑談スレ')).getAllByRole('button')).toHaveLength(2);
  });

  it('keeps the row when the list cannot be read after such a revoke', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    let broken = false;
    const fetch = fakeAPI({
      list: () => (broken ? lost() : json({ shares: [FIRST, SECOND], truncated: false })),
      del: () => {
        broken = true;
        return lost();
      },
    });
    setup(fetch);

    await loseRevokeAndCancel('雑談スレ');

    await waitFor(() => expect(requests(fetch)).toHaveLength(3));
    await settle();
    expect(within(await rowOf('雑談スレ')).getAllByRole('button')).toHaveLength(2);
  });

  it('does not take a list read that left before such a revoke for the answer', async () => {
    let shares = [FIRST, SECOND];
    let answerOld: () => void = () => undefined;
    let isHeld = false;
    const list = (): Response | Promise<Response> => {
      const response = json({ shares, truncated: false });
      if (!isHeld) return response;
      isHeld = false;
      return new Promise<Response>((resolve) => (answerOld = () => resolve(response)));
    };
    const queryClient = setup(
      fakeAPI({
        list,
        del: () => {
          shares = [SECOND];
          return lost();
        },
      }),
    );
    await rowOf('雑談スレ');
    isHeld = true;
    void queryClient.invalidateQueries();

    await loseRevokeAndCancel('雑談スレ');
    await act(async () => answerOld());

    await waitFor(() => expect(screen.queryByRole('link', { name: '雑談スレ' })).toBeNull());
  });

  it('leaves the focus alone when a row nobody was on goes away', async () => {
    let shares = [FIRST, SECOND];
    const queryClient = setup(fakeAPI({ list: () => json({ shares, truncated: false }) }));
    await rowOf('雑談スレ');

    shares = [SECOND];
    await act(async () => queryClient.invalidateQueries());

    await waitFor(() => expect(screen.queryByRole('link', { name: '雑談スレ' })).toBeNull());
    expect(document.activeElement).toBe(document.body);
  });

  it('moves the focus to the list when the focused row was revoked somewhere else', async () => {
    let shares = [FIRST, SECOND];
    const queryClient = setup(fakeAPI({ list: () => json({ shares, truncated: false }) }));
    const row = await rowOf('雑談スレ');
    act(() => within(row).getByRole('button', { name: '公開URLをコピー' }).focus());

    shares = [SECOND];
    await act(async () => queryClient.invalidateQueries());

    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('region', { name: '公開中のスレ' })));
  });

  it('leaves the focus where the reader moved it when the row they were on before goes away', async () => {
    let shares = [FIRST, SECOND];
    const queryClient = setup(fakeAPI({ list: () => json({ shares, truncated: false }) }));
    const row = await rowOf('雑談スレ');
    const elsewhere = document.body.appendChild(document.createElement('button'));
    onTestFinished(() => {
      elsewhere.remove();
    });
    act(() => within(row).getByRole('link').focus());
    act(() => elsewhere.focus());

    shares = [SECOND];
    await act(async () => queryClient.invalidateQueries());

    await waitFor(() => expect(screen.queryByRole('link', { name: '雑談スレ' })).toBeNull());
    expect(document.activeElement).toBe(elsewhere);
  });

  it('says how to publish when nothing is published', async () => {
    setup(fakeAPI({ list: listing({}) }));

    expect((await screen.findByText(/公開中のスレはありません/)).textContent).toBe('公開中のスレはありません。スレの見出しの「…」にある「外部に公開」で公開すると、ここに並びます。');
    expect(screen.queryByRole('list')).toBeNull();
    expect(screen.queryAllByRole('button')).toEqual([]);
  });

  it('says how many are shown when there are more, and nothing when there are not', async () => {
    setup(fakeAPI({ list: listing({ shares: [FIRST, SECOND], truncated: true }) }));
    expect(await screen.findByText('新しく公開した 2 件だけを表示しています。')).toBeTruthy();
    cleanup();

    setup(fakeAPI({ list: listing({ shares: [FIRST, SECOND] }) }));
    await rowOf('雑談スレ');
    expect(screen.queryByText(/だけを表示しています/)).toBeNull();
  });

  it('explains a deployment without a share host instead of showing an error', async () => {
    const fetch = fakeAPI({ list: () => json({ error: 'SHARE_UNAVAILABLE' }, 503) });
    setup(fetch);

    expect(await screen.findByText('この掲示板では公開リンクを使えません。公開用のホストが設定されていません。')).toBeTruthy();
    // The error screen has a Retry button; this one has none.
    expect(screen.queryAllByRole('button')).toEqual([]);
    expect(requests(fetch)).toEqual(['GET /api/shares']);
  });

  it('leaves any other failure to the error boundary', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    setup(fakeAPI({ list: () => json({ error: 'STORAGE_UNAVAILABLE' }, 503) }));

    expect(await screen.findByRole('button', { name: 'Retry' })).toBeTruthy();
    expect(screen.queryByRole('region')).toBeNull();
  });

  it('shows the skeleton while the list is read', async () => {
    setup(fakeAPI({ list: async () => new Promise<Response>(() => undefined) }));

    expect(await screen.findByText('公開中のスレを読み込んでいます…')).toBeTruthy();
  });
});
