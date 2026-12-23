import type { OGImageDeps } from '../services/og-image';
import { fromStorage } from './d1';

// Rendered og:images in the Cache API (per data center). Read only after share.resolve, so a revoked link never gets here.

const STORED_HEADERS = { 'Content-Type': 'image/png', 'Cache-Control': 'public, max-age=604800' };

/** The Cache API keys on a full URL; this one is never fetched. */
const urlOf = (key: string): string => `https://og-image.invalid/${key}.png`;

type OpenCache = () => Promise<Cache>;

const read = async (open: OpenCache, key: string): Promise<Uint8Array<ArrayBuffer> | null> => {
  const cache = await open();
  const stored = await cache.match(urlOf(key));
  return stored === undefined ? null : new Uint8Array(await stored.arrayBuffer());
};

const write = async (open: OpenCache, key: string, png: Uint8Array<ArrayBuffer>): Promise<void> => {
  const cache = await open();
  await cache.put(urlOf(key), new Response(png, { headers: STORED_HEADERS }));
};

export const createOGImageCache = (open: OpenCache): OGImageDeps['cache'] => ({
  get: (key) => fromStorage(read(open, key)),
  put: (key, png) => fromStorage(write(open, key, png)),
});
