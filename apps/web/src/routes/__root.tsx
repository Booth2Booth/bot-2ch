import { HeadContent, Outlet, Scripts, createRootRouteWithContext, useRouter } from '@tanstack/react-router';
import { type ReactNode, useEffect, useMemo } from 'react';
import { RouterProvider } from 'react-aria-components';
import { NotFound, RouteError } from '../components/route-fallbacks';
import { SiteLayout } from '../components/site-layout';
import { ApiClientProvider } from '../features/api/api-context';
import { PWA_LINKS } from '../features/pwa/head-links';
import { registerServiceWorker } from '../features/pwa/service-worker';
import { SITE_NAME } from '../features/route/page';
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
  useEffect(() => {
    // USEEFFECT_JUSTIFICATION: service workers exist only in the browser; registering here, not in the notification button, keeps the offline page for readers who denied notifications
    void registerServiceWorker('serviceWorker' in navigator ? navigator.serviceWorker : undefined);
  }, []);
  return (
    <RootDocument>
      <RouterProvider navigate={links.navigate} useHref={links.useHref}>
        <ApiClientProvider client={api}>
          <SiteLayout>
            <Outlet />
          </SiteLayout>
        </ApiClientProvider>
      </RouterProvider>
    </RootDocument>
  );
};

export const Route = createRootRouteWithContext<RouterContext>()({
  notFoundComponent: NotFound,
  errorComponent: RouteError,
  head: () => ({
    meta: [
      { charSet: 'utf-8' },
      { name: 'viewport', content: 'width=device-width, initial-scale=1' },
      { name: 'color-scheme', content: 'dark' },
      { name: 'theme-color', content: '#131313' },
      { title: SITE_NAME },
    ],
    links: [{ rel: 'stylesheet', href: stylesURL }, ...PWA_LINKS],
  }),
  component: RootComponent,
});
