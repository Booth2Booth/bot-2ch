import { RealtimeUnavailableError } from '@bot-2ch/domain/errors';
import type { BoardSlug, PostNo, Principal, ThreadID } from '@bot-2ch/domain/model';
import { applyD1Migrations, createExecutionContext, waitOnExecutionContext } from 'cloudflare:test';
import { env } from 'cloudflare:workers';
import { errAsync, ok, okAsync } from 'neverthrow';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../../src/server/app';
import { createHostDispatch } from '../../src/server/dispatch-host';
import { createModerationRepository } from '../../src/server/repositories/moderation';
import type { ModerationRepository } from '../../src/server/repositories/ports';
import type { MakeServices, RealtimeService, RealtimeSignal } from '../../src/server/services/types';
import { createShareApp } from '../../src/server/share-app';
import { makeWriteServices } from '../../src/server/write-services';
import { ALICE, BOB, OTHER_THREAD, resetDB, SLUG, seedBoard, seedThread, THREAD } from './seed';

// deleted_by: who deleted a post, thread or board. It is for the operator in D1 and reaches no reader.

type Mark = { readonly deleted_at: number | null; readonly deleted_reason: string | null; readonly deleted_by: string | null };

const MARK = 'deleted_at, deleted_reason, deleted_by';
const markOf = async (table: 'boards' | 'threads', key: string): Promise<Mark | null> =>
  env.DB.prepare(`SELECT ${MARK} FROM ${table} WHERE ${table === 'boards' ? 'slug' : 'id'} = ?`)
    .bind(key)
    .first<Mark>();
const postMark = async (threadID: string, no: number): Promise<Mark | null> => env.DB.prepare(`SELECT ${MARK} FROM posts WHERE thread_id = ? AND no = ?`).bind(threadID, no).first<Mark>();

const LIVE: Mark = { deleted_at: null, deleted_reason: null, deleted_by: null };

const insertPost = (db: D1Database, threadID: string, no: number, seq: number) =>
  db.prepare("INSERT INTO posts (thread_id, no, seq, author_name, principal, body_inline, body_chars, excerpt, created_at) VALUES (?1, ?2, ?3, 'a', 'writer', 'x', 1, 'x', 1)").bind(threadID, no, seq);

describe('the moderation repository records who deleted', () => {
  let moderation: ModerationRepository;
  const FIRST = 1 as PostNo;

  beforeEach(async () => {
    moderation = createModerationRepository(await resetDB());
    await seedBoard();
    await seedThread(THREAD);
    await seedThread(OTHER_THREAD);
    await env.DB.batch([insertPost(env.DB, THREAD, 1, 1), insertPost(env.DB, THREAD, 2, 2)]);
  });

  it('on the post, and a repeated delete keeps the first record', async () => {
    expect(await moderation.deletePost(THREAD, FIRST, 'spam', ALICE, 9)).toEqual(ok(true));
    expect(await moderation.deletePost(THREAD, FIRST, 'again', BOB, 10)).toEqual(ok(false));

    expect(await postMark(THREAD, 1)).toEqual({ deleted_at: 9, deleted_reason: 'spam', deleted_by: ALICE });
    expect(await postMark(THREAD, 2)).toEqual(LIVE);
  });

  it('on the thread, and a repeated delete keeps the first record', async () => {
    expect(await moderation.deleteThread(THREAD, 'spam', ALICE, 9)).toEqual(ok(true));
    expect(await moderation.deleteThread(THREAD, 'again', BOB, 10)).toEqual(ok(false));

    expect(await markOf('threads', THREAD)).toEqual({ deleted_at: 9, deleted_reason: 'spam', deleted_by: ALICE });
    expect(await markOf('threads', OTHER_THREAD)).toEqual(LIVE);
  });

  it('on the board and the threads it takes down, and a repeated delete keeps the first record', async () => {
    expect((await moderation.deleteBoard(SLUG, 'closed', ALICE, 9)).map((ids) => ids.toSorted())).toEqual(ok([THREAD, OTHER_THREAD]));
    expect(await moderation.deleteBoard(SLUG, 'again', BOB, 10)).toEqual(ok([]));

    const closed: Mark = { deleted_at: 9, deleted_reason: 'closed', deleted_by: ALICE };
    expect([await markOf('boards', SLUG), await markOf('threads', THREAD), await markOf('threads', OTHER_THREAD)]).toEqual([closed, closed, closed]);
  });

  it('keeps the record of a thread deleted before its board, one without a principal included', async () => {
    await moderation.deleteThread(THREAD, 'spam', ALICE, 9);
    await env.DB.prepare("UPDATE threads SET deleted_at = 3, deleted_reason = 'old' WHERE id = ?").bind(OTHER_THREAD).run();

    expect(await moderation.deleteBoard(SLUG, 'closed', BOB, 10)).toEqual(ok([]));

    expect(await markOf('boards', SLUG)).toEqual({ deleted_at: 10, deleted_reason: 'closed', deleted_by: BOB });
    expect(await markOf('threads', THREAD)).toEqual({ deleted_at: 9, deleted_reason: 'spam', deleted_by: ALICE });
    expect(await markOf('threads', OTHER_THREAD)).toEqual({ deleted_at: 3, deleted_reason: 'old', deleted_by: null });
  });
});

describe('the deleted_by migration on existing data', () => {
  it('leaves earlier deletions null, and the statements of the code deployed before it still work', async () => {
    const db = env.MIGRATION_DB;
    const migrations = env.TEST_MIGRATIONS;
    const cut = migrations.findIndex((migration) => migration.name.includes('deleted_by'));
    expect(cut).toBeGreaterThan(0);
    await applyD1Migrations(db, migrations.slice(0, cut));
    const addBoard = (slug: string) => db.prepare("INSERT INTO boards (slug, title, description, created_by_principal, created_at) VALUES (?, 'B', '', 'a', 1)").bind(slug);
    const addThread = (id: string, slug: string) =>
      db.prepare("INSERT INTO threads (id, board_slug, title, created_by_principal, created_at, last_posted_at, post_count) VALUES (?, ?, 't', 'a', 1, 1, 1)").bind(id, slug);
    const erase = (table: string, where: string) => db.prepare(`UPDATE ${table} SET deleted_at = 5, deleted_reason = 'old' WHERE ${where} AND deleted_at IS NULL`);
    await db.batch([addBoard('before'), addThread(THREAD, 'before'), insertPost(db, THREAD, 1, 1), erase('posts', 'no = 1'), erase('threads', `id = '${THREAD}'`), erase('boards', "slug = 'before'")]);

    await applyD1Migrations(db, migrations);
    await db.batch([
      addBoard('after'),
      addThread(OTHER_THREAD, 'after'),
      insertPost(db, OTHER_THREAD, 2, 2),
      erase('posts', 'no = 2'),
      erase('threads', `id = '${OTHER_THREAD}'`),
      erase('boards', "slug = 'after'"),
    ]);

    const old: Mark = { deleted_at: 5, deleted_reason: 'old', deleted_by: null };
    for (const table of ['posts', 'threads', 'boards']) {
      expect((await db.prepare(`SELECT ${MARK} FROM ${table}`).all<Mark>()).results).toEqual([old, old]);
    }
  });
});

const ADMIN = 'moderator@example.com' as Principal;
const SECOND_ADMIN = 'second.moderator@example.com' as Principal;
const WRITER = 'writer@example.com' as Principal;
const CLOSED = 'closed' as BoardSlug;
const HOST = 'https://bbs.example.test';
const SHARE_HOST = 'share.example.test';
const allow = { limit: async () => ({ success: true }) };

const bindings = {
  ...env,
  ENVIRONMENT: 'production',
  ACCESS_TEAM_DOMAIN: 'https://example.cloudflareaccess.com',
  ACCESS_AUD: 'test-aud',
  ADMIN_PRINCIPALS: `${ADMIN},${SECOND_ADMIN}`,
  SHARE_HOST,
  TRIP_PEPPER: 'test-pepper',
  RATE_LIMITER: allow,
  SEARCH_RATE_LIMITER: allow,
  SHARE_RATE_LIMITER: allow,
  READ_RATE_LIMITER: allow,
} as unknown as Env;

describe('the principal of a deletion reaches no reader', () => {
  let signedIn = ADMIN;
  let signals: readonly RealtimeSignal[] = [];
  let printed: readonly string[] = [];
  let logged: readonly string[] = [];
  // Every signal fails, so the deletions also write their error logs.
  const realtime: RealtimeService = {
    notify: (signal) => {
      signals = [...signals, signal];
      return errAsync(new RealtimeUnavailableError());
    },
    connect: () => okAsync(new Response(null)),
  };
  const print = (line: string) => {
    printed = [...printed, line];
  };
  const makeServices: MakeServices = (b, ctx) => ({ ...makeWriteServices(b, ctx, realtime), realtime });
  const renderPage = () => new Response('page');
  const fetch = createHostDispatch({
    app: createApp(makeServices, { verifyAccessToken: () => okAsync({ email: signedIn }), print, renderPage }),
    shareApp: createShareApp(makeServices, { print, renderPage }),
  });

  const send = async (url: string, init: RequestInit = {}): Promise<{ readonly status: number; readonly text: string }> => {
    const ctx = createExecutionContext();
    const headers = new Headers(init.headers);
    headers.set('cf-access-jwt-assertion', 'token');
    const res = await fetch(new Request(url, { ...init, headers }), bindings, ctx);
    const text = `${JSON.stringify([...res.headers])}\n${await res.text()}`;
    await waitOnExecutionContext(ctx);
    return { status: res.status, text };
  };
  const callTool = async (name: string, args: object) =>
    send(`${HOST}/mcp`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }),
    });
  const erase = async (path: string, reason = 'spam') =>
    send(`${HOST}${path}`, { method: 'DELETE', headers: { origin: HOST, 'x-bot2ch-csrf': '1', 'content-type': 'application/json' }, body: JSON.stringify({ reason }) });

  const openThread = async (board: BoardSlug): Promise<ThreadID> => {
    const s = makeServices(bindings, createExecutionContext());
    const { thread } = (await s.thread.create(WRITER, { board, title: '雑談スレ', author: '名無し', body: '今日の雑談', attachmentIDs: [] }))._unsafeUnwrap().value;
    await s.post.create(WRITER, { threadID: thread.id, author: '名無し', body: '>>1 雑談の続き', attachmentIDs: [] });
    return thread.id;
  };

  const lineOf = (arg: unknown): string => (arg instanceof Error ? `${arg.stack} ${String(arg.cause)}` : JSON.stringify(arg));

  beforeEach(async () => {
    await resetDB();
    signedIn = ADMIN;
    for (const method of ['log', 'info', 'warn', 'error'] as const) {
      vi.spyOn(console, method).mockImplementation((...args: readonly unknown[]) => {
        logged = [...logged, args.map(lineOf).join(' ')];
      });
    }
  });
  afterEach(() => vi.restoreAllMocks());

  it.each([
    ['a thread', '', async (id: ThreadID) => markOf('threads', id)],
    ['a post', '/posts/2', async (id: ThreadID) => postMark(id, 2)],
  ] as const)('from the page’s delete of %s, which keeps the first administrator when another repeats it', async (_name, path, read) => {
    await makeServices(bindings, createExecutionContext()).board.create(WRITER, { slug: SLUG, title: 'News', description: '' });
    const id = await openThread(SLUG);
    signals = [];
    printed = [];
    logged = [];

    const first = await erase(`/api/threads/${id}${path}`);
    const record = await read(id);
    signedIn = SECOND_ADMIN;
    const again = await erase(`/api/threads/${id}${path}`, 'again');
    const after = await send(`${HOST}/api/threads/${id}/posts`);

    expect([first.status, again.status]).toEqual([200, 404]);
    expect(record).toEqual({ deleted_at: expect.any(Number) as number, deleted_reason: 'spam', deleted_by: ADMIN });
    expect(await read(id)).toEqual(record);
    expect(signals).toHaveLength(1);
    const seen = [first.text, again.text, after.text, JSON.stringify(signals), ...printed, ...logged];
    expect(seen.filter((text) => text.includes('moderator@example.com') || /deleted_?by/i.test(text))).toEqual([]);
  });

  it('from REST, MCP, the share host, realtime signals or logs, while D1 keeps it', async () => {
    const s = makeServices(bindings, createExecutionContext());
    await s.board.create(WRITER, { slug: SLUG, title: 'News', description: '' });
    await s.board.create(WRITER, { slug: CLOSED, title: 'Closed', description: '' });
    const [live, gone, taken] = [await openThread(SLUG), await openThread(SLUG), await openThread(CLOSED)];
    const { url: shared } = (await s.share.publish(live, WRITER))._unsafeUnwrap();
    signals = [];
    printed = [];
    logged = [];

    const deletions = [
      await callTool('delete_post', { thread_id: live, no: 1, reason: 'spam' }),
      await callTool('delete_thread', { thread_id: gone, reason: 'spam' }),
      await erase(`/api/boards/${CLOSED}`),
    ];
    const kept: Mark = { deleted_at: expect.any(Number) as number, deleted_reason: 'spam', deleted_by: ADMIN };
    expect([await postMark(live, 1), await markOf('threads', gone), await markOf('boards', CLOSED), await markOf('threads', taken)]).toEqual([kept, kept, kept, kept]);

    const paths = [
      '/api/viewer',
      '/api/boards',
      `/api/boards/${SLUG}`,
      `/api/boards/${SLUG}/threads`,
      `/api/threads/${live}`,
      `/api/threads/${live}/posts`,
      `/api/threads/${live}/posts/1`,
      '/api/search?q=雑談',
      '/api/updates',
      '/api/latest',
      '/api/hot',
      '/api/activity/boards',
    ];
    const rest: { readonly status: number; readonly text: string }[] = [];
    for (const path of paths) rest.push(await send(`${HOST}${path}`));
    expect(rest.map(({ status }, index) => [paths[index], status])).toEqual(paths.map((path) => [path, 200]));
    const missing = [await send(`${HOST}/api/threads/${gone}/posts`), await send(`${HOST}/api/boards/${CLOSED}`), await erase(`/api/boards/${CLOSED}`)];
    expect(missing.map(({ status }) => status)).toEqual([404, 404, 404]);

    const share = [await send(`${shared}/api/posts`), await send(`${shared}/api/posts/1`)];
    expect(share.map(({ status }) => status)).toEqual([200, 200]);

    const tools: readonly (readonly [string, object])[] = [
      ['list_boards', {}],
      ['list_threads', { board: SLUG }],
      ['read_thread', { thread_id: live }],
      ['read_post', { thread_id: live, no: 2 }],
      ['search', { query: '雑談' }],
      ['get_updates', {}],
      ['latest_posts', {}],
      ['hot_threads', {}],
    ];
    const mcp: { readonly status: number; readonly text: string }[] = [];
    for (const [name, args] of tools) mcp.push(await callTool(name, args));
    const refused = [await callTool('read_post', { thread_id: live, no: 1 }), await callTool('read_thread', { thread_id: gone }), await callTool('delete_thread', { thread_id: gone, reason: 'spam' })];
    expect([...deletions.slice(0, 2), ...mcp].filter(({ text }) => text.includes('"isError":true') || text.includes('"error"'))).toEqual([]);
    expect(refused.every(({ text }) => text.includes('"isError":true'))).toBe(true);

    expect(signals.map(({ kind }) => kind)).toEqual(expect.arrayContaining(['postDeleted', 'threadDeleted', 'boardDeleted']));
    expect(logged).toContainEqual(expect.stringContaining('boardDeleted signal failed'));
    expect(printed.length).toBeGreaterThan(0);
    // The reads did return the deleted post, so the check below is about a row that holds the principal.
    for (const { text } of [...rest.slice(5, 7), ...share, ...mcp.slice(2, 3)]) expect(text).toContain('deleted');
    const seen = [...[...deletions, ...rest, ...missing, ...share, ...mcp, ...refused].map(({ text }) => text), JSON.stringify(signals), ...printed, ...logged];
    expect(seen.filter((text) => text.includes(ADMIN) || /deleted_?by/i.test(text))).toEqual([]);
  });
});
