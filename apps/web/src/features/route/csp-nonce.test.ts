import { afterEach, describe, expect, it, vi } from 'vitest';

const start = vi.hoisted(() => ({ context: undefined as unknown }));

vi.mock('@tanstack/react-start', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@tanstack/react-start')>()),
  getGlobalStartContext: () => start.context,
}));

afterEach(() => {
  start.context = undefined;
});

describe('getCSPNonce', () => {
  // Without the Start compiler createIsomorphicFn runs its .server() branch, the SSR one.
  it('is the nonce server.ts put in the Start request context', async () => {
    start.context = { nonce: 'abc' };
    const { getCSPNonce } = await import('./csp-nonce');
    expect(getCSPNonce()).toBe('abc');
  });

  it.each([undefined, null, {}, { nonce: 1 }])('refuses a context without one: %j', async (context) => {
    start.context = context;
    const { getCSPNonce, MissingCSPNonceError } = await import('./csp-nonce');
    expect(() => getCSPNonce()).toThrow(new MissingCSPNonceError());
    expect(String(new MissingCSPNonceError())).toBe('MissingCSPNonceError: SSR has no nonce in the Start request context; pass it from server.ts (withPagePolicy)');
  });
});
