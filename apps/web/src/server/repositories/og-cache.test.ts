import { StorageUnavailableError } from '@bot-2ch/domain/errors';
import { err, ok } from 'neverthrow';
import { describe, expect, it, vi } from 'vitest';
import { createOGImageCache } from './og-cache';

const URL_OF_KEY = 'https://og-image.invalid/abc.png';
const png = new Uint8Array([1, 2, 3]);

const fakeCache = (stored?: Response) => {
  const match = vi.fn<(url: string) => Promise<Response | undefined>>(async () => stored);
  const put = vi.fn<(url: string, response: Response) => Promise<void>>(async () => undefined);
  return { match, put, cache: { match, put } as unknown as Cache };
};

describe('createOGImageCache', () => {
  it('reads the bytes stored under the key', async () => {
    const { cache, match } = fakeCache(new Response(png));

    expect(await createOGImageCache(async () => cache).get('abc')).toEqual(ok(png));
    expect(match.mock.calls).toEqual([[URL_OF_KEY]]);
  });

  it('answers null for a miss', async () => {
    expect(await createOGImageCache(async () => fakeCache().cache).get('abc')).toEqual(ok(null));
  });

  it('stores a response the cache accepts, for a week', async () => {
    const { cache, put } = fakeCache();

    expect(await createOGImageCache(async () => cache).put('abc', png)).toEqual(ok(undefined));

    const [url, response] = put.mock.calls[0] ?? [];
    expect([url, response?.status, response?.headers.get('cache-control'), response?.headers.get('content-type')]).toEqual([URL_OF_KEY, 200, 'public, max-age=604800', 'image/png']);
    expect(new Uint8Array((await response?.arrayBuffer()) ?? new ArrayBuffer(0))).toEqual(png);
  });

  it('turns a runtime without the Cache API into an error, never a throw', async () => {
    const cache = createOGImageCache(() => {
      throw new ReferenceError('caches is not defined');
    });

    expect(await cache.get('abc')).toEqual(err(new StorageUnavailableError()));
    expect(await cache.put('abc', png)).toEqual(err(new StorageUnavailableError()));
  });
});
