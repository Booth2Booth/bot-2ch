import { describe, expect, it, vi } from 'vitest';
import { registerServiceWorker } from './service-worker';

describe('registerServiceWorker', () => {
  it('registers /sw.js', async () => {
    const register = vi.fn<(url: string) => Promise<unknown>>(async () => undefined);
    expect(await registerServiceWorker({ register })).toBe('registered');
    expect(register).toHaveBeenCalledWith('/sw.js');
  });

  it('answers instead of rejecting when the browser refuses', async () => {
    expect(await registerServiceWorker({ register: async () => Promise.reject(new Error('SecurityError')) })).toBe('failed');
  });

  it('does nothing without service workers', async () => {
    expect(await registerServiceWorker(undefined)).toBe('unsupported');
  });
});
