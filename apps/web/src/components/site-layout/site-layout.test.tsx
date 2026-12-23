// @vitest-environment jsdom
import { Outlet, RouterProvider, createMemoryHistory, createRootRoute, createRoute, createRouter } from '@tanstack/react-router';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiClientProvider } from '../../features/api/api-context';
import { type ApiFetch, createApiClient } from '../../features/api/client';
import { SiteLayout } from './index';

const renderLayout = () => {
  const rootRoute = createRootRoute({ component: Outlet });
  const page = () => (
    <SiteLayout>
      <main>page</main>
    </SiteLayout>
  );
  const routeTree = rootRoute.addChildren([createRoute({ getParentRoute: () => rootRoute, path: '/', component: page })]);
  const router = createRouter({ routeTree, history: createMemoryHistory({ initialEntries: ['/'] }) });
  const fetch = vi.fn<ApiFetch>(async () => new Response('{}', { status: 404 }));
  render(
    <ApiClientProvider client={createApiClient(fetch)}>
      <RouterProvider router={router} />
    </ApiClientProvider>,
  );
};

const originalMatchMedia = Object.getOwnPropertyDescriptor(window, 'matchMedia');

afterEach(() => {
  if (originalMatchMedia === undefined) Reflect.deleteProperty(window, 'matchMedia');
  else Object.defineProperty(window, 'matchMedia', originalMatchMedia);
  cleanup();
  vi.restoreAllMocks();
  Reflect.deleteProperty(navigator, 'serviceWorker');
});

describe('SiteLayout', () => {
  it('links to the published threads with a Japanese name in the English navigation', async () => {
    Object.defineProperty(window, 'matchMedia', { configurable: true, value: () => ({ matches: false }) as MediaQueryList });
    renderLayout();

    const link = await screen.findByRole('link', { name: '公開中のスレ' });

    expect([link.getAttribute('href'), link.getAttribute('lang'), link.querySelectorAll('svg[aria-hidden="true"]').length]).toEqual(['/shared', 'ja', 1]);
  });

  it('registers the service worker once at start, without the notification button (no Push API here)', async () => {
    const register = vi.fn<(url: string) => Promise<unknown>>(async () => ({}));
    Object.defineProperty(navigator, 'serviceWorker', { configurable: true, value: { register, ready: new Promise(() => undefined) } });
    Object.defineProperty(window, 'matchMedia', { configurable: true, value: () => ({ matches: false }) as MediaQueryList });
    renderLayout();
    await screen.findByText('page');
    await vi.waitFor(() => expect(register).toHaveBeenCalledExactlyOnceWith('/sw.js'));
  });
});
