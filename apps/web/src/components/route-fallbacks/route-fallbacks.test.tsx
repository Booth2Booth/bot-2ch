// @vitest-environment jsdom
import { Outlet, RouterProvider, createMemoryHistory, createRootRoute, createRoute, createRouter } from '@tanstack/react-router';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../../features/api/client';
import { NotFound, RouteError } from './index';

afterEach(cleanup);

describe('route fallbacks', () => {
  it('says the page was not found, in Japanese, with a way back', () => {
    render(<NotFound />);
    expect(screen.getByRole('heading', { level: 1, name: 'Page not found' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Back to the boards' }).getAttribute('href')).toBe('/');
  });

  it.each<[string, 'loader' | 'component']>([
    ['reads again what the loader failed to read', 'loader'],
    ['draws again a page that failed to draw', 'component'],
  ])('offers a retry that %s', async (_name, failing) => {
    let attempts = 0;
    const failOnce = () => {
      attempts += 1;
      if (attempts === 1) throw new Error('x');
    };
    let broken = failing === 'component';
    const Page = () => {
      if (broken) throw new Error('x');
      return <p>page</p>;
    };
    const rootRoute = createRootRoute({ component: Outlet });
    const router = createRouter({
      routeTree: rootRoute.addChildren([createRoute({ getParentRoute: () => rootRoute, path: '/', loader: failing === 'loader' ? failOnce : undefined, component: Page })]),
      history: createMemoryHistory({ initialEntries: ['/'] }),
      defaultErrorComponent: RouteError,
    });
    render(<RouterProvider router={router} />);
    expect(await screen.findByRole('heading', { level: 1, name: 'Could not load this page' })).toBeTruthy();
    expect(screen.getByText('Wait a moment and try again.')).toBeTruthy();

    broken = false;
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));

    expect(await screen.findByText('page')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
  });

  it('names the wait when the server refused the read', () => {
    render(<RouteError error={new ApiError(429, 'RATE_LIMITED', 60)} reset={vi.fn<() => void>()} />);
    expect(screen.getByText('読み込みが多すぎます。1 分ほど待ってから、もう一度読み込んでください。').getAttribute('lang')).toBe('ja');
    expect(screen.queryByText('Wait a moment and try again.')).toBeNull();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy();
  });

  it('handles a retry that rejects', async () => {
    const failure = new Error('navigation failed');
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const rootRoute = createRootRoute({ component: () => <RouteError error={new Error('x')} reset={vi.fn<() => void>()} /> });
    const router = createRouter({ routeTree: rootRoute, history: createMemoryHistory({ initialEntries: ['/'] }) });
    vi.spyOn(router, 'invalidate').mockRejectedValue(failure);
    render(<RouterProvider router={router} />);

    fireEvent.click(await screen.findByRole('button', { name: 'Try again' }));

    await waitFor(() => expect(log).toHaveBeenCalledWith('[route] try again', failure));
    log.mockRestore();
  });
});
