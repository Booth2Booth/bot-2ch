import type { PostNo } from '@bot-2ch/domain/model';
import { QueryClient } from '@tanstack/react-query';
import { describe, expect, it, vi } from 'vitest';
import { THREAD_ID, thread, visiblePost } from '../../server/domain.fixture';
import { type ApiFetch, createApiClient } from '../../features/api/client';
import { threadPostsKey } from '../../features/thread/cache';
import { Route } from './$threadId';

const urlText = (input: RequestInfo | URL | undefined): string => (input instanceof Request ? input.url : String(input instanceof URL ? input.href : input));

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

const page = { thread, posts: [1, 2, 3].map((no) => ({ ...visiblePost, no: no as PostNo })), nextAfterNo: 3, nextBeforeNo: null };
const POSTS = `/api/threads/${THREAD_ID}/posts?limit=50&max_chars=20000`;
const SHARE = `/api/threads/${THREAD_ID}/share`;

const VIEWER = '/api/viewer';

const load = async (share: () => Response, viewer: () => Response = () => json({ admin: true })) => {
  const answers = new Map([
    [SHARE, share],
    [VIEWER, viewer],
  ]);
  const fetch = vi.fn<ApiFetch>(async (input) => (answers.get(urlText(input)) ?? (() => json(page)))());
  const queryClient = new QueryClient();
  const loader = Route.options.loader as unknown as (match: { context: unknown; params: unknown }) => Promise<{ title: string | undefined }>;
  const data = await loader({ context: { queryClient, api: createApiClient(fetch) }, params: { board: 'news', threadId: THREAD_ID } });
  return { data, queryClient, urls: fetch.mock.calls.map(([input]) => urlText(input)).toSorted() };
};

describe('/$board/$threadId loader (SSR)', () => {
  it('reads the first page from >>1, the public link and the viewer, and warms the caches the view reads', async () => {
    const { data, queryClient, urls } = await load(() => json({ share: { url: 'https://share.example/s/t' } }));

    expect(data).toEqual({ title: thread.title });
    expect(urls).toEqual([POSTS, SHARE, VIEWER]);
    expect(queryClient.getQueryData(threadPostsKey(THREAD_ID))).toEqual({ pages: [page], pageParams: [{ kind: 'head' }] });
    expect(queryClient.getQueryData(['thread', THREAD_ID, 'share'])).toEqual({ url: 'https://share.example/s/t' });
    // スレを削除 stands beside the public link's buttons: drawn late, it would push them.
    expect(queryClient.getQueryData(['viewer'])).toEqual({ admin: true });
  });

  it('still loads the thread when neither the public link nor the viewer can be read', async () => {
    const { data } = await load(
      () => json({ error: 'SHARE_UNAVAILABLE' }, 503),
      () => json({ error: 'INTERNAL' }, 500),
    );

    expect(data).toEqual({ title: thread.title });
  });

  // Only the server's loader computes headers, so this reads the option.
  it('is never kept by a cache: its HTML holds the public URL, as the API answer does', () => {
    const headers: unknown = Reflect.get(Route.options, 'headers');

    expect(typeof headers === 'function' ? headers() : undefined).toEqual({ 'Cache-Control': 'private, no-store' });
  });
});
