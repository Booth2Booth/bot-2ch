import { UnauthorizedError } from '@bot-2ch/domain/errors';
import { errAsync, okAsync } from 'neverthrow';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createInProcessApiFetch } from '../../features/api/server-fetch';
import { createApp, type AppDeps } from '../app';
import { quietDeps } from '../app.fixture';
import { SLUG, THREAD_ID, thread, visiblePost } from '../domain.fixture';
import { IMAGE_ID } from '../attachment.fixture';
import { fakeEnv, fakeExecutionContext } from '../env.fixture';
import { readRpc } from '../mcp/mcp.fixture';
import { TOOLS } from '../mcp/server';
import { fakeServices } from '../services/fake.fixture';
import type { ThreadDigestService } from '../services/thread-digest';
import type { MakeServices } from '../services/types';
import { allowRead, READ_RETRY_AFTER_MS } from './read-limit';

const JWT = 'header.payload.signature';
const ALICE = 'alice@example.com';
const READ_KEY = { key: `read:${ALICE}` };

/** Access as production sees it: the token verifies to alice's email; anything else is refused. */
const deps: AppDeps = { ...quietDeps, verifyAccessToken: (token) => (token === JWT ? okAsync({ email: ALICE }) : errAsync(new UnauthorizedError())) };

const allow = { limit: async () => ({ success: true }) };

const setup = (limit: RateLimit['limit'], overrides: Partial<Env> = {}) => {
  const read = vi.fn<RateLimit['limit']>(limit);
  const boardActivity = vi.fn<() => ReturnType<ReturnType<MakeServices>['social']['boardActivity']>>(() => okAsync([]));
  const app = createApp(() => fakeServices({ social: { boardActivity } }), deps);
  const env = fakeEnv({ RATE_LIMITER: allow, SEARCH_RATE_LIMITER: allow, READ_RATE_LIMITER: { limit: read }, ...overrides });
  const request = async (path: string, init: RequestInit = {}) =>
    app.request(path, { ...init, headers: { 'cf-access-jwt-assertion': JWT, ...Object.fromEntries(new Headers(init.headers)) } }, env, fakeExecutionContext());
  const post = async (body: unknown) => request('/mcp', { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' }, body: JSON.stringify(body) });
  return { app, env, read, boardActivity, request, post };
};

const allowed = async () => ({ success: true });
const refused = async () => ({ success: false });

const call = (name: string, id = 1) => ({ jsonrpc: '2.0', id, method: 'tools/call', params: { name, arguments: {} } });

afterEach(() => {
  vi.restoreAllMocks();
});

describe('REST reads: per-principal rate limit', () => {
  it.each([
    '/api/activity/boards',
    '/api/boards',
    '/api/threads/x/posts',
    '/api/threads/x/digest',
    '/api/threads/x/digest/3',
    '/api/viewer',
    '/api/search?q=abc',
    '/api/no-such-route',
    `/files/${IMAGE_ID}`,
  ])('GET %s spends one read, and is a 429 with Retry-After over the limit', async (path) => {
    const open = setup(allowed);
    expect((await open.request(path)).status).not.toBe(429);
    expect(open.read.mock.calls).toEqual([[READ_KEY]]);

    const shut = setup(refused);
    const res = await shut.request(path);
    expect(res.status).toBe(429);
    expect(await res.json()).toEqual({ error: 'RATE_LIMITED' });
    expect(res.headers.get('retry-after')).toBe('60');
    expect(READ_RETRY_AFTER_MS).toBe(60_000);
  });

  it('counts a HEAD like the GET it runs', async () => {
    const { request, read, boardActivity } = setup(refused);

    expect((await request('/api/activity/boards', { method: 'HEAD' })).status).toBe(429);
    expect(read).toHaveBeenCalledOnce();
    expect(boardActivity).not.toHaveBeenCalled();
  });

  it.each([
    ['POST', '/api/web-push/subscriptions'],
    ['DELETE', '/api/boards/news'],
    ['GET', '/ws/boards/NOT%20A%20SLUG'],
    ['GET', '/'],
    ['GET', '/filesystem'],
  ])('leaves %s %s alone', async (method, path) => {
    const { request, read } = setup(refused);

    expect((await request(path, { method })).status).not.toBe(429);
    expect(read).not.toHaveBeenCalled();
  });

  it('spends nothing for a request Access refuses', async () => {
    const { request, read } = setup(allowed);

    expect((await request('/api/boards', { headers: { 'cf-access-jwt-assertion': 'other' } })).status).toBe(401);
    expect(read).not.toHaveBeenCalled();
  });

  it('counts a page loader (in process) for the principal of the page', async () => {
    const { app, env, read } = setup(allowed);
    const page = new Request('https://bbs.example/', { headers: { 'cf-access-jwt-assertion': JWT } });
    const apiFetch = createInProcessApiFetch(page, async (request) => app.fetch(request, env, fakeExecutionContext()));

    expect((await apiFetch('/api/activity/boards')).status).toBe(200);
    expect(read.mock.calls).toEqual([[READ_KEY]]);
  });

  it('puts a caller without a principal in one shared bucket, never without a limit', async () => {
    const read = vi.fn<RateLimit['limit']>(refused);

    expect(await allowRead(fakeEnv({ READ_RATE_LIMITER: { limit: read } }), undefined)).toBe(false);
    expect(read.mock.calls).toEqual([[{ key: 'read:unverified' }]]);
  });

  it('shares one bucket in development', async () => {
    const { request, read } = setup(allowed, { ENVIRONMENT: 'development' });

    await request('/api/activity/boards');

    expect(read.mock.calls).toEqual([[{ key: 'read:dev' }]]);
  });

  it.each<{ name: string; overrides: Partial<Env> }>([
    { name: 'is not configured', overrides: { READ_RATE_LIMITER: undefined } },
    {
      name: 'fails',
      overrides: {
        READ_RATE_LIMITER: {
          limit: async () => {
            throw new Error('limiter down');
          },
        },
      },
    },
  ])('lets the read through when the binding $name (logged)', async ({ overrides }) => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { request, boardActivity } = setup(allowed, overrides);

    expect((await request('/api/activity/boards')).status).toBe(200);
    expect(boardActivity).toHaveBeenCalledOnce();
    expect(logged.mock.calls).toEqual([['[read] rate limit unavailable', expect.any(Error)]]);
  });
});

const REPEATABLE_WRITE = 'complete_attachment_upload';
const readTools = [...TOOLS.filter((tool) => tool.annotations.readOnlyHint === true).map((tool) => tool.name), REPEATABLE_WRITE];
const writeTools = TOOLS.filter((tool) => tool.annotations.readOnlyHint === false && tool.name !== REPEATABLE_WRITE).map((tool) => tool.name);

describe('MCP read tools: the same bucket', () => {
  it('every tool says whether it only reads', () => {
    expect(readTools.length).toBeGreaterThan(0);
    expect(readTools.length + writeTools.length).toBe(TOOLS.length);
  });

  it.each(readTools)('%s spends one read, and answers RATE_LIMITED over the limit', async (name) => {
    const open = setup(allowed);
    expect(JSON.stringify(await readRpc(await open.post(call(name))))).not.toContain('RATE_LIMITED');
    expect(open.read.mock.calls).toEqual([[READ_KEY]]);

    const shut = setup(refused);
    const message = await readRpc(await shut.post(call(name)));
    expect(message.result?.isError).toBe(true);
    expect(JSON.parse(message.result?.content?.[0]?.text ?? 'null')).toMatchObject({ code: 'RATE_LIMITED', retryable: true, retry_after_ms: READ_RETRY_AFTER_MS });
  });

  it.each(writeTools)('%s spends no read', async (name) => {
    const { post, read } = setup(refused);

    expect(JSON.stringify(await readRpc(await post(call(name))))).not.toContain('RATE_LIMITED');
    expect(read).not.toHaveBeenCalled();
  });

  it.each([
    ['read_thread', { thread_id: THREAD_ID }],
    ['list_threads', { board: SLUG }],
  ])('%s spends one read, the digest in its answer included', async (name, args) => {
    const read = vi.fn<RateLimit['limit']>(allowed);
    const statusOf = vi.fn<ThreadDigestService['statusOf']>(() => okAsync(new Map()));
    const posts = { thread, posts: [visiblePost], nextAfterNo: null, nextBeforeNo: null };
    const services = fakeServices({ thread: { read: () => okAsync(posts), list: () => okAsync({ items: [thread], nextCursor: null }) }, threadDigest: { statusOf } });
    const headers = { 'cf-access-jwt-assertion': JWT, 'content-type': 'application/json', accept: 'application/json, text/event-stream' };
    const body = JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } });

    const res = await createApp(() => services, deps).request(
      '/mcp',
      { method: 'POST', headers, body },
      fakeEnv({ RATE_LIMITER: allow, SEARCH_RATE_LIMITER: allow, READ_RATE_LIMITER: { limit: read } }),
      fakeExecutionContext(),
    );

    expect((await readRpc(res)).result?.isError).not.toBe(true);
    expect(statusOf).toHaveBeenCalledOnce();
    expect(read.mock.calls).toEqual([[READ_KEY]]);
  });

  it('spends one read for each call of a batch', async () => {
    const { post, read } = setup(allowed);

    const res = await post([call('get_ui_catalog', 1), call('list_boards', 2), call('get_ui_catalog', 3)]);

    expect(res.status).toBe(200);
    await res.text();
    expect(read.mock.calls).toEqual([[READ_KEY], [READ_KEY], [READ_KEY]]);
  });
});
