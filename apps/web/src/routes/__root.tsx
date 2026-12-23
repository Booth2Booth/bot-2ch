import { HeadContent, Outlet, Scripts, createRootRouteWithContext, useRouter } from '@tanstack/react-router';
import { type ReactNode, useMemo } from 'react';
import { RouterProvider } from 'react-aria-components';
import { NotFound, RouteError } from '../components/route-fallbacks';
import { PageLayout } from '../components/page-layout';
import { ApiClientProvider } from '../features/api/api-context';
import { bareHead, isBare } from '../features/route/bare';
import { SITE_NAME } from '../config/site-name';
import { FAVICON_LINKS } from '../features/route/favicon';
import { routerLinks } from '../features/route/router-href';
import type { RouterContext } from '../router';
import stylesURL from '../styles.css?url';

declare module 'react-aria-components' {
  interface RouterConfig {
    href: string;
  }
}

const RootDocument = ({ children }: { readonly children: ReactNode }) => (
  <html lang="ja">
    <head>
      <HeadContent />
    </head>
    <body>
      {children}
      <Scripts />
    </body>
  </html>
);

const RootComponent = () => {
  const router = useRouter();
  const { api } = Route.useRouteContext();
  const links = useMemo(() => routerLinks(router), [router]);
  return (
    <RootDocument>
      <RouterProvider navigate={links.navigate} useHref={links.useHref}>
        <ApiClientProvider client={api}>
          <PageLayout>
            <Outlet />
          </PageLayout>
        </ApiClientProvider>
      </RouterProvider>
    </RootDocument>
  );
};

const rootHead = (bare: boolean) => {
  const extra = bareHead(bare);
  return {
    meta: [
      { charSet: 'utf-8' },
      // The page draws under the notch and the home bar; the layouts and what floats keep to env(safe-area-inset-*).
      { name: 'viewport', content: 'width=device-width, initial-scale=1, viewport-fit=cover' },
      { name: 'color-scheme', content: 'dark' },
      { name: 'theme-color', content: '#131313' },
      { title: SITE_NAME },
      ...extra.meta,
    ],
    links: [{ rel: 'stylesheet', href: stylesURL }, ...FAVICON_LINKS, ...extra.links],
  };
};

export const Route = createRootRouteWithContext<RouterContext>()({
  notFoundComponent: NotFound,
  errorComponent: RouteError,
  head: ({ matches }) => rootHead(isBare(matches)),
  component: RootComponent,
});
