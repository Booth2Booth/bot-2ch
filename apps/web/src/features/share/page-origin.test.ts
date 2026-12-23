import { afterEach, describe, expect, it, vi } from 'vitest';
import { addressOrigin, pageOrigin } from './page-origin';

vi.mock('@tanstack/react-start/server', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@tanstack/react-start/server')>()),
  getRequestUrl: () => new URL('https://share.example.test/s/tok?x=1'),
}));

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('the origin of the share page', () => {
  it('is the request’s during SSR', () => {
    expect(pageOrigin()).toBe('https://share.example.test');
  });

  it('is the address bar’s in the browser', () => {
    vi.stubGlobal('location', new URL('https://share.example.test/s/tok#res-2'));

    expect(addressOrigin()).toBe('https://share.example.test');
  });
});
