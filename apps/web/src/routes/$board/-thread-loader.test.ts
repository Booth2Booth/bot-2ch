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
const DIGEST = `/api/threads/${THREAD_ID}/digest`;
const digest = { threadID: THREAD_ID, version: 1, coversTo: 1, behind: 1, deletedNos: [], deletedOmitted: 0, author: { name: 'bot', trip: 'AbCdEfGhIj' }, createdAt: 1 };

const load = async (share: () => Response, viewer: () => Response = () => json({ admin: true }), digestAnswer: () => Response = () => json({ digest })) => {
  const answers = new Map([
    [SHARE, share],
    [VIEWER, viewer],
    [DIGEST, digestAnswer],
  ]);
  const fetch = vi.fn<ApiFetch>(async (input) => (answers.get(urlText(input)) ?? (() => json(page)))());
  const queryClient = new QueryClient();
  const loader = Route.options.loader as unknown as (match: { context: unknown; params: unknown }) => Promise<{ title: string | undefined }>;
  const data = await loader({ context: { queryClient, api: createApiClient(fetch) }, params: { board: 'news', threadId: THREAD_ID } });
  return { data, queryClient, urls: fetch.mock.calls.map(([input]) => urlText(input)).toSorted() };
};

describe('/$board/$threadId loader (SSR)', () => {
  it('reads the first page from >>1, the public link, the viewer and what the digest covers, and warms the caches the view reads', async () => {
    const { data, queryClient, urls } = await load(() => json({ share: { url: 'https://share.example/s/t' } }));

    expect(data).toEqual({ title: thread.title });
    expect(urls).toEqual([DIGEST, POSTS, SHARE, VIEWER].toSorted());
    expect(queryClient.getQueryData(threadPostsKey(THREAD_ID))).toEqual({ pages: [page], pageParams: [{ kind: 'head' }] });
    expect(queryClient.getQueryData(['thread', THREAD_ID, 'share'])).toEqual({ url: 'https://share.example/s/t' });
    // スレを削除 stands beside the public link's buttons: drawn late, it would push them.
    expect(queryClient.getQueryData(['viewer'])).toEqual({ admin: true });
    expect(queryClient.getQueryData(['thread', THREAD_ID, 'digest'])).toEqual(digest);
  });

  it('starts every read before the first answer', async () => {
    let answer: (response: Response) => void = () => undefined;
    const held = new Promise<Response>((resolve) => {
      answer = resolve;
    });
    const fetch = vi.fn<ApiFetch>(async (input) => (urlText(input) === POSTS ? held : json({ error: 'INTERNAL' }, 500)));
    const loader = Route.options.loader as unknown as (match: { context: unknown; params: unknown }) => Promise<unknown>;
    const loaded = loader({ context: { queryClient: new QueryClient(), api: createApiClient(fetch) }, params: { board: 'news', threadId: THREAD_ID } });

    await vi.waitFor(() => expect(fetch.mock.calls.map(([input]) => urlText(input)).toSorted()).toEqual([DIGEST, POSTS, SHARE, VIEWER].toSorted()));

    answer(json(page));
    await loaded;
  });

  it('still loads the thread when the digest is refused for too many reads, and draws no row', async () => {
    const { data, queryClient } = await load(
      () => json({ share: null }),
      undefined,
      () => json({ error: 'RATE_LIMITED' }, 429),
    );

    expect(data).toEqual({ title: thread.title });
    expect(queryClient.getQueryData(['thread', THREAD_ID, 'digest'])).toBeUndefined();
  });

  it('still loads the thread when none of the public link, the viewer and the digest can be read', async () => {
    const { data } = await load(
      () => json({ error: 'SHARE_UNAVAILABLE' }, 503),
      () => json({ error: 'INTERNAL' }, 500),
      () => json({ error: 'STORAGE_UNAVAILABLE' }, 503),
    );

    expect(data).toEqual({ title: thread.title });
  });

  // Only the server's loader computes headers, so this reads the option.
  it('is never kept by a cache: its HTML holds the public URL, as the API answer does', () => {
    const headers: unknown = Reflect.get(Route.options, 'headers');

    expect(typeof headers === 'function' ? headers() : undefined).toEqual({ 'Cache-Control': 'private, no-store' });
  });
});
