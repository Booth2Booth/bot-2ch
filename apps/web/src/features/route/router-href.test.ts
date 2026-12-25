// @vitest-environment jsdom
import { createMemoryHistory, createRootRoute, createRoute, createRouter } from '@tanstack/react-router';
import { describe, expect, it, vi } from 'vitest';
import { routerHref, routerLinks, routerNavigate } from './router-href';

const build = (to: string): string => `/news/abc/${to}`;

describe('routerHref', () => {
  it('keeps an in-page fragment as it is (the router would make it a path)', () => {
    expect(routerHref('#res-3', build)).toBe('#res-3');
  });

  it.each(['/files/01ABC', '/files/01ABC?download'])('keeps %s as it is: the server answers it, not a route', (href) => {
    expect(routerHref(href, build)).toBe(href);
  });

  it('builds a href that only looks like a file', () => {
    expect(routerHref('/files', build)).toBe('/news/abc//files');
    expect(routerHref('/news/files/1', build)).toBe('/news/abc//news/files/1');
  });

  it('lets the router build any other href', () => {
    expect(routerHref('/trips/abc', build)).toBe('/news/abc//trips/abc');
    expect(routerHref('', build)).toBe('/news/abc/');
  });
});

describe('routerNavigate', () => {
  it('leaves an in-page fragment to the link (no route change)', async () => {
    const go = vi.fn<(to: string) => Promise<void>>(async () => undefined);
    await routerNavigate('#res-3', go, vi.fn<(to: string) => void>());
    expect(go).not.toHaveBeenCalled();
  });

  it('navigates to any other href', async () => {
    const go = vi.fn<(to: string) => Promise<void>>(async () => undefined);
    await routerNavigate('/trips/abc', go, vi.fn<(to: string) => void>());
    expect(go).toHaveBeenCalledExactlyOnceWith('/trips/abc');
  });

  it('hands a file to the browser, and nothing else', async () => {
    const go = vi.fn<(to: string) => Promise<void>>(async () => undefined);
    const leave = vi.fn<(to: string) => void>();
    await routerNavigate('/files/01ABC?download', go, leave);
    expect([go.mock.calls, leave.mock.calls]).toEqual([[], [['/files/01ABC?download']]]);
    await routerNavigate('/trips/abc', go, leave);
    await routerNavigate('#res-3', go, leave);
    expect([go.mock.calls, leave.mock.calls.length]).toEqual([[['/trips/abc']], 1]);
  });

  it("passes the router's failure on to the link", async () => {
    await expect(routerNavigate('/trips/abc', async () => Promise.reject(new Error('blocked')), vi.fn<(to: string) => void>())).rejects.toThrow('blocked');
  });
});

describe('routerLinks', () => {
  const threadRouter = async () => {
    const root = createRootRoute();
    const thread = createRoute({ getParentRoute: () => root, path: '/$board/$threadId' });
    const router = createRouter({ routeTree: root.addChildren([thread]), history: createMemoryHistory({ initialEntries: ['/news/abc'] }) });
    await router.load();
    return router;
  };

  it('renders a fragment href as it is and builds a route href', async () => {
    const links = routerLinks(await threadRouter());
    expect(links.useHref('#res-3')).toBe('#res-3');
    expect(links.useHref('/news/def')).toBe('/news/def');
  });

  it('leaves the page for a file, the route unchanged', async () => {
    const router = await threadRouter();
    const assign = vi.fn<(to: string) => void>();
    vi.stubGlobal('window', { location: { assign } });
    await routerLinks(router).navigate('/files/01ABC?download');
    vi.unstubAllGlobals();
    expect(assign.mock.calls).toEqual([['/files/01ABC?download']]);
    expect(router.history.location.href).toBe('/news/abc');
  });

  it('stays on the page for a fragment and routes to anything else', async () => {
    const router = await threadRouter();
    const links = routerLinks(router);
    await links.navigate('#res-3');
    expect(router.history.location.href).toBe('/news/abc');
    await links.navigate('/news/def');
    expect(router.history.location.href).toBe('/news/def');
  });
});
