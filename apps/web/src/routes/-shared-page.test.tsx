// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { RouterProvider, createMemoryHistory, createRouter } from '@tanstack/react-router';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SLUG, THREAD_ID } from '../server/domain.fixture';
import { type ApiFetch, createApiClient } from '../features/api/client';
import { routeTree } from '../routeTree.gen';
import { Route } from './shared';

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const urlText = (input: RequestInfo | URL): string => (input instanceof Request ? input.url : String(input));

const share = { threadID: THREAD_ID, board: SLUG, title: '雑談スレ', url: 'https://share.example/s/t', publishedAt: 1_700_000_000_000 };

const setup = (answer: () => Response) => {
  const fetch = vi.fn<ApiFetch>(async (input) => (urlText(input) === '/api/shares' ? answer() : json({ error: 'NOT_FOUND' }, 404)));
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const router = createRouter({ routeTree, context: { queryClient, api: createApiClient(fetch) }, history: createMemoryHistory({ initialEntries: ['/shared'] }) });
  return { router, queryClient, urls: () => fetch.mock.calls.map(([input]) => urlText(input)) };
};

beforeEach(() => {
  Object.defineProperty(window, 'matchMedia', { configurable: true, value: () => ({ matches: false }) as MediaQueryList });
  vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
  // The root route draws <html> itself, which testing-library puts in a <div>.
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('/shared', () => {
  it('is its own page, not a board of that name, and reads the list once before it renders', async () => {
    const { router, urls } = setup(() => json({ shares: [share], truncated: false }));

    await router.load();

    expect(router.state.matches.at(-1)?.routeId).toBe('/shared');
    expect(router.state.matches.at(-1)?.meta).toEqual([{ title: '公開中のスレ | bot-2ch' }]);
    expect(urls()).toEqual(['/api/shares']);
  });

  // Only the server's loader computes headers, so this reads the option; the smoke test reads the response.
  it('is never kept by a cache: its HTML holds the public URLs, as the API answer does', () => {
    const headers: unknown = Reflect.get(Route.options, 'headers');

    expect(typeof headers === 'function' ? headers() : undefined).toEqual({ 'Cache-Control': 'private, no-store' });
  });

  it('shows the list under one heading, with no other read', async () => {
    const { router, queryClient, urls } = setup(() => json({ shares: [share], truncated: false }));
    render(
      <QueryClientProvider client={queryClient}>
        <RouterProvider router={router} />
      </QueryClientProvider>,
    );

    expect((await screen.findByRole('link', { name: '雑談スレ' })).getAttribute('href')).toBe(`/news/${THREAD_ID}`);

    expect(screen.getAllByRole('heading').map((heading) => [heading.tagName, heading.textContent])).toEqual([['H1', '公開中のスレ']]);
    expect(urls()).toEqual(['/api/shares']);
  });

  it('keeps the page, with a retry in place of the list, when the list cannot be read', async () => {
    const { router, queryClient } = setup(() => json({ error: 'STORAGE_UNAVAILABLE' }, 503));
    render(
      <QueryClientProvider client={queryClient}>
        <RouterProvider router={router} />
      </QueryClientProvider>,
    );

    expect(await screen.findByRole('button', { name: 'Retry' })).toBeTruthy();
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('公開中のスレ');
  });
});
