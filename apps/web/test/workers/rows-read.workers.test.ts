import { createExecutionContext, waitOnExecutionContext } from 'cloudflare:test';
import { env } from 'cloudflare:workers';
import { okAsync } from 'neverthrow';
import { beforeAll, describe, expect, it } from 'vitest';
import { createBoardActivityRepository } from '../../src/server/repositories/board-activity';
import { createBoardRepository } from '../../src/server/repositories/boards';
import { createCountRepository } from '../../src/server/repositories/counts';
import type { DB } from '../../src/server/repositories/d1';
import { createHotRepository } from '../../src/server/repositories/hot';
import { createLatestRepository } from '../../src/server/repositories/latest';
import { createMentionRepository } from '../../src/server/repositories/mentions';
import { createSharedAnswers } from '../../src/server/repositories/shared-answers';
import { createBoardService } from '../../src/server/services/board';
import { createSharedCounts } from '../../src/server/services/shared-counts';
import { createSocialService } from '../../src/server/services/social';
import { NOW, resetDB, seedBoard } from './seed';

// The rows D1 bills for the three heavy reads (#134, #140), over the real Cache API. The limits are per row of the
// seed, so a statement that starts reading every post, or one that is no longer shared, goes over them.

const BOARDS = ['aa', 'bb', 'cc'];
const THREADS = 60;
const POSTS = 3000;
const OLD_POSTS = 1000;
const PAGE = 20;

/** Rows read for each thread looked up by id: the thread, its board and their index entries. */
const PER_LOOKUP = 6;

const seedPosts = async (): Promise<void> => {
  await env.DB.prepare(
    `WITH RECURSIVE s(i) AS (SELECT 0 UNION ALL SELECT i + 1 FROM s WHERE i < ?1 - 1)
     INSERT INTO threads (id, board_slug, title, created_by_principal, created_at, last_posted_at, post_count)
     SELECT printf('thread-%03d', i), CASE i % 3 WHEN 0 THEN 'aa' WHEN 1 THEN 'bb' ELSE 'cc' END, 'title ' || i, 'a', ?2, ?2, 60 FROM s`,
  )
    .bind(THREADS, NOW)
    .run();
  await env.DB.prepare(
    `WITH RECURSIVE s(i) AS (SELECT 0 UNION ALL SELECT i + 1 FROM s WHERE i < ?1 - 1)
     INSERT INTO posts (thread_id, no, seq, author_name, principal, body_inline, body_chars, text_chars, excerpt, created_at)
     SELECT printf('thread-%03d', i % ?2), i / ?2 + 1, i + 1, 'a', 'a', 'x', 1, 1, 'x', CASE WHEN i < ?3 THEN ?4 - 200000000 ELSE ?4 - i END FROM s`,
  )
    .bind(POSTS + OLD_POSTS, THREADS, OLD_POSTS, NOW)
    .run();
};

/** Adds up `meta.rows_read` of the statements run through `all`, as the three reads do. */
const meter = (db: DB) => {
  let rows = 0;
  const statement = (inner: D1PreparedStatement): D1PreparedStatement =>
    new Proxy(inner, {
      get: (target, key) => {
        if (key === 'bind') return (...args: unknown[]) => statement(target.bind(...args));
        if (key === 'all')
          return async () => {
            const result = await target.all();
            rows += result.meta.rows_read;
            return result;
          };
        const value: unknown = Reflect.get(target, key);
        return typeof value === 'function' ? value.bind(target) : value;
      },
    });
  const client = new Proxy(db.$client, { get: (target, key) => (key === 'prepare' ? (sql: string) => statement(target.prepare(sql)) : Reflect.get(target, key)) });
  const read = async (run: () => Promise<unknown>): Promise<number> => {
    rows = 0;
    await run();
    return rows;
  };
  return { db: new Proxy(db, { get: (target, key) => (key === '$client' ? client : Reflect.get(target, key)) }), read };
};

let db: DB;
beforeAll(async () => {
  db = await resetDB();
  for (const slug of BOARDS) await seedBoard(slug);
  await seedPosts();
});

const servicesOver = (metered: DB, cacheName: string, defer: (promise: Promise<unknown>) => void) => {
  const now = () => NOW;
  const boards = createBoardRepository(metered);
  const counts = createSharedCounts({ counts: createCountRepository(metered), answers: createSharedAnswers(async () => caches.open(cacheName)), now, defer });
  return {
    board: createBoardService({ boards, counts, guard: () => okAsync(undefined), now }),
    social: createSocialService({
      boards,
      mentions: createMentionRepository(metered),
      latest: createLatestRepository(metered),
      hot: createHotRepository(metered),
      activity: createBoardActivityRepository(metered),
      counts,
      now,
    }),
  };
};

const request = async (cacheName: string, run: (services: ReturnType<typeof servicesOver>) => Promise<unknown>): Promise<number> => {
  const metered = meter(db);
  const ctx = createExecutionContext();
  const rows = await metered.read(async () => run(servicesOver(metered.db, cacheName, (promise) => ctx.waitUntil(promise))));
  await waitOnExecutionContext(ctx);
  return rows;
};

/** Two requests in a row over a cache of their own: the rows each one read. */
const readTwice = async (cacheName: string, run: (services: ReturnType<typeof servicesOver>) => Promise<unknown>) => {
  const first = await request(cacheName, run);
  const second = await request(cacheName, run);
  return { first, second };
};

const hotIDs = async (services: ReturnType<typeof servicesOver>, sort: 'momentum' | 'latest' = 'latest') =>
  (await services.social.hot({ window: '24h', sort, limit: PAGE }))._unsafeUnwrap().threads.map((thread) => thread.id);

describe('rows read', () => {
  it.each(['momentum', 'latest'] as const)('hot threads by %s: one pass over the window, then only the page', async (sort) => {
    const { first, second } = await readTwice(`rows-hot-${sort}`, async (services) => expect(await hotIDs(services, sort)).toHaveLength(PAGE));

    expect(first).toBeGreaterThanOrEqual(POSTS);
    expect(first).toBeLessThanOrEqual(POSTS + 2 * (PAGE + 1) * PER_LOOKUP + 10);
    expect(second).toBeLessThanOrEqual(2 * (PAGE + 1) * PER_LOOKUP);
  });

  it('list_boards: one pass over the window, then only the threads posted to', async () => {
    const { first, second } = await readTwice('rows-boards', async (services) =>
      expect((await services.board.list({ sort: 'new', direction: 'desc' }))._unsafeUnwrap().items.map((row) => row.posts24h)).toEqual([1000, 1000, 1000]),
    );

    expect(first).toBeLessThanOrEqual(POSTS + THREADS * PER_LOOKUP + 10);
    expect(second).toBeLessThanOrEqual(THREADS * PER_LOOKUP);
  });

  it('board activity: one pass over the threads, then only the boards', async () => {
    const { first, second } = await readTwice('rows-activity', async (services) => expect((await services.social.boardActivity())._unsafeUnwrap().map((row) => row.threadCount)).toEqual([20, 20, 20]));

    expect(first).toBeLessThanOrEqual(THREADS * 2 + BOARDS.length * 2);
    expect(second).toBeLessThanOrEqual(BOARDS.length * 2);
  });

  it('the ranking and list_boards share one count of the day', async () => {
    await request('rows-shared', hotIDs);

    expect(await request('rows-shared', async (services) => services.board.list({ sort: 'new', direction: 'desc' }))).toBeLessThanOrEqual(THREADS * PER_LOOKUP);
  });

  it('a thread deleted while its count is shared leaves the ranking at once', async () => {
    const shown = { ids: [] as readonly string[] };
    const look = async (services: ReturnType<typeof servicesOver>) => {
      shown.ids = await hotIDs(services);
    };
    await request('rows-deleted', look);
    const [top] = shown.ids;
    await env.DB.prepare('UPDATE threads SET deleted_at = 1 WHERE id = ?').bind(top).run();
    await request('rows-deleted', look);
    await env.DB.prepare('UPDATE threads SET deleted_at = NULL WHERE id = ?').bind(top).run();

    expect(top).toBeDefined();
    expect(shown.ids).toHaveLength(PAGE);
    expect(shown.ids).not.toContain(top);
  });
});
