import type { StaticDataRouteOption } from '@tanstack/react-router';
import { PWA_LINKS } from '../pwa/head-links';

// A bare page (the public share page) is drawn without the site: no header, no service worker, no install links.

declare module '@tanstack/react-router' {
  interface StaticDataRouteOption {
    /** Render without the site layout, the service worker and the PWA links. */
    readonly bare?: boolean;
  }
}

export const ROBOTS_NOINDEX = { name: 'robots', content: 'noindex,nofollow' } as const;

/** Whether the deepest match (the page, or the page's not-found) asked to be bare. */
export const isBare = (matches: readonly { readonly staticData: StaticDataRouteOption }[]): boolean => matches.at(-1)?.staticData.bare === true;

/** The root head's part that differs: robots meta on a bare page, the install links on the site's. */
export const bareHead = (bare: boolean) => (bare ? { meta: [ROBOTS_NOINDEX], links: [] } : { meta: [], links: PWA_LINKS });
