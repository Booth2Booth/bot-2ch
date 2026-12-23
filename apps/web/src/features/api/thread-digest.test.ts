import type { PostNo, Trip } from '@bot-2ch/domain/model';
import type { DigestStatus } from '@bot-2ch/domain/thread-digest';
import { QueryClient } from '@tanstack/react-query';
import { describe, expect, it, vi } from 'vitest';
import { THREAD_ID } from '../../server/domain.fixture';
import { ApiError, type ApiFetch, createApiClient } from './client';
import { isDigestGone, threadDigestQueryOptions, threadDigestTextQueryOptions } from './thread-digest';

const STATUS: DigestStatus = {
  threadID: THREAD_ID,
  version: 3,
  coversTo: 120 as PostNo,
  behind: 14,
  deletedNos: [],
  deletedOmitted: 0,
  author: { name: 'bot', trip: 'AbCdEfGhIj' as Trip },
  createdAt: 1,
};

const urlText = (input: RequestInfo | URL | undefined): string => (input instanceof Request ? input.url : String(input instanceof URL ? input.href : input));

const setup = (body: unknown, status = 200) => {
  const fetch = vi.fn<ApiFetch>(async () => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } }));
  return { client: createApiClient(fetch), urls: () => fetch.mock.calls.map(([input]) => urlText(input)), queryClient: new QueryClient() };
};

describe('threadDigestQueryOptions', () => {
  it.each([STATUS, null])('reads what the digest covers (%o), again on every visit', async (digest) => {
    const { client, urls, queryClient } = setup({ digest });
    const options = threadDigestQueryOptions(client, THREAD_ID);

    expect(options.queryKey).toEqual(['thread', THREAD_ID, 'digest']);
    expect(await queryClient.fetchQuery(options)).toEqual(digest);
    await queryClient.fetchQuery(options);
    expect(urls()).toEqual([`/api/threads/${THREAD_ID}/digest`, `/api/threads/${THREAD_ID}/digest`]);
  });

  it('never retries: the page is waiting for it', async () => {
    const { client, urls } = setup({ error: 'STORAGE_UNAVAILABLE' }, 503);
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: 3, retryDelay: 0 } } });

    await expect(queryClient.fetchQuery(threadDigestQueryOptions(client, THREAD_ID))).rejects.toEqual(new ApiError(503, 'STORAGE_UNAVAILABLE'));
    expect(urls()).toHaveLength(1);
  });
});

describe('threadDigestTextQueryOptions', () => {
  it('reads the text of one version once, under its own key', async () => {
    const { client, urls, queryClient } = setup({ digest: { ...STATUS, body: 'done >>1' } });
    const options = threadDigestTextQueryOptions(client, THREAD_ID, 3);

    expect(options.queryKey).toEqual(['thread', THREAD_ID, 'digest', 3]);
    expect(await queryClient.fetchQuery(options)).toEqual({ ...STATUS, body: 'done >>1' });
    await queryClient.fetchQuery(options);
    expect(urls()).toEqual([`/api/threads/${THREAD_ID}/digest/3`]);
  });

  it('fails at once on a removed version', async () => {
    const { client, urls, queryClient } = setup({ error: 'THREAD_DIGEST_NOT_FOUND' }, 404);

    await expect(queryClient.fetchQuery(threadDigestTextQueryOptions(client, THREAD_ID, 3))).rejects.toEqual(new ApiError(404, 'THREAD_DIGEST_NOT_FOUND'));
    expect(urls()).toHaveLength(1);
  });
});

describe('isDigestGone', () => {
  it.each([
    [new ApiError(404, 'THREAD_DIGEST_NOT_FOUND'), true],
    [new ApiError(429, 'RATE_LIMITED'), false],
    [new ApiError(503, 'STORAGE_UNAVAILABLE'), false],
    [new Error('offline'), false],
    [undefined, false],
  ])('%o → %s', (error, isGone) => {
    expect(isDigestGone(error)).toBe(isGone);
  });
});
