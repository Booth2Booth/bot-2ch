import { createIsomorphicFn } from '@tanstack/react-start';
import { getRequestUrl } from '@tanstack/react-start/server';

export const addressOrigin = (): string => location.origin;

/**
 * The origin of the page being loaded: the request's during SSR, the address bar's after hydration.
 * The server half stays inline, so that the client build drops it together with its server-only import.
 */
export const pageOrigin = createIsomorphicFn()
  .server((): string => getRequestUrl().origin)
  .client(addressOrigin);
