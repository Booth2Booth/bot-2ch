import { env } from 'cloudflare:workers';
import { beforeAll, describe, expect, it } from 'vitest';
import type { DB } from '../../src/server/repositories/d1';
import { request } from './counting-services';
import type { CountingServices } from './counting-services';
import { NOW, resetDB, seedBoard } from './seed';

// The rows D1 bills for the three heavy reads (#134, #140), over the real Cache API. The limits are per row of the
// seed, so a statement that starts reading every post, or one that is no longer shared, goes over them.

const BOARDS = ['aa', 'bb', 'cc'];
const THREADS = 60;
const POSTS = 3000;
const OLD_POSTS = 5000;
const PAGE = 20;

/** One count reads each post of the window from the index and again from the sort for GROUP BY. */
const ONE_COUNT = 2 * POSTS;

/** Rows read for each thread looked up by id: the thread, its board and their index entries. */
const PER_LOOKUP = 4;

/** The ranking looks up twice the rows it needs, so that closed threads rarely cost another statement. */
const ONE_PAGE = 2 * (PAGE + 1) * PER_LOOKUP;

const FEW = 20;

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

let db: DB;
beforeAll(async () => {
  db = await resetDB();
  for (const slug of BOARDS) await seedBoard(slug);
  await seedPosts();
});

/** Two requests in a row over a cache of their own: the rows each one read. */
const readTwice = async (cacheName: string, run: (services: CountingServices) => Promise<unknown>) => {
  const first = await request({ db, cacheName }, run);
  const second = await request({ db, cacheName }, run);
  return { first: first.rowsRead, second: second.rowsRead };
};

const hotIDs = async (services: CountingServices, sort: 'momentum' | 'latest' = 'latest') =>
  (await services.social.hot({ window: '24h', sort, limit: PAGE }))._unsafeUnwrap().threads.map((thread) => thread.id);

describe('rows read', () => {
  it.each(['momentum', 'latest'] as const)('hot threads by %s: one pass over the window, then only the page', async (sort) => {
    const { first, second } = await readTwice(`rows-hot-${sort}`, async (services) => expect(await hotIDs(services, sort)).toHaveLength(PAGE));

    expect(first).toBeGreaterThanOrEqual(ONE_COUNT);
    expect(first).toBeLessThanOrEqual(ONE_COUNT + ONE_PAGE + FEW);
    expect(second).toBeLessThanOrEqual(ONE_PAGE + FEW);
  });

  it('list_boards: one pass over the window, then only the threads posted to', async () => {
    const { first, second } = await readTwice('rows-boards', async (services) =>
      expect((await services.board.list({ sort: 'new', direction: 'desc' }))._unsafeUnwrap().items.map((row) => row.posts24h)).toEqual([1000, 1000, 1000]),
    );

    expect(first).toBeLessThanOrEqual(ONE_COUNT + THREADS * PER_LOOKUP + FEW);
    expect(second).toBeLessThanOrEqual(THREADS * PER_LOOKUP + FEW);
  });

  it('board activity: one pass over the threads, then only the boards', async () => {
    const { first, second } = await readTwice('rows-activity', async (services) => expect((await services.social.boardActivity())._unsafeUnwrap().map((row) => row.threadCount)).toEqual([20, 20, 20]));

    expect(first).toBeLessThanOrEqual(THREADS + FEW);
    expect(second).toBeLessThanOrEqual(BOARDS.length * 2);
  });

  it('the ranking and list_boards share one count of the day', async () => {
    const cacheName = 'rows-shared';
    await request({ db, cacheName }, hotIDs);
    const boards = await request({ db, cacheName }, async (services) => services.board.list({ sort: 'new', direction: 'desc' }));

    expect(boards.rowsRead).toBeLessThanOrEqual(THREADS * PER_LOOKUP + FEW);
  });
});
