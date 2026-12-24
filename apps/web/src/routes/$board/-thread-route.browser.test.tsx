import type { BoardSlug, Post, PostNo, Thread } from '@bot-2ch/domain/model';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Outlet, RouterProvider, createMemoryHistory, createRootRoute, createRoute, createRouter } from '@tanstack/react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { page as browser, userEvent, type Locator } from 'vitest/browser';
import { render } from 'vitest-browser-react';
import { ApiClientProvider } from '../../features/api/api-context';
import { createApiClient } from '../../features/api/client';
import { DEFAULT_VIEW_POLICY, ViewPolicyProvider } from '../../features/share/view-policy';
import { type ThreadPostsData, latestThread, relocateThread, threadPostsKey } from '../../features/thread/cache';
import { FakeSocket } from '../../realtime/fake-socket.fixture';
import { THREAD_ID, thread, visiblePost } from '../../server/domain.fixture';
import '../../styles.css';
import { Route } from './$threadId';

// The thread route as the app mounts it (real params, loader and page) when the URL or the cache names a board the
// thread has left, in Chromium and WebKit. Only the root differs: the app's root is the whole document.

const DEV = 'dev' as BoardSlug;

const post = (no: number): Post => ({
  ...visiblePost,
  no: no as PostNo,
  state: { kind: 'visible', author: { name: '名無し', trip: null }, body: { kind: 'full', markdown: `post ${no}`, chars: 10, textChars: 10 }, attachments: [], replyTo: [], correctedBy: [] },
});

const json = (body: unknown, status = 200): Response => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

const THREAD = `/api/threads/${THREAD_ID}`;
const SHARE = `${THREAD}/share`;

const boardOf = (slug: string, title: string) => ({ board: { slug, title, description: '', createdAt: 1, lastPostedAt: 1 }, threadCount: 1 });

const root = createRootRoute({ component: Outlet });
// As routeTree.gen.ts attaches it.
const threadRoute = Route.update({ id: '/$board/$threadId', path: '/$board/$threadId', getParentRoute: () => root } as never);
const boardRoute = createRoute({ getParentRoute: () => root, path: '/$board', component: () => <p>板のページ</p> });
const routeTree = root.addChildren([threadRoute, boardRoute]);

/** The server, which holds the board the thread is on, and the app around the thread route. */
const setup = async (entry: string, options: { readonly on?: BoardSlug } = {}) => {
  let on: BoardSlug = options.on ?? thread.board;
  let reads: readonly string[] = [];
  let gate: Promise<void> = Promise.resolve();
  const current = (): Thread => ({ ...thread, board: on, postCount: 40 });
  const fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const path = new URL(input instanceof Request ? input.url : input.toString(), window.location.href).pathname;
    if (init?.method === 'POST') {
      on = DEV;
      return json({ moved: {} });
    }
    reads = [...reads, path];
    if (path === '/api/activity/boards') return json({ boards: [boardOf(thread.board, 'ニュース'), boardOf(DEV, '開発')] });
    if (path === '/api/viewer') return json({ admin: true });
    if (path === '/api/topics') return json({ now: 1, topics: [] });
    if (path === THREAD) return json(current());
    if (path === `${THREAD}/posts`) return json({ thread: current(), posts: Array.from({ length: 40 }, (_, index) => post(index + 1)), nextAfterNo: null, nextBeforeNo: null });
    if (path === SHARE) {
      await gate;
      return json({ error: 'SHARE_UNAVAILABLE' }, 503);
    }
    return json({ digest: null });
  };
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const api = createApiClient(fetch);
  // No pending delay: a loader that waits at all shows what a slow network would.
  const router = createRouter({
    routeTree,
    context: { queryClient, api },
    history: createMemoryHistory({ initialEntries: [entry] }),
    scrollRestoration: true,
    defaultPreload: 'intent',
    defaultPendingMs: 0,
  });
  await render(
    <QueryClientProvider client={queryClient}>
      <ApiClientProvider client={api}>
        <ViewPolicyProvider policy={DEFAULT_VIEW_POLICY}>
          <RouterProvider router={router as never} />
        </ViewPolicyProvider>
      </ApiClientProvider>
    </QueryClientProvider>,
  );
  // The board page is a stub; any other entry is the thread.
  await expect.element(entry === `/${thread.board}` ? browser.getByText('板のページ') : browser.getByRole('heading', { level: 1 })).toBeVisible();
  await expect.poll(() => router.state.status).toBe('idle');
  const holdShareRead = () => {
    let release: () => void = () => undefined;
    gate = new Promise<void>((resolve) => (release = resolve));
    return () => release();
  };
  const threadReads = () => reads.filter((path) => path === THREAD).length;
  return { queryClient, router, threadReads, holdShareRead, moveOnServer: () => (on = DEV) };
};

/** Every URL the router resolves, redirects included. */
const resolvedPaths = (router: Awaited<ReturnType<typeof setup>>['router']): (() => readonly string[]) => {
  let paths: readonly string[] = [];
  router.subscribe('onResolved', ({ toLocation }) => {
    paths = [...paths, toLocation.pathname];
  });
  return () => paths;
};

const cachedBoard = (queryClient: QueryClient) => {
  const data = queryClient.getQueryData<ThreadPostsData>(threadPostsKey(THREAD_ID));
  return data === undefined ? undefined : latestThread(data)?.board;
};

const pulled = (queryClient: QueryClient, board: BoardSlug): void => {
  queryClient.setQueryData<ThreadPostsData>(threadPostsKey(THREAD_ID), (data) => (data === undefined ? data : relocateThread(data, board)));
};

const frames = async (): Promise<void> => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));

const press = async (control: Locator): Promise<void> => {
  await expect.element(control).toBeVisible();
  control.element().focus({ preventScroll: true });
  await userEvent.keyboard('{Enter}');
};

const moveToDev = async (): Promise<void> => {
  await press(browser.getByRole('button', { name: 'スレの操作' }));
  await press(browser.getByRole('menuitem', { name: '板を移動' }));
  await press(browser.getByRole('button', { name: '移動先' }));
  await press(browser.getByRole('option', { name: '開発 /dev/' }));
  await expect.element(browser.getByRole('listbox')).not.toBeInTheDocument();
  await browser.getByRole('textbox', { name: '移動の理由' }).fill('板違い');
  await press(browser.getByRole('button', { name: '移動する' }));
};

/** What a press on `>>N` does to the URL (usePushPostHash). */
const pushPostHash = async (router: Awaited<ReturnType<typeof setup>>['router'], hash: string): Promise<void> =>
  router.navigate({ to: '.', search: true, hash, resetScroll: false, hashScrollIntoView: false } as never);

beforeEach(() => {
  vi.stubGlobal(
    'WebSocket',
    class extends FakeSocket {
      constructor(url: string | URL) {
        super(String(url));
      }
    },
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
  window.scrollTo({ top: 0, behavior: 'instant' });
});

const OLD = `/${thread.board}/${THREAD_ID}`;
const NEW = `/${DEV}/${THREAD_ID}`;

describe('the admin who moved the thread', () => {
  // The router treats a URL with a hash and one without in different ways.
  it.each([
    ['the thread itself', ''],
    ['a link to a post', 'res-4'],
  ])('opened from %s: stays on the same page at the same place, with no redirect and no wait screen', async (_from, hash) => {
    const { router, threadReads, holdShareRead } = await setup(`${OLD}?q=kept${hash === '' ? '' : `#${hash}`}`);
    const paths = resolvedPaths(router);
    const heading = browser.getByRole('heading', { level: 1 }).element();
    await expect.element(browser.getByRole('button', { name: 'スレの操作' })).toBeVisible();
    // The jump to the linked post comes first: the reader scrolls on from there.
    await expect.poll(() => window.scrollY > 0).toBe(hash !== '');
    window.scrollTo({ top: 30, behavior: 'instant' });
    const release = holdShareRead();

    await moveToDev();
    await expect.poll(() => router.state.location.pathname).toBe(NEW);
    await frames();

    // The loader is still waiting for the public link here.
    expect(router.state.status).toBe('pending');
    expect(heading.isConnected).toBe(true);
    expect(browser.getByRole('heading', { level: 1 }).element()).toBe(heading);
    expect(window.scrollY).toBe(30);

    release();
    await expect.poll(() => router.state.status).toBe('idle');
    await frames();

    expect(browser.getByRole('heading', { level: 1 }).element()).toBe(heading);
    expect(window.scrollY).toBe(30);
    expect(router.state.location.searchStr).toBe('?q=kept');
    expect(router.state.location.hash).toBe(hash);
    expect(paths()).toEqual([NEW]);
    expect(threadReads()).toBe(0);
  });
});

describe('another reader, whose page was open when the thread moved', () => {
  it('is not taken anywhere by the pull that brings the new board', async () => {
    const { queryClient, router, threadReads, moveOnServer } = await setup(OLD);
    const paths = resolvedPaths(router);

    moveOnServer();
    pulled(queryClient, DEV);
    await frames();

    expect(router.state.location.pathname).toBe(OLD);
    expect(paths()).toEqual([]);
    expect(threadReads()).toBe(0);
  });

  // The router runs the loader again for the same URL or a new visit, not for another hash of the page shown.
  it('is left on the old URL by a press of >>N, then sent to the new board once when the same >>N is pressed again', async () => {
    const { queryClient, router, threadReads, moveOnServer } = await setup(OLD);
    const heading = browser.getByRole('heading', { level: 1 }).element();
    moveOnServer();
    pulled(queryClient, DEV);

    await pushPostHash(router, 'res-4');
    await frames();
    expect(router.state.location.pathname).toBe(OLD);
    expect(threadReads()).toBe(0);

    await pushPostHash(router, 'res-4');
    await expect.poll(() => router.state.location.pathname).toBe(NEW);
    await expect.poll(() => router.state.status).toBe('idle');
    await pushPostHash(router, 'res-4');
    await frames();

    expect(router.state.location.pathname).toBe(NEW);
    expect(router.state.location.hash).toBe('res-4');
    expect(browser.getByRole('heading', { level: 1 }).element()).toBe(heading);
    expect(threadReads()).toBe(1);
  });

  it('is sent to the new board on the way back to the old URL, and stays there', async () => {
    const { queryClient, router, threadReads, moveOnServer } = await setup(OLD);
    await router.navigate({ to: '/$board', params: { board: thread.board } } as never);
    await expect.element(browser.getByText('板のページ')).toBeVisible();
    moveOnServer();
    pulled(queryClient, DEV);

    router.history.back();

    await expect.poll(() => router.state.location.pathname).toBe(NEW);
    await expect.poll(() => router.state.status).toBe('idle');
    await expect.element(browser.getByRole('heading', { level: 1 })).toBeVisible();
    expect(threadReads()).toBe(1);
  });
});

describe('a URL and a cache that disagree', () => {
  it('stays on the new URL when a late pull left the old board in the cache, and puts the cache right', async () => {
    const { queryClient, router, threadReads } = await setup(NEW, { on: DEV });
    const paths = resolvedPaths(router);
    pulled(queryClient, thread.board);

    // The same URL again: the loader runs with the old board in the cache.
    await router.navigate({ to: '.', search: true, hash: true } as never);
    await expect.poll(() => cachedBoard(queryClient)).toBe(DEV);
    await expect.poll(() => router.state.status).toBe('idle');
    await frames();

    expect(router.state.location.pathname).toBe(NEW);
    expect(paths().every((path) => path === NEW)).toBe(true);
    expect(threadReads()).toBe(1);
  });

  it('takes a load of the old URL to the new one, with its search and hash, in the same history entry', async () => {
    const { router } = await setup(`${OLD}?q=kept#res-4`, { on: DEV });

    await expect.poll(() => router.state.location.pathname).toBe(NEW);
    expect(router.state.location.searchStr).toBe('?q=kept');
    expect(router.state.location.hash).toBe('res-4');
    expect(router.history.length).toBe(1);
  });

  it('preloads a link to the old URL without moving, then takes the press to the new one in one history entry', async () => {
    const { router, threadReads } = await setup(`/${thread.board}`, { on: DEV });
    const paths = resolvedPaths(router);
    const link = { to: '/$board/$threadId', params: { board: thread.board, threadId: THREAD_ID }, search: { q: 'kept' }, hash: 'res-4' } as never;

    await router.preloadRoute(link);
    await frames();

    expect(router.state.location.pathname).toBe(`/${thread.board}`);
    expect(router.history.length).toBe(1);
    expect(paths()).toEqual([]);
    expect(threadReads()).toBe(1);

    await router.navigate(link);
    await expect.poll(() => router.state.location.pathname).toBe(NEW);
    await expect.element(browser.getByRole('heading', { level: 1 })).toBeVisible();

    expect(router.state.location.searchStr).toBe('?q=kept');
    expect(router.state.location.hash).toBe('res-4');
    expect(router.history.length).toBe(2);
  });
});
