import { createMemoryHistory, createRootRoute, createRoute, createRouter, notFound } from '@tanstack/react-router';
import { describe, expect, it } from 'vitest';
import { PWA_LINKS } from '../features/pwa/head-links';
import { FAVICON_LINKS } from '../features/route/favicon';
import { Route } from './__root';

type Head = (match: { matches: readonly { staticData: { bare?: boolean } }[] }) => { meta: readonly unknown[]; links: readonly unknown[] };
const head = Route.options.head as unknown as Head;
const ROBOTS = { name: 'robots', content: 'noindex,nofollow' };

describe('root head', () => {
  it('has the install links and no robots meta on a site page', () => {
    const { meta, links } = head({ matches: [{ staticData: {} }, { staticData: {} }] });
    expect(links).toEqual(expect.arrayContaining([...FAVICON_LINKS, ...PWA_LINKS]));
    expect(meta).not.toContainEqual(ROBOTS);
  });

  it('keeps the favicon but leaves the install links off a bare page, and adds the robots meta', () => {
    const { meta, links } = head({ matches: [{ staticData: {} }, { staticData: { bare: true } }] });
    expect(links).toEqual([expect.objectContaining({ rel: 'stylesheet' }), ...FAVICON_LINKS]);
    expect(links).not.toContainEqual(expect.objectContaining({ rel: 'manifest' }));
    expect(meta).toContainEqual(ROBOTS);
  });
});

describe('viewport', () => {
  it('covers the safe areas, so env(safe-area-inset-*) is not 0 on a phone with a notch', () => {
    const { meta } = head({ matches: [{ staticData: {} }] });
    expect(meta).toContainEqual({ name: 'viewport', content: 'width=device-width, initial-scale=1, viewport-fit=cover' });
  });
});

/** What the router hands the root's head, for a page and for its loader's notFound. */
const rootHeadMatches = async (path: string) => {
  let seen: readonly { readonly staticData: { readonly bare?: boolean } }[] = [];
  const rootRoute = createRootRoute({
    head: ({ matches }) => {
      seen = matches;
      return {};
    },
  });
  const routeTree = rootRoute.addChildren([
    createRoute({ getParentRoute: () => rootRoute, path: '/', component: () => null }),
    createRoute({
      getParentRoute: () => rootRoute,
      path: '/s/$token',
      staticData: { bare: true },
      notFoundComponent: () => null,
      loader: ({ params }) => (params.token === 'gone' ? Promise.reject(notFound()) : undefined),
    }),
  ]);
  const router = createRouter({ routeTree, history: createMemoryHistory({ initialEntries: [path] }) });
  await router.load();
  return seen.map((match) => match.staticData.bare === true);
};

describe('the matches the root head sees', () => {
  it('include the bare page, also when its loader is not found', async () => {
    expect(await rootHeadMatches('/')).toEqual([false, false]);
    expect(await rootHeadMatches('/s/abc')).toEqual([false, true]);
    expect(await rootHeadMatches('/s/gone')).toEqual([false, true]);
  });
});
