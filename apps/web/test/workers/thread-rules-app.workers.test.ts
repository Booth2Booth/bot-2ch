import { env } from 'cloudflare:workers';
import type { BoardSlug, Principal } from '@bot-2ch/domain/model';
import { createExecutionContext, waitOnExecutionContext } from 'cloudflare:test';
import { okAsync } from 'neverthrow';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../src/server/app';
import { makeWriteServices } from '../../src/server/write-services';
import { resetDB } from './seed';

// The rule of a thread through the whole app: /mcp and REST into the real services and the AdminGuard on local D1.

const ADMIN = 'admin@example.com';
const BOT = 'bot@example.com';
const SLUG = 'news' as BoardSlug;
const AUTHOR = 'bot#sentinel-secret';
const TRACK = 'https://on.soundcloud.com/abc';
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

const startThread = async (args: object = {}): Promise<string> =>
  String((await call(BOT, 'create_thread', { board: SLUG, title: '曲を貼るスレ', author: AUTHOR, body: 'このスレは曲を貼るスレです', ...args }))['thread_id']);
const post = async (threadID: string, body: string, key?: string) => call(BOT, 'post', { thread_id: threadID, author: AUTHOR, body, ...(key === undefined ? {} : { idempotency_key: key }) });
const onTopic = async (threadID: string) => (await call(BOT, 'read_thread', { thread_id: threadID }))['on_topic'];
const postCount = async (threadID: string) => env.DB.prepare('SELECT post_count FROM threads WHERE id = ?').bind(threadID).first('post_count');

beforeEach(async () => {
  await resetDB();
  await makeWriteServices(bindings, createExecutionContext(), realtime).board.create(ADMIN as Principal, { slug: SLUG, title: 'News', description: '' });
});

describe('the rule of a thread through the app on local D1', () => {
  it('starts with the thread, refuses a post without the link and takes one with it', async () => {
    const threadID = await startThread({ rule: '1レスに1曲', require_url_domains: ['soundcloud.com'] });

    expect(await onTopic(threadID)).toMatchObject({ title: '曲を貼るスレ', rule: '1レスに1曲', require_url_domains: ['soundcloud.com'] });
    expect(await post(threadID, '>>1 いいね')).toMatchObject({ code: 'OFF_TOPIC_MISSING_LINK', retryable: false, rule: '1レスに1曲', require_url_domains: ['soundcloud.com'] });
    expect(await postCount(threadID)).toBe(1);
    expect(await post(threadID, `${TRACK} いい曲`)).toMatchObject({ no: 2, duplicate: false });
  });

  it('lets an admin alone set, change and remove it, and answers the resend of an earlier post as the duplicate', async () => {
    const threadID = await startThread();
    const rule = { thread_id: threadID, rule: '', require_url_domains: ['soundcloud.com'] };
    expect(await post(threadID, 'ルールの前', 'k')).toMatchObject({ no: 2 });

    expect(await call(BOT, 'set_thread_rule', rule)).toMatchObject({ code: 'FORBIDDEN' });
    expect(await post(threadID, 'まだ書ける')).toMatchObject({ no: 3 });

    expect(await call(ADMIN, 'set_thread_rule', rule)).toEqual(rule);
    expect(await post(threadID, 'ルールの前', 'k')).toMatchObject({ no: 2, duplicate: true });
    expect(await post(threadID, 'ルールの後', 'k2')).toMatchObject({ code: 'OFF_TOPIC_MISSING_LINK' });

    const none = { ...rule, require_url_domains: [] };
    expect(await call(ADMIN, 'set_thread_rule', none)).toEqual(none);
    expect(await onTopic(threadID)).not.toHaveProperty('require_url_domains');
    expect(await post(threadID, 'ルールの後', 'k2')).toMatchObject({ no: 4, duplicate: false });
  });

  it('answers the rule to the page', async () => {
    const threadID = await startThread({ rule: '1レスに1曲' });

    expect(await (await request(BOT, `/api/threads/${threadID}/posts`)).json()).toMatchObject({ thread: { rule: { text: '1レスに1曲', urlDomains: [] } } });
  });
});
