import { StorageUnavailableError } from '@bot-2ch/domain/errors';
import { err, ok } from 'neverthrow';
import { describe, expect, it, vi } from 'vitest';
import { createSharedAnswers } from './shared-answers';

const URL_OF_KEY = 'https://shared-answers.invalid/posts-24h';

const fakeCache = (stored?: Response) => {
  const match = vi.fn<(url: string) => Promise<Response | undefined>>(async () => stored);
  const put = vi.fn<(url: string, response: Response) => Promise<void>>(async () => undefined);
  return { match, put, cache: { match, put } as unknown as Cache };
};

describe('createSharedAnswers', () => {
  it('reads the text stored under the key', async () => {
    const { cache, match } = fakeCache(new Response('{"a":1}'));

    expect(await createSharedAnswers(async () => cache).get('posts-24h')).toEqual(ok('{"a":1}'));
    expect(match.mock.calls).toEqual([[URL_OF_KEY]]);
  });

  it('answers null for a miss', async () => {
    expect(await createSharedAnswers(async () => fakeCache().cache).get('posts-24h')).toEqual(ok(null));
  });

  it('stores a response the cache drops after the given seconds', async () => {
    const { cache, put } = fakeCache();

    expect(await createSharedAnswers(async () => cache).put('posts-24h', '[]', 60)).toEqual(ok(undefined));

    const [url, response] = put.mock.calls[0] ?? [];
    expect([url, response?.status, response?.headers.get('cache-control'), await response?.text()]).toEqual([URL_OF_KEY, 200, 'public, max-age=60', '[]']);
  });

  it('turns a runtime without the Cache API into an error, never a throw', async () => {
    const answers = createSharedAnswers(() => {
      throw new ReferenceError('caches is not defined');
    });

    expect(await answers.get('posts-24h')).toEqual(err(new StorageUnavailableError()));
    expect(await answers.put('posts-24h', '[]', 60)).toEqual(err(new StorageUnavailableError()));
  });
});
