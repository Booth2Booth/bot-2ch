// @vitest-environment jsdom
import { QueryClientProvider } from '@tanstack/react-query';
import { RouterProvider, createMemoryHistory, createRouter } from '@tanstack/react-router';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { type ApiFetch, createApiClient } from '../features/api/client';
import { createQueryClient } from '../features/api/query-client';
import { routeTree } from '../routeTree.gen';
import { SLUG, THREAD_ID } from '../server/domain.fixture';

const json = (body: unknown, status = 200, headers: Readonly<Record<string, string>> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } });
const urlText = (input: RequestInfo | URL): string => (input instanceof Request ? input.url : String(input));

const share = { threadID: THREAD_ID, board: SLUG, title: '雑談スレ', url: 'https://share.example/s/t', publishedAt: 1_700_000_000_000 };

const board = { id: '01K0000000000000000000000B', slug: SLUG, title: '雑談' };

const answer = (url: string): Response => {
  if (url === `/api/boards/${SLUG}`) return json(board);
  if (url === '/api/shares') return json({ shares: [share], truncated: false });
  if (url.startsWith('/api/hot')) return json({ window: '24h', sort: 'momentum', threads: [], nextCursor: null });
  if (url === '/api/activity/boards') return json({ boards: [] });
  if (url.startsWith('/api/search')) return json({ hits: [], nextCursor: null });
  return json({ error: 'NOT_FOUND' }, 404);
};

/** The site on `/search`, which reads nothing by itself. `isDown` makes every read answer 503. */
const openSite = async () => {
  const server = { isDown: false, isPartlyDown: false, isRefusing: false, latency: 0 };
  const fetch = vi.fn<ApiFetch>(async (input) => {
    if (server.latency > 0) await new Promise((resolve) => setTimeout(resolve, server.latency));
    if (server.isRefusing) return json({ error: 'RATE_LIMITED' }, 429, { 'retry-after': '60' });
    if (server.isPartlyDown && urlText(input) !== `/api/boards/${SLUG}`) return json({ error: 'STORAGE_UNAVAILABLE' }, 503);
    return server.isDown ? json({ error: 'STORAGE_UNAVAILABLE' }, 503) : answer(urlText(input));
  });
  const queryClient = createQueryClient();
  queryClient.setDefaultOptions({ queries: { ...queryClient.getDefaultOptions().queries, retryDelay: 0 } });
  const router = createRouter({
    routeTree,
    context: { queryClient, api: createApiClient(fetch) },
    history: createMemoryHistory({ initialEntries: ['/search'] }),
    defaultPreload: 'intent',
    defaultPreloadDelay: 0,
  });
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  await screen.findByRole('heading', { name: 'Search' });
  const reads = (path: string) => fetch.mock.calls.filter(([input]) => urlText(input).startsWith(path)).length;
  return { router, server, fetch, reads };
};

const settle = async () => new Promise((resolve) => setTimeout(resolve, 100));

beforeEach(() => {
  // Suspense counts data as fresh for 1 s: a slow machine must not turn a reused preload into a refetch.
  vi.useFakeTimers({ toFake: ['Date'] });
  Object.defineProperty(window, 'matchMedia', { configurable: true, value: () => ({ matches: false }) as MediaQueryList });
  vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
  // The root route draws <html> itself, which testing-library puts in a <div>.
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const PAGES = [
  { to: '/shared', title: '公開中のスレ', paths: ['/api/shares'] },
  { to: '/hot', title: 'Hot threads (24h)', paths: ['/api/hot', '/api/activity/boards'] },
] as const;

describe.each(PAGES)('$to after a preload', ({ to, title, paths }) => {
  it('reads again on arrival when the preload failed', async () => {
    const { router, server, reads } = await openSite();
    server.isDown = true;
    await router.preloadRoute({ to });
    expect(paths.map(reads)).toEqual(paths.map(() => 1));
    server.isDown = false;

    await router.navigate({ to });

    await screen.findByRole('heading', { level: 1, name: title });
    await waitFor(() => expect(paths.map(reads)).toEqual(paths.map(() => 2)));
    await settle();
    expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull();
    expect(paths.map(reads)).toEqual(paths.map(() => 2));
  });

  it('reads again when the reader arrives before the preload has failed', async () => {
    const { router, fetch } = await openSite();
    const failures: (() => void)[] = [];
    fetch.mockImplementationOnce(async () => new Promise((resolve) => failures.push(() => resolve(json({ error: 'STORAGE_UNAVAILABLE' }, 503)))));
    const preload = router.preloadRoute({ to });
    await waitFor(() => expect(failures).toHaveLength(1));

    const arrival = router.navigate({ to });
    await settle();
    failures[0]?.();
    await preload;
    await arrival;
    await settle();

    await screen.findByRole('heading', { level: 1, name: title });
    expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull();
  });

  it('reuses a preload that succeeded, however often it was asked for', async () => {
    const { router, reads } = await openSite();
    await router.preloadRoute({ to });
    await router.preloadRoute({ to });

    await router.navigate({ to });

    await screen.findByRole('heading', { level: 1, name: title });
    await settle();
    expect(paths.map(reads)).toEqual(paths.map(() => 1));
  });

  it('does not read again for a second preload when the first failed', async () => {
    const { router, server, reads } = await openSite();
    server.isDown = true;
    await router.preloadRoute({ to });
    await router.preloadRoute({ to });

    expect(paths.map(reads)).toEqual(paths.map(() => 1));
  });

  it('stops at the retry button when the server is still down', async () => {
    const { router, server, reads } = await openSite();
    server.isDown = true;
    await router.preloadRoute({ to });

    await router.navigate({ to });

    await waitFor(() => expect(screen.getAllByRole('button', { name: 'Retry' })).toHaveLength(paths.length));
    // The preload's read, then the query's first try and its three retries.
    expect(paths.map(reads)).toEqual(paths.map(() => 5));
    await settle();
    expect(paths.map(reads)).toEqual(paths.map(() => 5));
  });

  it('stops at the retry button after one read, with the wait, when the server refuses it', async () => {
    const { router, server, reads } = await openSite();
    server.isRefusing = true;

    await router.navigate({ to });

    await waitFor(() => expect(screen.getAllByRole('button', { name: 'Retry' })).toHaveLength(paths.length));
    expect(screen.getAllByText(/^読み込みが多すぎます。1 分ほど待ってから、もう一度読み込んでください。$/)).toHaveLength(paths.length);
    await settle();
    expect(paths.map(reads)).toEqual(paths.map(() => 1));
  });
});

describe('/search after a preload', () => {
  it('reads nothing without a query, as the menu opens it', async () => {
    const { router, fetch } = await openSite();
    await router.preloadRoute({ to: '/search' });

    expect(fetch.mock.calls.filter(([input]) => urlText(input).startsWith('/api/search'))).toEqual([]);
  });

  it('reads again on arrival when the preload of a query failed', async () => {
    const { router, server, reads } = await openSite();
    server.isDown = true;
    await router.preloadRoute({ to: '/search', search: { q: 'abc' } });
    server.isDown = false;

    await router.navigate({ to: '/search', search: { q: 'abc' } });

    await settle();
    expect(reads('/api/search')).toBe(2);
    expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull();
    expect(screen.queryByText('Could not load this page')).toBeNull();
  });
});

describe('a page that cannot be drawn without its read', () => {
  it.each([
    ['a board', `/${SLUG}`, [`/api/boards/${SLUG}/threads`, '/api/viewer']],
    ['a thread', `/${SLUG}/${THREAD_ID}`, [`/api/threads/${THREAD_ID}/posts`, '/api/viewer']],
    ['a trip', '/trips/AbCdEfGhIj', ['/api/latest']],
  ])('tries %s once before it says so', async (_name, href, paths) => {
    const { router, server, reads } = await openSite();
    server.isPartlyDown = true;

    await router.navigate({ href });

    expect(await screen.findByRole('heading', { name: 'Could not load this page' })).toBeTruthy();
    await settle();
    expect(paths.map(reads)).toEqual(paths.map(() => 1));
  });
});

describe('an ordinary link', () => {
  it('reads again on arrival when its preload on hover failed', async () => {
    const { router, server, reads } = await openSite();
    await router.navigate({ to: '/hot' });
    const link = await screen.findByRole('link', { name: /7/ });
    server.isDown = true;
    fireEvent.mouseOver(link);
    await waitFor(() => expect(reads('/api/hot')).toBe(2));
    await settle();
    server.isDown = false;

    fireEvent.click(link);

    await waitFor(() => expect(reads('/api/hot')).toBe(3));
    await settle();
    expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull();
  });
});

describe.each([
  // The boards and the ranking of `/` are each drawn twice, for the wide and the narrow layout; the narrow one has one tab open.
  { to: '/', title: 'bot-2ch', paths: ['/api/activity/boards', '/api/hot'], boundaries: 3 },
  { to: '/hot', title: 'Hot threads (24h)', paths: ['/api/hot', '/api/activity/boards'], boundaries: 2 },
  { to: '/shared', title: '公開中のスレ', paths: ['/api/shares'], boundaries: 1 },
] as const)('$to after a failed visit', ({ to, title, paths, boundaries }) => {
  const retryButtons = () => screen.queryAllByRole('button', { name: 'Retry' });

  const visitWhileDown = async () => {
    const site = await openSite();
    site.server.isDown = true;
    site.server.latency = 40;
    await site.router.navigate({ to });
    await waitFor(() => expect(retryButtons()).toHaveLength(boundaries));
    expect(paths.map(site.reads)).toEqual(paths.map(() => 1));
    return site;
  };

  const leaveAndReturn = async ({ router }: Awaited<ReturnType<typeof openSite>>) => {
    await router.navigate({ to: '/search' });
    await screen.findByRole('heading', { name: 'Search' });
    await router.navigate({ to });
    await screen.findByRole('heading', { level: 1, name: title });
  };

  const settleReads = async () => new Promise((resolve) => setTimeout(resolve, 400));

  it('shows every block on return, with one read each, when the server has recovered', async () => {
    const site = await visitWhileDown();
    site.server.isDown = false;

    await leaveAndReturn(site);
    await settleReads();

    expect(retryButtons()).toHaveLength(0);
    expect(paths.map(site.reads)).toEqual(paths.map(() => 2));
  });

  it('stops at the retry button on return when the server is still down', async () => {
    const site = await visitWhileDown();

    await leaveAndReturn(site);
    await settleReads();

    expect(retryButtons()).toHaveLength(boundaries);
    expect(paths.map(site.reads)).toEqual(paths.map(() => 2));
  });

  it('keeps the retry button while the page stays open, and recovers when it is pressed', async () => {
    const site = await visitWhileDown();
    site.server.isDown = false;
    await site.router.preloadRoute({ to: to === '/' ? '/hot' : '/' });
    await settleReads();
    expect(retryButtons()).toHaveLength(boundaries);

    for (let left = boundaries; left > 0; left -= 1) {
      fireEvent.click(retryButtons()[0] as HTMLElement);
      await waitFor(() => expect(retryButtons()).toHaveLength(left - 1));
    }
    await settleReads();

    expect(retryButtons()).toHaveLength(0);
  });
});

it('says the chosen period of /hot in its heading', async () => {
  const { router } = await openSite();
  await router.navigate({ to: '/hot', search: { window: '7d' } });
  expect(await screen.findByRole('heading', { level: 1, name: 'Hot threads (7d)' })).toBeTruthy();
});
