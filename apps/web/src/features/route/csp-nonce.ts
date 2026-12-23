import { createIsomorphicFn, getGlobalStartContext } from '@tanstack/react-start';

export class MissingCSPNonceError extends Error {
  override readonly name = 'MissingCSPNonceError';

  constructor() {
    super('SSR has no nonce in the Start request context; pass it from server.ts (withPagePolicy)');
  }
}

const nonceFromContext = (context: unknown): string => {
  const nonce: unknown = typeof context === 'object' && context !== null && 'nonce' in context ? context.nonce : undefined;
  if (typeof nonce !== 'string') throw new MissingCSPNonceError();
  return nonce;
};

/** The page policy's nonce during SSR. In the browser the router reads it back from the page itself. */
export const getCSPNonce = createIsomorphicFn().server((): string => nonceFromContext(getGlobalStartContext()));
