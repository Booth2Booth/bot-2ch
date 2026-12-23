// @vitest-environment jsdom
import { Outlet, RouterProvider, createMemoryHistory, createRootRoute, createRoute, createRouter } from '@tanstack/react-router';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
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

beforeEach(() => {
  // jsdom has no CSS.escape; react-aria's overlays use it.
  globalThis.CSS = { escape: (value: string) => value } as typeof CSS;
});

afterEach(() => {
  if (originalMatchMedia === undefined) Reflect.deleteProperty(window, 'matchMedia');
  else Object.defineProperty(window, 'matchMedia', originalMatchMedia);
  cleanup();
  vi.restoreAllMocks();
  Reflect.deleteProperty(navigator, 'serviceWorker');
});

describe('SiteLayout', () => {
  it('has the pages in its menu, each in its own language, and no notification setting where there is no Push API', async () => {
    Object.defineProperty(window, 'matchMedia', { configurable: true, value: () => ({ matches: false }) as MediaQueryList });
    renderLayout();

    fireEvent.click(await screen.findByRole('button', { name: 'メニュー' }));

    const items = await screen.findAllByRole('menuitem');
    expect(items.map((item) => [item.textContent, item.getAttribute('href'), item.getAttribute('lang'), item.querySelectorAll('svg[aria-hidden="true"]').length])).toEqual([
      ['Hot', '/hot', 'en', 1],
      ['Search', '/search', 'en', 1],
      ['公開中のスレ', '/shared', 'ja', 1],
    ]);
    expect(screen.queryByRole('separator')).toBeNull();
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
