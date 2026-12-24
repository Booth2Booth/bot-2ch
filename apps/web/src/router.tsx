import type { QueryClient } from '@tanstack/react-query';
import { createRouter } from '@tanstack/react-router';
import { setupRouterSsrQueryIntegration } from '@tanstack/react-router-ssr-query';
import { NotFound, RouteError } from './components/route-fallbacks';
import { apiErrorAdapter } from './features/api/api-error-adapter';
import { getApiFetch } from './features/api/api-fetch';
import { type ApiClient, createApiClient } from './features/api/client';
import { createQueryClient } from './features/api/query-client';
import { getCSPNonce } from './features/route/csp-nonce';
import { routeTree } from './routeTree.gen';

export type RouterContext = {
  readonly queryClient: QueryClient;
  readonly api: ApiClient;
};

/**
 * Start adds these adapters to its own on both sides. createRouter's type leaves the option to createStart,
 * which would drop Start's default CSRF middleware: hence the spread.
 */
const serialization = { serializationAdapters: [apiErrorAdapter] };

/** A new router, QueryClient and API client per request on the server (no cache shared between requests). */
export const getRouter = () => {
  const queryClient = createQueryClient();
  const context: RouterContext = { queryClient, api: createApiClient(getApiFetch()) };
  const router = createRouter({
    routeTree,
    context,
    ssr: { nonce: getCSPNonce() },
    scrollRestoration: true,
    defaultPreload: 'intent',
    defaultNotFoundComponent: NotFound,
    defaultErrorComponent: RouteError,
    ...serialization,
  });
  setupRouterSsrQueryIntegration({ router, queryClient });
  return router;
};

declare module '@tanstack/react-router' {
  interface Register {
    router: ReturnType<typeof getRouter>;
  }
}
