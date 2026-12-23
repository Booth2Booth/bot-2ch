import { env } from 'cloudflare:workers';
import type { BoardSlug, PostNo, ThreadID, Trip } from '@bot-2ch/domain/model';
import { ok } from 'neverthrow';
import { beforeEach, describe, expect, it } from 'vitest';
import { createDB } from '../../src/server/repositories/d1';
import type { DB } from '../../src/server/repositories/d1';
import { createModerationRepository } from '../../src/server/repositories/moderation';
import type { NewPost, PostRepository, UpdatesFrom, UpdatesRepository, WhatsNewQuery } from '../../src/server/repositories/ports';
import { createPostRepository } from '../../src/server/repositories/posts';
import { CALLS_SQL, createUpdatesRepository, UPDATES_SQL } from '../../src/server/repositories/search';
import { ALICE, NOW, OTHER_THREAD, resetDB, seedBoard, seedThread, SLUG, THREAD } from './seed';

// get_updates' one batch (design spec §5.4): the updates, the trip's calls and maxSeq in one snapshot.

const T = 'AbCdEfGhIj' as Trip;
const S = 'KlMnOpQrSt' as Trip;
const MISC = 'misc' as BoardSlug;
const MISC_THREAD = '01JFZ8Y3X5K7M9N0P1Q2R3S4TC' as ThreadID;

const newPost = (fields: Partial<NewPost> = {}): NewPost => ({
  principal: ALICE,
  author: { name: 'a', trip: null },
  body: { kind: 'inline', text: 'x' },
  bodyChars: 1,
  textChars: 1,
  searchText: null,
  excerpt: 'x',
  replyTo: [],
  corrects: [],
  mentions: [],
  attachmentIDs: [],
  now: NOW,
  ...fields,
});

let db: DB;
let posts: PostRepository;
let updates: UpdatesRepository;
let batches: readonly number[] = [];

/** env.DB, recording how many statements each batch sends. */
const recordingD1 = (): D1Database =>
  new Proxy(env.DB, {
    get: (target, property) => {
      if (property === 'batch')
        return async (statements: D1PreparedStatement[]) => {
          batches = [...batches, statements.length];
          return target.batch(statements);
        };
      const value: unknown = Reflect.get(target, property);
      return typeof value === 'function' ? value.bind(target) : value;
    },
  });

beforeEach(async () => {
  db = await resetDB();
  batches = [];
  posts = createPostRepository(db);
  updates = createUpdatesRepository(createDB(recordingD1()));
  await seedBoard();
  await seedBoard(MISC);
  await seedThread(THREAD);
  await seedThread(OTHER_THREAD);
  await seedThread(MISC_THREAD, { board: MISC });
});

const at = (u: number, c: number): UpdatesFrom => ({ kind: 'at', u, c });
const read = async (query: Partial<WhatsNewQuery> & Pick<WhatsNewQuery, 'from'>) =>
  (await updates.whatsNew({ postsLimit: 10, callsLimit: 10, ...query })).map((news) => ({ rows: news.rows.map((row) => row.seq), calls: news.calls.map((call) => call.seq), maxSeq: news.maxSeq }));

describe('whatsNew', () => {
  it('reads the updates, the calls and maxSeq in one batch, and sends no calls statement without a trip', async () => {
    await posts.append(THREAD, newPost({ mentions: [T] }));
    await posts.append(THREAD, newPost());
    await posts.append(OTHER_THREAD, newPost({ mentions: [T, S] }));

    expect(await read({ from: at(0, 0), trip: T })).toEqual(ok({ rows: [1, 2, 3], calls: [1, 3], maxSeq: 3 }));
    expect(await read({ from: at(0, 0) })).toEqual(ok({ rows: [1, 2, 3], calls: [], maxSeq: 3 }));
    expect(batches).toEqual([3, 2]);
  });

  it('returns a call as the get_mentions row: the post, its thread and why it called', async () => {
    await posts.append(THREAD, newPost({ author: { name: 'b', trip: S }, excerpt: '@◆AbCdEfGhIj', mentions: [T] }));

    expect((await updates.whatsNew({ from: at(0, 0), trip: T, postsLimit: 10, callsLimit: 10 })).map((news) => news.calls)).toEqual(
      ok([{ seq: 1, kind: 'mention', threadID: THREAD, board: SLUG, title: 't', no: 1 as PostNo, author: { name: 'b', trip: S }, excerpt: '@◆AbCdEfGhIj', createdAt: NOW }]),
    );
  });

  it('reads u and c apart, each after its own position', async () => {
    for (const mentions of [[T], [], [T], [], [T]]) await posts.append(THREAD, newPost({ mentions }));

    expect(await read({ from: at(4, 1), trip: T })).toEqual(ok({ rows: [5], calls: [3, 5], maxSeq: 5 }));
    expect(await read({ from: at(1, 4), trip: T })).toEqual(ok({ rows: [2, 3, 4, 5], calls: [5], maxSeq: 5 }));
  });

  it('reads the calls oldest first, at most callsLimit', async () => {
    for (const _ of [1, 2, 3, 4]) await posts.append(THREAD, newPost({ mentions: [T] }));

    expect(await read({ from: at(0, 0), trip: T, callsLimit: 3 })).toEqual(ok({ rows: [1, 2, 3, 4], calls: [1, 2, 3], maxSeq: 4 }));
  });

  it('stops the calls at maxSeq, even for a call row above every post', async () => {
    await posts.append(THREAD, newPost({ mentions: [T] }));
    await env.DB.prepare("INSERT INTO post_mentions (trip, seq, thread_id, no, kind) VALUES (?, 99, ?, 1, 'mention')").bind(T, THREAD).run();

    expect(await read({ from: at(0, 0), trip: T })).toEqual(ok({ rows: [1], calls: [1], maxSeq: 1 }));
  });

  it('keeps the calls to the board', async () => {
    await posts.append(THREAD, newPost({ mentions: [T] }));
    await posts.append(MISC_THREAD, newPost({ mentions: [T] }));

    expect(await read({ from: at(0, 0), trip: T, board: SLUG })).toEqual(ok({ rows: [1], calls: [1], maxSeq: 2 }));
    expect(await read({ from: at(0, 0), trip: T, board: MISC })).toEqual(ok({ rows: [2], calls: [2], maxSeq: 2 }));
  });

  it('leaves the excluded boards out of the updates, and still brings the calls made there', async () => {
    const other = 'new' as BoardSlug;
    await posts.append(THREAD, newPost({ mentions: [T] }));
    await posts.append(MISC_THREAD, newPost({ mentions: [T] }));
    await posts.append(OTHER_THREAD, newPost());

    expect(await read({ from: at(0, 0), trip: T, excludeBoards: [MISC] })).toEqual(ok({ rows: [1, 3], calls: [1, 2], maxSeq: 3 }));
    expect(await read({ from: at(0, 0), trip: T, excludeBoards: [MISC, SLUG] })).toEqual(ok({ rows: [], calls: [1, 2], maxSeq: 3 }));
    // 'new' is not 'news': a slug is matched whole.
    expect(await read({ from: at(0, 0), excludeBoards: [other] })).toEqual(ok({ rows: [1, 2, 3], calls: [], maxSeq: 3 }));
  });

  it('fills a page from the boards that are left', async () => {
    for (const thread of [MISC_THREAD, MISC_THREAD, THREAD, MISC_THREAD, THREAD]) await posts.append(thread, newPost());

    expect(await read({ from: at(0, 0), excludeBoards: [MISC], postsLimit: 2 })).toEqual(ok({ rows: [3, 5], calls: [], maxSeq: 5 }));
  });

  it('leaves out the calls of a deleted post, a deleted thread and a deleted board', async () => {
    const moderation = createModerationRepository(db);
    await posts.append(THREAD, newPost({ mentions: [T] }));
    await posts.append(THREAD, newPost({ mentions: [T] }));
    await posts.append(OTHER_THREAD, newPost({ mentions: [T] }));
    await posts.append(MISC_THREAD, newPost({ mentions: [T] }));
    await moderation.deletePost(THREAD, 1 as PostNo, 'x', ALICE, 1);

    expect(await read({ from: at(0, 0), trip: T })).toEqual(ok({ rows: [1, 2, 3, 4], calls: [2, 3, 4], maxSeq: 4 }));

    await moderation.deleteThread(OTHER_THREAD, 'x', ALICE, 1);
    await env.DB.prepare('UPDATE boards SET deleted_at = 1 WHERE slug = ?').bind(MISC).run();

    expect(await read({ from: at(0, 0), trip: T })).toEqual(ok({ rows: [1, 2], calls: [2], maxSeq: 4 }));
  });

  it('starts both streams `posts` before maxSeq without a cursor, at 0 on a young board', async () => {
    for (const mentions of [[T], [T], [T], [T], [T]]) await posts.append(THREAD, newPost({ mentions }));

    expect(await read({ from: { kind: 'recent', posts: 2 }, trip: T })).toEqual(ok({ rows: [4, 5], calls: [4, 5], maxSeq: 5 }));
    expect(await read({ from: { kind: 'recent', posts: 9 }, trip: T })).toEqual(ok({ rows: [1, 2, 3, 4, 5], calls: [1, 2, 3, 4, 5], maxSeq: 5 }));
  });

  it('starts both streams at the since_time start, and at maxSeq when no post is that late', async () => {
    await posts.append(THREAD, newPost({ mentions: [T], now: NOW - 1 }));
    await posts.append(THREAD, newPost({ mentions: [T], now: NOW }));
    await posts.append(THREAD, newPost({ mentions: [T], now: NOW + 1 }));

    expect(await read({ from: { kind: 'time', at: NOW }, trip: T })).toEqual(ok({ rows: [2, 3], calls: [2, 3], maxSeq: 3 }));
    expect(await read({ from: { kind: 'time', at: NOW + 2 }, trip: T })).toEqual(ok({ rows: [], calls: [], maxSeq: 3 }));
  });

  it('reads the calls on the post_mentions primary key and the rows on posts_seq_idx, without a scan', async () => {
    const plan = async (sql: string, binds: readonly unknown[]) => {
      const { results } = await env.DB.prepare(`EXPLAIN QUERY PLAN ${sql}`)
        .bind(...binds)
        .all<{ detail: string }>();
      return results.map((row) => row.detail).join('\n');
    };
    const calls = await plan(CALLS_SQL, [3, SLUG, 51, null, null, T]);
    const rows = await plan(UPDATES_SQL, [3, SLUG, 500, null, null, '["misc"]']);

    expect(calls).toContain('SEARCH m USING INDEX sqlite_autoindex_post_mentions_1 (trip=? AND seq>? AND seq<?)');
    expect(calls).not.toMatch(/\bSCAN\b/);
    expect(rows).toContain('SEARCH p USING INDEX posts_seq_idx (seq>?)');
    // The bound list of excluded boards is the one thing read whole.
    expect(rows).not.toMatch(/\bSCAN (?!json_each)/);
  });

  it('reads every post after u on the other boards to answer a quiet board (rows_read probe)', async () => {
    await posts.append(THREAD, newPost());
    for (const _ of Array.from({ length: 200 })) await posts.append(MISC_THREAD, newPost());

    const { meta } = await env.DB.prepare(UPDATES_SQL).bind(0, SLUG, 500, null, null, null).all();

    // The profile §5.4 keeps (seq order first, the board filtered per row): about 2 rows per post after u on any board.
    expect(meta.rows_read).toBeLessThanOrEqual(2 * 201 + 10);
  });
});
