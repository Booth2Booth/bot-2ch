import type { BoardSlug, PageCursor, PostNo } from '@bot-2ch/domain/model';
import type { TopicID } from '@bot-2ch/domain/thread-topic';
import { describe, expect, it, vi } from 'vitest';
import { CURSOR, SLUG, THREAD_ID, board, thread, visiblePost } from '../../server/domain.fixture';
import {
  ApiError,
  type ApiFetch,
  createApiClient,
  deleteBoard,
  deletePost,
  deleteThread,
  fetchPushKey,
  getBoard,
  getViewer,
  getPost,
  getThread,
  getShares,
  getThreadShare,
  listBoards,
  listThreads,
  moveThread,
  publishThreadShare,
  readChunk,
  readPosts,
  registerPush,
  revokeThreadShare,
  search,
  unregisterPush,
  endTopic,
  getTopics,
  setTopic,
} from './client';

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

const urlText = (input: RequestInfo | URL | undefined): string => (input instanceof Request ? input.url : String(input instanceof URL ? input.href : input));

const setup = (response: Response) => {
  const fetch = vi.fn<ApiFetch>(async () => response);
  return { client: createApiClient(fetch), url: () => urlText(fetch.mock.calls[0]?.[0]) };
};

describe('requests', () => {
  it('lists boards, with and without a cursor', async () => {
    const page = { items: [board], nextCursor: null };
    const first = setup(json(page));
    expect(await listBoards(first.client)).toEqual(page);
    expect(first.url()).toBe('/api/boards');
    const next = setup(json(page));
    await listBoards(next.client, CURSOR);
    expect(next.url()).toBe('/api/boards?cursor=cursor-2');
  });

  it('asks who the viewer is', async () => {
    const { client, url } = setup(json({ admin: true }));
    expect(await getViewer(client)).toEqual({ admin: true });
    expect(url()).toBe('/api/viewer');
  });

  it('deletes a board with a JSON body and the CSRF header', async () => {
    const fetch = vi.fn<ApiFetch>(async () => json({ deleted: { board: 'news' } }));

    await deleteBoard(createApiClient(fetch), SLUG, 'spam');

    const [input, init] = fetch.mock.calls[0] ?? [];
    const sent = new Request(new URL(urlText(input), 'https://bbs.example'), init);
    expect([sent.method, new URL(sent.url).pathname]).toEqual(['DELETE', '/api/boards/news']);
    expect(sent.headers.get('x-bot2ch-csrf')).toBe('1');
    expect(sent.headers.get('content-type')).toMatch(/^application\/json/);
    expect(await sent.json()).toEqual({ reason: 'spam' });
  });

  it('reads the share of a thread', async () => {
    const { client, url } = setup(json({ share: { url: 'https://share.example/s/t' } }));
    expect(await getThreadShare(client, THREAD_ID)).toEqual({ url: 'https://share.example/s/t' });
    expect(url()).toBe(`/api/threads/${THREAD_ID}/share`);
  });

  it('reads an unshared thread as null', async () => {
    const { client } = setup(json({ share: null }));
    expect(await getThreadShare(client, THREAD_ID)).toBeNull();
  });

  it('reads the list of published threads', async () => {
    const list = { shares: [{ threadID: THREAD_ID, board: SLUG, title: '雑談スレ', url: 'https://share.example/s/t', publishedAt: 1_700_000_000_000 }], truncated: true };
    const { client, url } = setup(json(list));
    expect(await getShares(client)).toEqual(list);
    expect(url()).toBe('/api/shares');
  });

  it('publishes a thread with an empty JSON body and the CSRF header', async () => {
    const { signal } = new AbortController();
    const fetch = vi.fn<ApiFetch>(async () => json({ share: { url: 'https://share.example/s/t' } }));

    expect(await publishThreadShare(createApiClient(fetch), THREAD_ID, signal)).toEqual({ url: 'https://share.example/s/t' });

    const [input, init] = fetch.mock.calls[0] ?? [];
    const sent = new Request(new URL(urlText(input), 'https://bbs.example'), init);
    expect([sent.method, new URL(sent.url).pathname]).toEqual(['POST', `/api/threads/${THREAD_ID}/share`]);
    expect(init?.signal).toBe(signal);
    expect(sent.headers.get('x-bot2ch-csrf')).toBe('1');
    expect(sent.headers.get('content-type')).toMatch(/^application\/json/);
    expect(await sent.json()).toEqual({});
  });

  it('revokes a share by its URL, sent in the JSON body and never in the request URL, with the CSRF header', async () => {
    const { signal } = new AbortController();
    const fetch = vi.fn<ApiFetch>(async () => json({ revoked: { threadID: THREAD_ID } }));

    await revokeThreadShare(createApiClient(fetch), THREAD_ID, 'https://share.example/s/t', signal);

    const [input, init] = fetch.mock.calls[0] ?? [];
    const sent = new Request(new URL(urlText(input), 'https://bbs.example'), init);
    expect([sent.method, new URL(sent.url).pathname]).toEqual(['DELETE', `/api/threads/${THREAD_ID}/share`]);
    expect(init?.signal).toBe(signal);
    expect(sent.headers.get('x-bot2ch-csrf')).toBe('1');
    expect(sent.headers.get('content-type')).toMatch(/^application\/json/);
    expect(new URL(sent.url).search).toBe('');
    expect(await sent.json()).toEqual({ url: 'https://share.example/s/t' });
  });

  it('moves a thread with the board and the reason in a JSON body and the CSRF header', async () => {
    const fetch = vi.fn<ApiFetch>(async () => json({ moved: { threadID: THREAD_ID, from: 'news', to: 'dev' } }));

    await expect(moveThread(createApiClient(fetch), THREAD_ID, 'dev' as BoardSlug, 'wrong board')).resolves.toBeUndefined();

    const [input, init] = fetch.mock.calls[0] ?? [];
    const sent = new Request(new URL(urlText(input), 'https://bbs.example'), init);
    expect([sent.method, new URL(sent.url).pathname]).toEqual(['POST', `/api/threads/${THREAD_ID}/move`]);
    expect(sent.headers.get('x-bot2ch-csrf')).toBe('1');
    expect(sent.headers.get('content-type')).toMatch(/^application\/json/);
    expect(await sent.json()).toEqual({ board: 'dev', reason: 'wrong board' });
  });

  it('gets the current topics', async () => {
    const answer = { now: 3, topics: [] };
    const { client, url } = setup(json(answer));
    expect(await getTopics(client)).toEqual(answer);
    expect(url()).toBe('/api/topics');
  });

  it.each<[string, (client: ReturnType<typeof createApiClient>) => Promise<void>, string, string, unknown]>([
    ['sets a topic', async (client) => setTopic(client, THREAD_ID, 'tell us', 7), 'POST', `/api/threads/${THREAD_ID}/topic`, { ask: 'tell us', days: 7 }],
    ['ends a topic', async (client) => endTopic(client, 7 as TopicID), 'DELETE', '/api/topics/7', {}],
  ])('%s with a JSON body and the CSRF header', async (_name, write, method, path, body) => {
    const fetch = vi.fn<ApiFetch>(async () => json({}));

    await expect(write(createApiClient(fetch))).resolves.toBeUndefined();

    const [input, init] = fetch.mock.calls[0] ?? [];
    const sent = new Request(new URL(urlText(input), 'https://bbs.example'), init);
    expect([sent.method, new URL(sent.url).pathname]).toEqual([method, path]);
    expect(sent.headers.get('x-bot2ch-csrf')).toBe('1');
    expect(sent.headers.get('content-type')).toMatch(/^application\/json/);
    expect(await sent.json()).toEqual(body);
  });

  it('gets a board', async () => {
    const { client, url } = setup(json(board));
    expect(await getBoard(client, SLUG)).toEqual(board);
    expect(url()).toBe('/api/boards/news');
  });

  it('lists threads in a sort order', async () => {
    const page = { items: [thread], nextCursor: CURSOR };
    const { client, url } = setup(json(page));
    expect(await listThreads(client, SLUG, 'new', 'c3' as PageCursor)).toEqual(page);
    expect(url()).toBe('/api/boards/news/threads?sort=new&cursor=c3');
  });

  it('gets a thread', async () => {
    const { client, url } = setup(json(thread));
    expect(await getThread(client, THREAD_ID)).toEqual(thread);
    expect(url()).toBe(`/api/threads/${THREAD_ID}`);
  });

  it.each([
    [{ kind: 'tail' } as const, 'limit=50&max_chars=20000&tail=1&order=desc'],
    [{ kind: 'before', before: 51 as PostNo } as const, 'limit=50&max_chars=20000&before=51&order=desc'],
    [{ kind: 'after', after: 7 as PostNo } as const, 'limit=50&max_chars=20000&after=7'],
    [{ kind: 'head' } as const, 'limit=50&max_chars=20000'],
    [{ kind: 'after', after: 50 as PostNo, until: 80 as PostNo } as const, 'limit=50&max_chars=20000&after=50&until=80'],
  ])('reads posts in window %o', async (window, query) => {
    const posts = { thread, posts: [visiblePost], nextAfterNo: null };
    const { client, url } = setup(json(posts));
    expect(await readPosts(client, THREAD_ID, window, 20_000)).toEqual(posts);
    expect(url()).toBe(`/api/threads/${THREAD_ID}/posts?${query}`);
  });

  it('gets one post', async () => {
    const { client, url } = setup(json(visiblePost));
    expect(await getPost(client, THREAD_ID, 3 as PostNo)).toEqual(visiblePost);
    expect(url()).toBe(`/api/threads/${THREAD_ID}/posts/3`);
  });

  it('reads a chunk of a body', async () => {
    const chunk = { threadID: THREAD_ID, no: 3, text: 'abc', offset: 10, totalChars: 30, nextOffset: 13, correctedBy: [] };
    const { client, url } = setup(json(chunk));
    expect(await readChunk(client, THREAD_ID, 3 as PostNo, 10, 3)).toEqual(chunk);
    expect(url()).toBe(`/api/threads/${THREAD_ID}/posts/3/chunk?offset=10&length=3`);
  });

  it('searches, on every board or one', async () => {
    const hit = { threadID: THREAD_ID, board: SLUG, no: 1, title: 't', excerpt: 'e', score: 1 };
    const all = setup(json({ hits: [hit], nextCursor: null, searchedFrom: 7 }));
    expect(await search(all.client, 'cats')).toEqual({ hits: [hit], nextCursor: null, searchedFrom: 7 });
    expect(all.url()).toBe('/api/search?q=cats');
    const one = setup(json({ hits: [] }));
    expect(await search(one.client, 'cats', SLUG)).toEqual({ hits: [] });
    expect(one.url()).toBe('/api/search?q=cats&board=news');
  });
});

describe('failures', () => {
  it.each<[string, (client: ReturnType<typeof createApiClient>) => Promise<unknown>]>([
    ['listBoards', async (client) => listBoards(client)],
    ['getBoard', async (client) => getBoard(client, SLUG)],
    ['listThreads', async (client) => listThreads(client, SLUG, 'bump')],
    ['getThread', async (client) => getThread(client, THREAD_ID)],
    ['readPosts', async (client) => readPosts(client, THREAD_ID, { kind: 'tail' }, 1)],
    ['getPost', async (client) => getPost(client, THREAD_ID, 1 as PostNo)],
    ['readChunk', async (client) => readChunk(client, THREAD_ID, 1 as PostNo, 0, 1)],
    ['search', async (client) => search(client, 'q')],
    ['getViewer', async (client) => getViewer(client)],
    ['deleteBoard', async (client) => deleteBoard(client, SLUG, 'spam')],
    ['deleteThread', async (client) => deleteThread(client, THREAD_ID, 'spam')],
    ['deletePost', async (client) => deletePost(client, THREAD_ID, 3 as PostNo, 'spam')],
    ['moveThread', async (client) => moveThread(client, THREAD_ID, 'dev' as BoardSlug, 'spam')],
    ['getThreadShare', async (client) => getThreadShare(client, THREAD_ID)],
    ['getShares', async (client) => getShares(client)],
    ['getTopics', async (client) => getTopics(client)],
    ['setTopic', async (client) => setTopic(client, THREAD_ID, 'tell us', 3)],
    ['endTopic', async (client) => endTopic(client, 7 as TopicID)],
    ['publishThreadShare', async (client) => publishThreadShare(client, THREAD_ID, new AbortController().signal)],
    ['revokeThreadShare', async (client) => revokeThreadShare(client, THREAD_ID, 'https://share.example/s/t', new AbortController().signal)],
  ])('%s throws an ApiError on a non-200 answer', async (_name, request) => {
    const { client } = setup(json({ error: 'STORAGE_UNAVAILABLE' }, 503));
    await expect(request(client)).rejects.toEqual(new ApiError(503, 'STORAGE_UNAVAILABLE'));
  });

  it('throw an ApiError with the body code', async () => {
    const { client } = setup(json({ error: 'THREAD_NOT_FOUND' }, 404));
    await expect(getThread(client, THREAD_ID)).rejects.toEqual(new ApiError(404, 'THREAD_NOT_FOUND'));
  });

  it.each([
    [409, 'ALREADY_ON_BOARD'],
    [409, 'THREAD_MOVED'],
    [403, 'FORBIDDEN'],
    [404, 'BOARD_NOT_FOUND'],
  ])('tells a move refused with %i %s apart', async (status, code) => {
    const { client } = setup(json({ error: code }, status));
    await expect(moveThread(client, THREAD_ID, 'dev' as BoardSlug, 'r')).rejects.toEqual(new ApiError(status, code));
  });

  it.each([
    ['a body without a string error', json({ error: 3 }, 500)],
    ['a body without error', json({ message: 'x' }, 500)],
    ['a null body', json(null, 500)],
    ['a non-JSON body', new Response('oops', { status: 502 })],
  ])('use UNKNOWN for %s', async (_name, response) => {
    const { client } = setup(response);
    await expect(getThread(client, THREAD_ID)).rejects.toEqual(new ApiError(response.status, 'UNKNOWN'));
  });

  it.each<[string, string | null, number | undefined]>([
    ['whole seconds', '60', 60],
    ['a day', '86400', 86_400],
    ['more than a day (timers overflow after 24 days)', '86401', 86_400],
    ['more digits than a number holds', '9'.repeat(400), 86_400],
    ['no header', null, undefined],
    ['an HTTP date', 'Fri, 25 Dec 2026 00:00:00 GMT', undefined],
    ['seconds with a unit', '60s', undefined],
    ['a signed number', '-60', undefined],
  ])('keep Retry-After as the seconds to wait: %s', async (_name, header, expected) => {
    const headers = header === null ? undefined : { 'retry-after': header };
    const { client } = setup(new Response(JSON.stringify({ error: 'RATE_LIMITED' }), { status: 429, headers }));

    await expect(getViewer(client)).rejects.toMatchObject({ status: 429, code: 'RATE_LIMITED', retryAfterSeconds: expected });
  });

  it('name themselves and say what failed', () => {
    const error = new ApiError(404, 'X');
    expect(error.name).toBe('ApiError');
    expect(error.message).toBe('API request failed: 404 X');
    expect([error.status, error.code]).toEqual([404, 'X']);
  });
});

describe('push requests', () => {
  const sentOf = (fetch: ReturnType<typeof vi.fn<ApiFetch>>) => {
    const [input, init] = fetch.mock.calls[0] ?? [];
    return new Request(new URL(urlText(input), 'https://bbs.example'), init);
  };
  const subscription = { endpoint: 'https://fcm.googleapis.com/fcm/send/a', keys: { p256dh: 'P', auth: 'A' } };

  it('reads the VAPID public key, and throws PUSH_UNAVAILABLE without one', async () => {
    const { client, url } = setup(json({ publicKey: 'PUB' }));
    expect(await fetchPushKey(client)).toBe('PUB');
    expect(url()).toBe('/api/web-push/key');
    await expect(fetchPushKey(setup(json({ error: 'PUSH_UNAVAILABLE' }, 503)).client)).rejects.toEqual(new ApiError(503, 'PUSH_UNAVAILABLE'));
  });

  it('registers a subscription with the CSRF header', async () => {
    const fetch = vi.fn<ApiFetch>(async () => new Response(null, { status: 204 }));
    await registerPush(createApiClient(fetch), subscription);
    const sent = sentOf(fetch);
    expect([sent.method, new URL(sent.url).pathname, sent.headers.get('x-bot2ch-csrf')]).toEqual(['POST', '/api/web-push/subscriptions', '1']);
    expect(await sent.json()).toEqual(subscription);
  });

  it('throws the server’s code when registering fails', async () => {
    await expect(registerPush(setup(json({ error: 'PUSH_ENDPOINT_TAKEN' }, 409)).client, subscription)).rejects.toEqual(new ApiError(409, 'PUSH_ENDPOINT_TAKEN'));
  });

  it('unregisters an endpoint with the CSRF header', async () => {
    const fetch = vi.fn<ApiFetch>(async () => new Response(null, { status: 204 }));
    await unregisterPush(createApiClient(fetch), subscription.endpoint);
    const sent = sentOf(fetch);
    expect([sent.method, new URL(sent.url).pathname, sent.headers.get('x-bot2ch-csrf')]).toEqual(['DELETE', '/api/web-push/subscriptions', '1']);
    expect(await sent.json()).toEqual({ endpoint: subscription.endpoint });
    await expect(unregisterPush(setup(json({ error: 'STORAGE_UNAVAILABLE' }, 503)).client, 'x')).rejects.toEqual(new ApiError(503, 'STORAGE_UNAVAILABLE'));
  });
});
