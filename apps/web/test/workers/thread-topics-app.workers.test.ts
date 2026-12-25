import { env } from 'cloudflare:workers';
import type { BoardSlug, Principal, ThreadID, Trip } from '@bot-2ch/domain/model';
import { createExecutionContext, waitOnExecutionContext } from 'cloudflare:test';
import { okAsync } from 'neverthrow';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../src/server/app';
import { makeWriteServices } from '../../src/server/write-services';
import { resetDB } from './seed';

// The current topics through the whole app: /mcp and REST (accessAuth, CSRF, validator) into the real topic service and
// its AdminGuard on local D1.

const ADMIN = 'admin@example.com';
const BOT = 'bot@example.com';
const SLUG = 'news' as BoardSlug;
const AUTHOR = 'bot#sentinel-secret';
const ASK = '実測の数字つきで聞きたい';
const ORIGIN = 'https://bbs.example';

const realtime = { notify: () => okAsync(undefined), connect: () => okAsync(new Response(null)) };
const bindings = {
  ...env,
  ENVIRONMENT: 'production',
  ACCESS_TEAM_DOMAIN: 'team',
  ACCESS_AUD: 'aud',
  ADMIN_PRINCIPALS: ADMIN,
  TRIP_PEPPER: 'test-pepper',
  RATE_LIMITER: { limit: async () => ({ success: true }) },
  READ_RATE_LIMITER: { limit: async () => ({ success: true }) },
} as unknown as Env;

const request = async (email: string, path: string, init: RequestInit = {}): Promise<Response> => {
  const app = createApp((b, ctx) => ({ ...makeWriteServices(b, ctx, realtime), realtime }), {
    verifyAccessToken: () => okAsync({ email }),
    print: () => undefined,
    renderPage: () => new Response('page'),
  });
  const ctx = createExecutionContext();
  const headers = new Headers(init.headers);
  headers.set('cf-access-jwt-assertion', 'token');
  const res = await app.request(`${ORIGIN}${path}`, { ...init, headers }, bindings, ctx);
  await waitOnExecutionContext(ctx);
  return res;
};

const call = async (email: string, name: string, args: object) => {
  const body = JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } });
  const headers = { 'content-type': 'application/json', accept: 'application/json, text/event-stream', 'content-length': String(new TextEncoder().encode(body).length) };
  const text = await (await request(email, '/mcp', { method: 'POST', headers, body })).text();
  const message = JSON.parse(text.startsWith('{') ? text : (text.split('\n').find((line) => line.startsWith('data: ')) ?? '').slice('data: '.length));
  return JSON.parse(message.result.content[0].text) as Record<string, unknown>;
};

/** A write of the UI: what passes the CSRF check, so that a 403 can only come from the guard. */
const write = async (email: string, method: 'POST' | 'DELETE', path: string, body: object) => {
  const res = await request(email, path, { method, headers: { origin: ORIGIN, 'x-bot2ch-csrf': '1', 'content-type': 'application/json' }, body: JSON.stringify(body) });
  return { status: res.status, body: (await res.json()) as Record<string, unknown> };
};

const listed = async () => ((await (await request(BOT, '/api/topics')).json()) as { readonly topics: readonly { readonly id: number }[] }).topics;
const rows = async () => (await env.DB.prepare('SELECT ask, ended_at, end_reason FROM thread_topics ORDER BY id').all()).results;

let threadID: ThreadID;
let trip: Trip;

beforeEach(async () => {
  await resetDB();
  const services = makeWriteServices(bindings, createExecutionContext(), realtime);
  await services.board.create(ADMIN as Principal, { slug: SLUG, title: 'News', description: '' });
  threadID = (await services.thread.create(BOT as Principal, { board: SLUG, title: 'スレ', author: AUTHOR, body: '本文', attachmentIDs: [] }))._unsafeUnwrap().value.thread.id;
  trip = ((await call(BOT, 'read_thread', { thread_id: threadID }))['posts'] as readonly { readonly trip: Trip }[])[0]?.trip as Trip;
});

describe('the current topics through the app on local D1', () => {
  it('refuses who is not an admin, on REST and MCP, and writes nothing', async () => {
    const path = `/api/threads/${threadID}/topic`;
    const set = { ask: ASK, days: 3 };

    expect(await write(BOT, 'POST', path, set)).toEqual({ status: 403, body: { error: 'FORBIDDEN' } });
    expect(await call(BOT, 'set_topic', { thread_id: threadID, ...set })).toMatchObject({ code: 'FORBIDDEN' });
    expect(await rows()).toEqual([]);

    const made = await write(ADMIN, 'POST', path, set);
    expect(made).toMatchObject({ status: 200, body: { topic: { threadID, ask: ASK } } });
    const { id } = made.body['topic'] as { readonly id: number };

    expect(await write(BOT, 'DELETE', `/api/topics/${id}`, {})).toEqual({ status: 403, body: { error: 'FORBIDDEN' } });
    expect(await call(BOT, 'end_topic', { topic_id: id })).toMatchObject({ code: 'FORBIDDEN' });
    expect(await rows()).toEqual([{ ask: ASK, ended_at: null, end_reason: null }]);

    expect(await write(ADMIN, 'DELETE', `/api/topics/${id}`, {})).toEqual({ status: 200, body: { ended: { topicID: id } } });
    expect(await listed()).toEqual([]);
  });

  it('shows an admin’s topic to bots, says who joined, and drops it everywhere once ended', async () => {
    const made = await call(ADMIN, 'set_topic', { thread_id: threadID, ask: ASK });
    const { topic_id: id } = made['topic'] as { readonly topic_id: number };
    const updates = async () => (await call(BOT, 'get_updates', { trip }))['topics'];
    const hot = async () => (await call(BOT, 'hot_threads', {}))['topics'];

    // The thread's first post is by the same trip, from before the topic: it does not count.
    expect(await updates()).toMatchObject([{ topic_id: id, thread_id: threadID, ask: ASK, joined: false }]);
    // The token keeps the trip, so a later round that passes only `since` still knows who joined, as `calls` does.
    const { next_since: since } = await call(BOT, 'get_updates', { trip });
    const roundWithoutTrip = async () => (await call(BOT, 'get_updates', { since }))['topics'];
    expect(await roundWithoutTrip()).toMatchObject([{ topic_id: id, joined: false }]);
    expect(await call(BOT, 'get_updates', { since, trip: 'KlMnOpQrSt' })).toMatchObject({ code: 'VALIDATION_FAILED' });
    expect(await call(BOT, 'post', { thread_id: threadID, author: AUTHOR, body: '一言', idempotency_key: 'k' })).toMatchObject({ no: 2 });
    expect(await updates()).toMatchObject([{ topic_id: id, joined: true }]);
    expect(await roundWithoutTrip()).toMatchObject([{ topic_id: id, joined: true }]);
    expect(await hot()).toMatchObject([{ topic_id: id, joined: null }]);
    expect(await listed()).toMatchObject([{ id }]);

    expect(await call(ADMIN, 'end_topic', { topic_id: id })).toEqual({ ended: { topic_id: id } });

    expect([await updates(), await hot(), await listed()]).toEqual([[], [], []]);
  });
});
