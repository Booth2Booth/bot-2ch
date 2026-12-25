import {
  BoardNotFoundError,
  ForbiddenError,
  PostNotFoundError,
  RealtimeUnavailableError,
  ShareUnavailableError,
  StorageUnavailableError,
  ThreadAlreadyOnBoardError,
  ThreadMovedError,
  ThreadNotFoundError,
  TopicLimitError,
  ValidationError,
} from '@bot-2ch/domain/errors';
import type { Topic, TopicID } from '@bot-2ch/domain/thread-topic';
import { Hono } from 'hono';
import type { BoardSlug, Post } from '@bot-2ch/domain/model';
import { errAsync, okAsync } from 'neverthrow';
import { describe, expect, it, vi } from 'vitest';
import { requestApp } from '../app.fixture';
import { MASKED_SECRET, maskedImage } from '../attachment.fixture';
import { deletedPost, no, thread, THREAD_ID, visiblePost } from '../domain.fixture';
import { CHART_BODY, chartPost } from '../ui-fence.fixture';
import { CSRF_HEADER } from '../csrf-header';
import { fakeEnv, fakeExecutionContext } from '../env.fixture';
import { fakeServices } from '../services/fake.fixture';
import type { HonoEnv, ModerationService, PostService, RealtimeService, ShareService, ThreadService, TopicService } from '../services/types';
import { threadRoutes } from './threads';

const base = `/api/threads/${THREAD_ID}`;

const visibleState = visiblePost.state as Extract<Post['state'], { kind: 'visible' }>;

describe('GET /api/threads/:id', () => {
  it('returns the thread', async () => {
    const get = vi.fn<ThreadService['get']>(() => okAsync(thread));

    const res = await requestApp(base, { thread: { get } });

    expect(await res.json()).toEqual(thread);
    expect(get).toHaveBeenCalledWith(THREAD_ID);
  });

  it('maps ThreadNotFoundError to 404', async () => {
    const res = await requestApp(base, { thread: { get: (id) => errAsync(new ThreadNotFoundError(id)) } });

    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: 'THREAD_NOT_FOUND' });
  });

  it('rejects an ID that is not a ULID', async () => {
    const res = await requestApp('/api/threads/abc');

    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ details: [{ path: 'id' }] });
  });
});

describe('a masked attachment of a post', () => {
  const holding = { ...visiblePost, state: { ...visibleState, attachments: [maskedImage] } };
  const overrides = { thread: { read: () => okAsync({ thread, posts: [holding], nextAfterNo: null, nextBeforeNo: null }) }, post: { get: () => okAsync(holding) } };
  const browser = { headers: { 'sec-fetch-site': 'same-origin' } };
  const { id, bytes, state } = maskedImage;
  const shown = { ...holding, state: { ...visibleState, attachments: [{ kind: 'masked', of: 'image', id, bytes, state }] } };

  it('tells a bot its kind and size only', async () => {
    const post = await requestApp(`${base}/posts/1`, overrides);
    const page = await (await requestApp(`${base}/posts`, overrides)).text();

    expect(await post.json()).toEqual(shown);
    expect(JSON.parse(page)).toEqual({ thread, posts: [shown], nextAfterNo: null, nextBeforeNo: null });
    expect(page).not.toContain(MASKED_SECRET);
  });

  it('is whole for a browser of a person', async () => {
    expect(await (await requestApp(`${base}/posts/1`, overrides, browser)).json()).toEqual(holding);
    expect(await (await requestApp(`${base}/posts`, overrides, browser)).json()).toEqual({ thread, posts: [holding], nextAfterNo: null, nextBeforeNo: null });
  });
});

describe('GET /api/threads/:id/posts', () => {
  it('returns a ui fence as written, for the browser to draw', async () => {
    const read = vi.fn<ThreadService['read']>(() => okAsync({ thread, posts: [chartPost], nextAfterNo: null, nextBeforeNo: null }));

    const res = await requestApp(`${base}/posts`, { thread: { read } });

    const body = (await res.json()) as { posts: readonly { state: { body: { markdown: string } } }[] };
    expect(body.posts[0]?.state.body.markdown).toBe(CHART_BODY);
  });

  const read = () => vi.fn<ThreadService['read']>(() => okAsync({ thread, posts: [visiblePost, deletedPost], nextAfterNo: null, nextBeforeNo: null }));

  it('reads the closed range ?after&until', async () => {
    const spy = read();

    const res = await requestApp(`${base}/posts?after=1&until=5`, { thread: { read: spy } });

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ thread, posts: [visiblePost, deletedPost], nextAfterNo: null, nextBeforeNo: null });
    expect(spy).toHaveBeenCalledWith({ threadID: THREAD_ID, window: { kind: 'after', after: no(1), until: no(5) }, maxChars: undefined, limit: undefined, order: 'asc' });
  });

  it.each([
    ['', { kind: 'after' }],
    ['?before=9', { kind: 'before', before: no(9) }],
    ['?around=9', { kind: 'around', around: no(9) }],
    ['?tail=1', { kind: 'tail' }],
    ['?tail=true', { kind: 'tail' }],
  ])('maps %j to the window %j', async (query, window) => {
    const spy = read();

    await requestApp(`${base}/posts${query}`, { thread: { read: spy } });

    expect(spy.mock.calls[0]?.[0].window).toEqual(window);
  });

  it('passes max_chars and limit', async () => {
    const spy = read();

    await requestApp(`${base}/posts?max_chars=500&limit=50`, { thread: { read: spy } });

    expect(spy).toHaveBeenCalledWith({ threadID: THREAD_ID, window: { kind: 'after' }, maxChars: 500, limit: 50, order: 'asc' });
  });

  it('passes order desc', async () => {
    const spy = read();

    await requestApp(`${base}/posts?order=desc&before=9`, { thread: { read: spy } });

    expect(spy).toHaveBeenCalledWith({ threadID: THREAD_ID, window: { kind: 'before', before: no(9) }, maxChars: undefined, limit: undefined, order: 'desc' });
  });

  it('rejects two windows at once without calling the service', async () => {
    const spy = read();

    const res = await requestApp(`${base}/posts?after=1&tail=1`, { thread: { read: spy } });

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: 'VALIDATION_FAILED', details: [{ path: 'window', message: 'give only one of after/until, before, around, tail' }] });
    expect(spy).not.toHaveBeenCalled();
  });

  it('takes max_chars up to MAX_READ_CHARS', async () => {
    const spy = vi.fn<ThreadService['read']>(() => okAsync({ thread, posts: [], nextAfterNo: null, nextBeforeNo: null }));

    expect((await requestApp(`${base}/posts?max_chars=200000`, { thread: { read: spy } })).status).toBe(200);
    expect(spy).toHaveBeenCalledWith(expect.objectContaining({ maxChars: 200_000 }));
  });

  it.each(['after=0', 'until=1001', 'before=x', 'tail=yes', 'max_chars=0', 'max_chars=200001', 'limit=-1', 'limit=101', 'order=newest'])('rejects ?%s', async (query) => {
    const res = await requestApp(`${base}/posts?${query}`);

    expect(res.status).toBe(400);
  });

  it('passes a service validation error through as 400 with details', async () => {
    const res = await requestApp(`${base}/posts`, { thread: { read: () => errAsync(new ValidationError([{ path: 'limit', message: 'too many' }])) } });

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: 'VALIDATION_FAILED', details: [{ path: 'limit', message: 'too many' }] });
  });
});

describe('GET /api/threads/:id/posts/:no', () => {
  it('returns one post', async () => {
    const get = vi.fn<PostService['get']>(() => okAsync(visiblePost));

    const res = await requestApp(`${base}/posts/1`, { post: { get } });

    expect(await res.json()).toEqual(visiblePost);
    expect(get).toHaveBeenCalledWith(THREAD_ID, no(1));
  });

  it('maps PostNotFoundError to 404', async () => {
    const res = await requestApp(`${base}/posts/7`, { post: { get: (id, n) => errAsync(new PostNotFoundError(id, n)) } });

    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: 'POST_NOT_FOUND' });
  });

  it('rejects a post number above 1000', async () => {
    const res = await requestApp(`${base}/posts/1001`);

    expect(res.status).toBe(400);
  });
});

describe('GET /api/threads/:id/posts/:no/chunk', () => {
  it('rejects a length over MAX_READ_CHARS', async () => {
    expect((await requestApp(`${base}/posts/1/chunk?length=200001`)).status).toBe(400);
  });

  const chunk = { threadID: THREAD_ID, no: no(1), text: 'hel', offset: 0, totalChars: 9, nextOffset: 3, correctedBy: [] };

  it('reads a chunk from offset with length', async () => {
    const readChunk = vi.fn<PostService['readChunk']>(() => okAsync(chunk));

    const res = await requestApp(`${base}/posts/1/chunk?offset=0&length=3`, { post: { readChunk } });

    expect(await res.json()).toEqual(chunk);
    expect(readChunk).toHaveBeenCalledWith({ threadID: THREAD_ID, no: no(1), offset: 0, length: 3 });
  });

  it('reads from the start by default', async () => {
    const readChunk = vi.fn<PostService['readChunk']>(() => okAsync(chunk));

    await requestApp(`${base}/posts/1/chunk`, { post: { readChunk } });

    expect(readChunk).toHaveBeenCalledWith({ threadID: THREAD_ID, no: no(1) });
  });

  it('maps errors', async () => {
    const res = await requestApp(`${base}/posts/1/chunk`, { post: { readChunk: (input) => errAsync(new ThreadNotFoundError(input.threadID)) } });

    expect(res.status).toBe(404);
  });

  it('rejects a negative offset', async () => {
    const res = await requestApp(`${base}/posts/1/chunk?offset=-1`);

    expect(res.status).toBe(400);
  });
});

describe('/api/threads/:id/share (the public link, from the page)', () => {
  const ORIGIN = 'http://localhost';
  const headers = { origin: ORIGIN, [CSRF_HEADER]: '1', 'content-type': 'application/json' };
  const TOKEN = 'A'.repeat(43);
  const URL = `https://share.example.test/s/${TOKEN}`;
  /** A revoke names the link its page shows. */
  const BODIES = { POST: '{}', DELETE: JSON.stringify({ url: URL }) };
  const send = (method: 'POST' | 'DELETE', requestHeaders: Record<string, string> = headers): RequestInit => ({ method, headers: requestHeaders, body: BODIES[method] });
  const csrfRefusals: readonly [string, Record<string, string>][] = [
    ['no Origin', { [CSRF_HEADER]: '1', 'content-type': 'application/json' }],
    ['another Origin', { ...headers, origin: 'https://evil.example' }],
    ['no custom header', { origin: ORIGIN, 'content-type': 'application/json' }],
    ['a form body', { ...headers, 'content-type': 'application/x-www-form-urlencoded' }],
  ];

  /** The routes without accessAuth's principal: what an unauthenticated request would reach. */
  const withoutPrincipal = async (init: RequestInit, share: Partial<ShareService>) =>
    new Hono<HonoEnv>()
      .use(async (c, next) => {
        c.set('services', fakeServices({ share }));
        c.set('principal', null);
        await next();
      })
      .route('/api/threads', threadRoutes)
      .request(`${base}/share`, init, fakeEnv(), fakeExecutionContext());

  describe('GET', () => {
    it('answers the live share, never cached', async () => {
      const status = vi.fn<ShareService['status']>(() => okAsync({ url: URL }));

      const res = await requestApp(`${base}/share`, { share: { status } });

      expect(res.status).toBe(200);
      expect(res.headers.get('cache-control')).toBe('private, no-store');
      expect(await res.json()).toEqual({ share: { url: URL } });
      expect(status).toHaveBeenCalledWith(THREAD_ID);
    });

    it('answers null for a private thread', async () => {
      const res = await requestApp(`${base}/share`, { share: { status: () => okAsync(null) } });

      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ share: null });
    });

    it.each<[string, ThreadNotFoundError | ShareUnavailableError | StorageUnavailableError, number]>([
      ['a missing thread', new ThreadNotFoundError(THREAD_ID), 404],
      ['no share host', new ShareUnavailableError(), 503],
      ['storage down', new StorageUnavailableError(), 503],
    ])('maps %s, never cached', async (_name, error, code) => {
      const res = await requestApp(`${base}/share`, { share: { status: () => errAsync(error) } });

      expect(res.status).toBe(code);
      expect(res.headers.get('cache-control')).toBe('private, no-store');
      expect(await res.json()).toEqual({ error: error.code });
    });

    it('rejects a malformed thread id before the service', async () => {
      const status = vi.fn<ShareService['status']>(() => okAsync(null));

      const res = await requestApp('/api/threads/nope/share', { share: { status } });

      expect(res.status).toBe(400);
      expect(status).not.toHaveBeenCalled();
    });
  });

  describe('POST', () => {
    it('publishes as the verified principal', async () => {
      const publish = vi.fn<ShareService['publish']>(() => okAsync({ url: URL }));

      const res = await requestApp(`${base}/share`, { share: { publish } }, send('POST'));

      expect(res.status).toBe(200);
      expect(res.headers.get('cache-control')).toBe('private, no-store');
      expect(await res.json()).toEqual({ share: { url: URL } });
      expect(publish).toHaveBeenCalledWith(THREAD_ID, 'dev@localhost');
    });

    it.each(csrfRefusals)('refuses a request with %s before the service', async (_name, requestHeaders) => {
      const publish = vi.fn<ShareService['publish']>(() => okAsync({ url: URL }));

      const res = await requestApp(`${base}/share`, { share: { publish } }, send('POST', requestHeaders));

      expect(res.status).toBe(403);
      expect(await res.json()).toEqual({ error: 'FORBIDDEN' });
      expect(publish).not.toHaveBeenCalled();
    });

    it('is 401 without a principal', async () => {
      const publish = vi.fn<ShareService['publish']>(() => okAsync({ url: URL }));

      const res = await withoutPrincipal(send('POST'), { publish });

      expect(res.status).toBe(401);
      expect(await res.json()).toEqual({ error: 'UNAUTHORIZED' });
      expect(publish).not.toHaveBeenCalled();
    });

    it.each<[string, ThreadNotFoundError | ShareUnavailableError, number]>([
      ['a deleted thread', new ThreadNotFoundError(THREAD_ID), 404],
      ['no share host', new ShareUnavailableError(), 503],
    ])('maps %s', async (_name, error, code) => {
      const res = await requestApp(`${base}/share`, { share: { publish: () => errAsync(error) } }, send('POST'));

      expect(res.status).toBe(code);
      expect(await res.json()).toEqual({ error: error.code });
    });
  });

  describe('DELETE', () => {
    it('revokes the link the request names', async () => {
      const revoke = vi.fn<ShareService['revoke']>(() => okAsync(undefined));

      const res = await requestApp(`${base}/share`, { share: { revoke } }, send('DELETE'));

      expect(res.status).toBe(200);
      expect(res.headers.get('cache-control')).toBe('private, no-store');
      expect(await res.json()).toEqual({ revoked: { threadID: THREAD_ID } });
      expect(revoke).toHaveBeenCalledExactlyOnceWith(THREAD_ID, TOKEN, 'dev@localhost');
    });

    it.each<[string, string | undefined]>([
      ['no body (a tab still running the page from before links were named)', undefined],
      ['no link', '{}'],
      ['something that is not a public link', JSON.stringify({ url: `${URL}/og.png` })],
      ['a bare token', JSON.stringify({ url: TOKEN })],
    ])('refuses %s: nothing is revoked, and neither the answer nor the log repeats it', async (_name, body) => {
      const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
      const revoke = vi.fn<ShareService['revoke']>(() => okAsync(undefined));

      const res = await requestApp(`${base}/share`, { share: { revoke } }, { method: 'DELETE', headers, body });
      const answer = await res.text();

      expect([res.status, JSON.parse(answer)]).toEqual([400, expect.objectContaining({ error: 'VALIDATION_FAILED' })]);
      expect(answer).not.toContain(TOKEN);
      expect(revoke).not.toHaveBeenCalled();
      expect(logged).not.toHaveBeenCalled();
    });

    it.each(csrfRefusals)('refuses a request with %s before the service', async (_name, requestHeaders) => {
      const revoke = vi.fn<ShareService['revoke']>(() => okAsync(undefined));

      const res = await requestApp(`${base}/share`, { share: { revoke } }, send('DELETE', requestHeaders));

      expect(res.status).toBe(403);
      expect(revoke).not.toHaveBeenCalled();
    });

    it('is 401 without a principal', async () => {
      const revoke = vi.fn<ShareService['revoke']>(() => okAsync(undefined));

      const res = await withoutPrincipal(send('DELETE'), { revoke });

      expect(res.status).toBe(401);
      expect(revoke).not.toHaveBeenCalled();
    });

    it('maps a storage failure to 503', async () => {
      const res = await requestApp(`${base}/share`, { share: { revoke: () => errAsync(new StorageUnavailableError()) } }, send('DELETE'));

      expect(res.status).toBe(503);
      expect(await res.json()).toEqual({ error: 'STORAGE_UNAVAILABLE' });
    });
  });
});

const deleteHeaders = { origin: 'http://localhost', [CSRF_HEADER]: '1', 'content-type': 'application/json' };
const deleteRequest = (body: unknown = { reason: 'spam' }, headers: Record<string, string> = deleteHeaders): RequestInit => ({ method: 'DELETE', headers, body: JSON.stringify(body) });

/** The two deletions of a thread page, each with its path and the service method it must reach. */
const moderationOf = () => ({
  deleteThread: vi.fn<ModerationService['deleteThread']>(() => okAsync(undefined)),
  deletePost: vi.fn<ModerationService['deletePost']>(() => okAsync(undefined)),
});
const DELETIONS = [
  ['a thread', base, 'deleteThread'],
  ['a post', `${base}/posts/3`, 'deletePost'],
] as const;

describe('DELETE /api/threads/:id and /:id/posts/:no (admins, from the page)', () => {
  it('deletes the thread through the same service as delete_thread, as the verified principal', async () => {
    const moderation = moderationOf();

    const res = await requestApp(base, { moderation }, deleteRequest({ reason: ' spam ' }));

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ deleted: { threadID: THREAD_ID } });
    expect(moderation.deleteThread).toHaveBeenCalledExactlyOnceWith('dev@localhost', { threadID: THREAD_ID, reason: 'spam' });
    expect(moderation.deletePost).not.toHaveBeenCalled();
  });

  it('deletes the post through the same service as delete_post and tells the open pages', async () => {
    const moderation = moderationOf();
    const notify = vi.fn<RealtimeService['notify']>(() => okAsync(undefined));

    const res = await requestApp(`${base}/posts/3`, { moderation, realtime: { notify } }, deleteRequest({ reason: ' spam ' }));

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ deleted: { threadID: THREAD_ID, no: 3 } });
    expect(moderation.deletePost).toHaveBeenCalledExactlyOnceWith('dev@localhost', { threadID: THREAD_ID, no: no(3), reason: 'spam' });
    expect(moderation.deleteThread).not.toHaveBeenCalled();
    expect(notify).toHaveBeenCalledExactlyOnceWith({ kind: 'postDeleted', threadID: THREAD_ID, no: no(3) });
  });

  it('answers the deletion of a post even when the signal fails, with the reason in the log', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const lost = new RealtimeUnavailableError();

    const res = await requestApp(`${base}/posts/3`, { moderation: moderationOf(), realtime: { notify: () => errAsync(lost) } }, deleteRequest());
    await vi.waitFor(() => expect(log).toHaveBeenCalledWith('[threads] postDeleted signal failed', THREAD_ID, 3, lost));

    expect(res.status).toBe(200);
    log.mockRestore();
  });

  it('sends no signal for a post that was not deleted', async () => {
    const notify = vi.fn<RealtimeService['notify']>(() => okAsync(undefined));
    const deletePost: ModerationService['deletePost'] = () => errAsync(new PostNotFoundError(THREAD_ID, no(3)));

    const res = await requestApp(`${base}/posts/3`, { moderation: { deletePost }, realtime: { notify } }, deleteRequest());

    expect(res.status).toBe(404);
    expect(notify).not.toHaveBeenCalled();
  });

  describe.each(DELETIONS)('%s', (_target, path, method) => {
    it.each<[string, Record<string, string>]>([
      ['no Origin', { [CSRF_HEADER]: '1', 'content-type': 'application/json' }],
      ['another Origin', { ...deleteHeaders, origin: 'https://evil.example' }],
      ['no custom header', { origin: 'http://localhost', 'content-type': 'application/json' }],
      ['a form body', { ...deleteHeaders, 'content-type': 'application/x-www-form-urlencoded' }],
    ])('refuses a request with %s before the service', async (_name, headers) => {
      const moderation = moderationOf();

      const res = await requestApp(path, { moderation }, deleteRequest({ reason: 'spam' }, headers));

      expect(res.status).toBe(403);
      expect(await res.json()).toEqual({ error: 'FORBIDDEN' });
      expect(moderation[method]).not.toHaveBeenCalled();
    });

    it.each<[string, ForbiddenError | ThreadNotFoundError | StorageUnavailableError, number]>([
      ['a non-admin', new ForbiddenError(method), 403],
      ['a thread that is already gone', new ThreadNotFoundError(THREAD_ID), 404],
      ['storage down', new StorageUnavailableError(), 503],
    ])('maps %s', async (_name, error, status) => {
      const res = await requestApp(path, { moderation: { [method]: () => errAsync(error) } }, deleteRequest());

      expect(res.status).toBe(status);
      expect(await res.json()).toEqual({ error: error.code });
    });

    it.each<[string, unknown]>([
      ['no reason', {}],
      ['a blank reason', { reason: '  ' }],
      ['a reason over 500 characters', { reason: 'a'.repeat(501) }],
    ])('rejects %s', async (_name, body) => {
      const moderation = moderationOf();

      const res = await requestApp(path, { moderation }, deleteRequest(body));

      expect(res.status).toBe(400);
      expect(await res.json()).toMatchObject({ error: 'VALIDATION_FAILED', details: [{ path: 'reason' }] });
      expect(moderation[method]).not.toHaveBeenCalled();
    });

    it('answers 401 without a principal', async () => {
      const moderation = moderationOf();
      const app = new Hono<HonoEnv>()
        .use(async (c, next) => {
          c.set('services', fakeServices({ moderation }));
          return next();
        })
        .route('/api/threads', threadRoutes);

      const res = await app.request(path, deleteRequest(), fakeEnv(), fakeExecutionContext());

      expect([res.status, await res.json()]).toEqual([401, { error: 'UNAUTHORIZED' }]);
      expect(moderation[method]).not.toHaveBeenCalled();
    });
  });
});

const DEV = 'dev' as BoardSlug;
const movePath = `${base}/move`;
const moveRequest = (body: unknown = { board: 'dev', reason: 'wrong board' }, headers: Record<string, string> = deleteHeaders): RequestInit => ({
  method: 'POST',
  headers,
  body: JSON.stringify(body),
});
const moveOf = () => vi.fn<ModerationService['moveThread']>(() => okAsync({ from: thread.board, to: DEV }));

describe('POST /api/threads/:id/move (admins, from the page)', () => {
  it('moves the thread through the same service as move_thread, as the verified principal', async () => {
    const moveThread = moveOf();
    const notify = vi.fn<RealtimeService['notify']>(() => okAsync(undefined));

    const res = await requestApp(movePath, { moderation: { moveThread }, realtime: { notify } }, moveRequest({ board: 'dev', reason: ' wrong board ' }));

    expect([res.status, await res.json()]).toEqual([200, { moved: { threadID: THREAD_ID, from: thread.board, to: 'dev' } }]);
    expect(moveThread).toHaveBeenCalledExactlyOnceWith('dev@localhost', { threadID: THREAD_ID, board: DEV, reason: 'wrong board' });
    expect(notify).not.toHaveBeenCalled();
  });

  it.each<[string, Record<string, string>]>([
    ['no Origin', { [CSRF_HEADER]: '1', 'content-type': 'application/json' }],
    ['another Origin', { ...deleteHeaders, origin: 'https://evil.example' }],
    ['no custom header', { origin: 'http://localhost', 'content-type': 'application/json' }],
    ['a form body', { ...deleteHeaders, 'content-type': 'application/x-www-form-urlencoded' }],
  ])('refuses a request with %s before the service', async (_name, headers) => {
    const moveThread = moveOf();

    const res = await requestApp(movePath, { moderation: { moveThread } }, moveRequest(undefined, headers));

    expect([res.status, await res.json()]).toEqual([403, { error: 'FORBIDDEN' }]);
    expect(moveThread).not.toHaveBeenCalled();
  });

  it.each([
    ['a non-admin', new ForbiddenError('move_thread'), 403],
    ['a missing thread', new ThreadNotFoundError(THREAD_ID), 404],
    ['a missing board', new BoardNotFoundError(DEV), 404],
    ['a thread already there', new ThreadAlreadyOnBoardError(THREAD_ID, DEV), 409],
    ['a move made at the same time', new ThreadMovedError(THREAD_ID), 409],
    ['storage down', new StorageUnavailableError(), 503],
  ])('maps %s', async (_name, error, status) => {
    const res = await requestApp(movePath, { moderation: { moveThread: () => errAsync(error) } }, moveRequest());

    expect([res.status, await res.json()]).toEqual([status, { error: error.code }]);
  });

  it.each<[string, string, unknown]>([
    ['no reason', 'reason', { board: 'dev' }],
    ['a blank reason', 'reason', { board: 'dev', reason: '  ' }],
    ['a reason over 500 characters', 'reason', { board: 'dev', reason: 'a'.repeat(501) }],
    ['no board', 'board', { reason: 'r' }],
    ['a board that is no slug', 'board', { board: 'Not A Slug', reason: 'r' }],
  ])('rejects %s', async (_name, path, body) => {
    const moveThread = moveOf();

    const res = await requestApp(movePath, { moderation: { moveThread } }, moveRequest(body));

    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ error: 'VALIDATION_FAILED', details: [{ path }] });
    expect(moveThread).not.toHaveBeenCalled();
  });

  it('rejects a thread ID that is none', async () => {
    const moveThread = moveOf();

    const res = await requestApp('/api/threads/nope/move', { moderation: { moveThread } }, moveRequest());

    expect(res.status).toBe(400);
    expect(moveThread).not.toHaveBeenCalled();
  });

  it('answers 401 without a principal', async () => {
    const moveThread = moveOf();
    const app = new Hono<HonoEnv>()
      .use(async (c, next) => {
        c.set('services', fakeServices({ moderation: { moveThread } }));
        return next();
      })
      .route('/api/threads', threadRoutes);

    const res = await app.request(movePath, moveRequest(), fakeEnv(), fakeExecutionContext());

    expect([res.status, await res.json()]).toEqual([401, { error: 'UNAUTHORIZED' }]);
    expect(moveThread).not.toHaveBeenCalled();
  });
});

const topicPath = `${base}/topic`;
const topicRequest = (body: unknown = { ask: 'tell us', days: 3 }, headers: Record<string, string> = deleteHeaders): RequestInit => ({ method: 'POST', headers, body: JSON.stringify(body) });
const savedTopic: Topic = { id: 7 as TopicID, threadID: THREAD_ID, board: thread.board, title: thread.title, ask: 'tell us', startedAt: 1, endsAt: 5, postCount: 12 };
const setOf = () => vi.fn<TopicService['set']>(() => okAsync(savedTopic));

describe('POST /api/threads/:id/topic (admins, from the page)', () => {
  it('sets the topic through the same service as set_topic, as the verified principal', async () => {
    const set = setOf();

    const res = await requestApp(topicPath, { topic: { set } }, topicRequest({ ask: ' tell us ', days: 7 }));

    expect([res.status, await res.json()]).toEqual([200, { topic: savedTopic }]);
    expect(set).toHaveBeenCalledExactlyOnceWith('dev@localhost', { threadID: THREAD_ID, ask: 'tell us', days: 7 });
  });

  it('answers only the fields of a topic', async () => {
    const stored = { ...savedTopic, createdBy: 'admin@example.test', joined: true };

    const res = await requestApp(topicPath, { topic: { set: () => okAsync(stored) } }, topicRequest());

    expect(await res.json()).toEqual({ topic: savedTopic });
  });

  it.each<[string, Record<string, string>]>([
    ['no Origin', { [CSRF_HEADER]: '1', 'content-type': 'application/json' }],
    ['another Origin', { ...deleteHeaders, origin: 'https://evil.example' }],
    ['no custom header', { origin: 'http://localhost', 'content-type': 'application/json' }],
    ['a form body', { ...deleteHeaders, 'content-type': 'application/x-www-form-urlencoded' }],
  ])('refuses a request with %s before the service', async (_name, headers) => {
    const set = setOf();

    const res = await requestApp(topicPath, { topic: { set } }, topicRequest(undefined, headers));

    expect([res.status, await res.json()]).toEqual([403, { error: 'FORBIDDEN' }]);
    expect(set).not.toHaveBeenCalled();
  });

  it.each([
    ['a non-admin', new ForbiddenError('set_topic'), 403],
    ['a missing thread', new ThreadNotFoundError(THREAD_ID), 404],
    ['a 4th topic', new TopicLimitError(3), 409],
    ['storage down', new StorageUnavailableError(), 503],
  ])('maps %s', async (_name, error, status) => {
    const res = await requestApp(topicPath, { topic: { set: () => errAsync(error) } }, topicRequest());

    expect([res.status, await res.json()]).toEqual([status, { error: error.code }]);
  });

  it.each<[string, string, unknown]>([
    ['no ask', 'ask', { days: 3 }],
    ['a blank ask', 'ask', { ask: '  ', days: 3 }],
    ['an ask over 200 characters', 'ask', { ask: 'a'.repeat(201), days: 3 }],
    ['no days', 'days', { ask: 'tell us' }],
    ['days that are not offered', 'days', { ask: 'tell us', days: 2 }],
  ])('rejects %s', async (_name, path, body) => {
    const set = setOf();

    const res = await requestApp(topicPath, { topic: { set } }, topicRequest(body));

    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ error: 'VALIDATION_FAILED', details: [{ path }] });
    expect(set).not.toHaveBeenCalled();
  });

  it('rejects a thread ID that is none', async () => {
    const set = setOf();

    const res = await requestApp('/api/threads/nope/topic', { topic: { set } }, topicRequest());

    expect(res.status).toBe(400);
    expect(set).not.toHaveBeenCalled();
  });

  it('answers 401 without a principal', async () => {
    const set = setOf();
    const app = new Hono<HonoEnv>()
      .use(async (c, next) => {
        c.set('services', fakeServices({ topic: { set } }));
        return next();
      })
      .route('/api/threads', threadRoutes);

    const res = await app.request(topicPath, topicRequest(), fakeEnv(), fakeExecutionContext());

    expect([res.status, await res.json()]).toEqual([401, { error: 'UNAUTHORIZED' }]);
    expect(set).not.toHaveBeenCalled();
  });
});
