import { describe, expect, it, vi } from 'vitest';
import { IMAGE_ID } from '../../server/attachment.fixture';
import { THREAD_ID, thread, visiblePost } from '../../server/domain.fixture';
import { ApiError, type ApiFetch } from '../api/client';
import { threadPostsKey } from '../thread/cache';
import { createShareClient, loadSharedThread, sharedThreadCache, sharePolicy } from './share-thread';

const TOKEN = 'AbCdEfGhIjKlMnOpQrStUvWxYz0123456789-_AbCdE';
const head = { thread, posts: [visiblePost], nextAfterNo: null, nextBeforeNo: null };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const urlText = (input: RequestInfo | URL | undefined): string => (input instanceof Request ? input.url : String(input instanceof URL ? input.href : input));

describe('loadSharedThread', () => {
  it('reads the head page from the share host and names the thread it holds', async () => {
    const fetch = vi.fn<ApiFetch>(async () => json(head));
    expect(await loadSharedThread(createShareClient(TOKEN, fetch))).toEqual({ threadID: THREAD_ID, title: thread.title, head });
    expect(fetch.mock.calls.map(([input]) => urlText(input))).toEqual([`/s/${TOKEN}/api/posts?limit=50&max_chars=20000`]);
  });

  it('fails with the API error (a 404 for an unknown or revoked token)', async () => {
    const fetch = vi.fn<ApiFetch>(async () => json({ error: 'NOT_FOUND' }, 404));
    await expect(loadSharedThread(createShareClient(TOKEN, fetch))).rejects.toEqual(new ApiError(404, 'NOT_FOUND'));
  });
});

describe('sharedThreadCache', () => {
  it('is a cache of its own holding the head page where the thread view reads it', () => {
    const cache = sharedThreadCache({ threadID: THREAD_ID, title: thread.title, head });
    expect(cache.getQueryData(threadPostsKey(THREAD_ID))).toEqual({ pages: [head], pageParams: [{ kind: 'head' }] });
    expect(sharedThreadCache({ threadID: THREAD_ID, title: thread.title, head })).not.toBe(cache);
  });
});

describe('sharePolicy', () => {
  it('serves files from the share path, shows trips as text and stays still', () => {
    const policy = sharePolicy(TOKEN);
    expect([policy.fileURL(IMAGE_ID), policy.tripLinks, policy.live, policy.publishControls, policy.adminControls, policy.backButton, policy.digest, policy.mayWithhold]).toEqual([
      `/s/${TOKEN}/files/${IMAGE_ID}`,
      false,
      false,
      false,
      false,
      false,
      false,
      true,
    ]);
  });
});
