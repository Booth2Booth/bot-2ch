// The app's RouterProvider for react-aria-components links (routes/__root.tsx): an in-page fragment (`#res-N`) is not
// a route, so the router neither builds its href (it would make it a path) nor navigates to it (the link's onPress
// does the move). `/files/` is the server's: its href stays as it is too, and the browser itself goes there.

import type { AnyRouter } from '@tanstack/react-router';

const isFragment = (href: string): boolean => href.startsWith('#');

const isFile = (href: string): boolean => href.startsWith('/files/');

/** The href a link renders: a fragment or a file as it is, anything else built by the router. */
export const routerHref = (href: string, build: (to: string) => string): string => (isFragment(href) || isFile(href) ? href : build(href));

const leavePage = (to: string): void => window.location.assign(to);

/** A link's client navigation: nothing for a fragment, the browser's own for a file, the router's for anything else. */
export const routerNavigate = async (href: string, go: (to: string) => Promise<void>, leave: (to: string) => void = leavePage): Promise<void> => {
  if (isFragment(href)) return;
  if (isFile(href)) {
    leave(href);
    return;
  }
  await go(href);
};

/** The RouterProvider props for the app's router (routes/__root.tsx). */
export const routerLinks = (router: AnyRouter): { readonly useHref: (href: string) => string; readonly navigate: (href: string) => Promise<void> } => ({
  useHref: (href) => routerHref(href, (to) => router.buildLocation({ to }).href),
  navigate: async (href) => routerNavigate(href, async (to) => router.navigate({ to })),
});
