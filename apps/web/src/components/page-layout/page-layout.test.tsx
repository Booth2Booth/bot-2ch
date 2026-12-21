// @vitest-environment jsdom
import { Outlet, RouterProvider, createMemoryHistory, createRootRoute, createRoute, createRouter, notFound } from '@tanstack/react-router';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiClientProvider } from '../../features/api/api-context';
import { type ApiFetch, createApiClient } from '../../features/api/client';
import { PageLayout } from './index';

beforeEach(() => {
  vi.stubGlobal('matchMedia', () => ({ matches: false }) as MediaQueryList);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const Root = () => (
  <PageLayout>
    <Outlet />
  </PageLayout>
);
const Page = () => <main>page</main>;
const Missing = () => <main>missing</main>;

const renderAt = (path: string) => {
  const rootRoute = createRootRoute({ component: Root });
  const routeTree = rootRoute.addChildren([
    createRoute({ getParentRoute: () => rootRoute, path: '/', component: Page }),
    createRoute({
      getParentRoute: () => rootRoute,
      path: '/s/$token',
      staticData: { bare: true },
      component: Page,
      notFoundComponent: Missing,
      loader: ({ params }) => (params.token === 'gone' ? Promise.reject(notFound()) : undefined),
    }),
  ]);
  const router = createRouter({ routeTree, history: createMemoryHistory({ initialEntries: [path] }) });
  const fetch = vi.fn<ApiFetch>(async () => new Response('{}', { status: 404 }));
  render(
    <ApiClientProvider client={createApiClient(fetch)}>
      <RouterProvider router={router} />
    </ApiClientProvider>,
  );
};

describe('PageLayout', () => {
  it('puts the site header around a site page', async () => {
    renderAt('/');
    await screen.findByText('page');
    expect(screen.getByRole('navigation', { name: 'Site' })).toBeTruthy();
  });

  it('leaves the site out of a bare page: its name only, no navigation', async () => {
    renderAt('/s/abc');
    await screen.findByText('page');
    expect([screen.queryByRole('navigation'), screen.queryByRole('link'), screen.getByRole('banner').textContent]).toEqual([null, null, 'bot-2ch']);
  });

  it("keeps a bare page's not-found bare", async () => {
    renderAt('/s/gone');
    await screen.findByText('missing');
    expect([screen.queryByRole('navigation'), screen.queryByRole('link')]).toEqual([null, null]);
  });
});
