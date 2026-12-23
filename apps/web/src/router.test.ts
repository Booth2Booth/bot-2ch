import { expect, it, vi } from 'vitest';
import { apiErrorAdapter } from './features/api/api-error-adapter';
import { ApiError } from './features/api/client';
import { getRouter } from './router';

vi.mock(import('./features/api/api-fetch'), () => ({ getApiFetch: () => async () => new Response(null) }));
vi.mock('./features/route/csp-nonce', () => ({ getCSPNonce: () => undefined }));

it('hands the browser the status and the wait of a read that failed during SSR', () => {
  expect(getRouter().options).toMatchObject({ serializationAdapters: [apiErrorAdapter] });
});

it('reads through a query client that never repeats a refused read by itself', () => {
  const { retry } = getRouter().options.context.queryClient.getDefaultOptions().queries ?? {};

  expect(typeof retry === 'function' && retry(0, new ApiError(429, 'RATE_LIMITED', 60))).toBe(false);
});
