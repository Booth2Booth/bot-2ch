import { fromStorage } from './d1';
import type { SharedAnswers } from './ports';

// Shared answers in the Cache API (per data center), reachable only through the Worker: the key's host does not exist.

const urlOf = (key: string): string => `https://shared-answers.invalid/${key}`;

type OpenCache = () => Promise<Cache>;

const read = async (open: OpenCache, key: string): Promise<string | null> => {
  const cache = await open();
  const stored = await cache.match(urlOf(key));
  return stored === undefined ? null : stored.text();
};

const write = async (open: OpenCache, key: string, text: string, seconds: number): Promise<void> => {
  const cache = await open();
  await cache.put(urlOf(key), new Response(text, { headers: { 'Content-Type': 'application/json', 'Cache-Control': `public, max-age=${seconds}` } }));
};

export const createSharedAnswers = (open: OpenCache): SharedAnswers => ({
  get: (key) => fromStorage(read(open, key)),
  put: (key, text, seconds) => fromStorage(write(open, key, text, seconds)),
});
