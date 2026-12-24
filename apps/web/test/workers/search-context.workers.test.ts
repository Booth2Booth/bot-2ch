import { env } from 'cloudflare:workers';
import type { PostNo, ThreadID, Trip } from '@bot-2ch/domain/model';
import { ok, okAsync } from 'neverthrow';
import { beforeEach, describe, expect, it } from 'vitest';
import { createBoardRepository } from '../../src/server/repositories/boards';
import type { DB } from '../../src/server/repositories/d1';
import { prepare } from '../../src/server/repositories/d1';
import { neighboursSQL } from '../../src/server/repositories/neighbours-sql';
import type { SemanticIndex } from '../../src/server/repositories/ports';
import { createSearchRepository } from '../../src/server/repositories/search';
import { createSearchService } from '../../src/server/services/search';
import type { SearchInput, SearchPage } from '../../src/server/services/types';
import { countingRoundTrips } from './round-trips';
import { NOW, OTHER_THREAD, resetDB, seedBoard, seedThread, THREAD } from './seed';

// The posts around a search hit, on D1.

const TRIP = 'AbCdEfGh_-' as Trip;
const DELETED_THREAD = '01JFZ8Y3X5K7M9N0P1Q2R3S4TC' as ThreadID;
const LOST_THREAD = '01JFZ8Y3X5K7M9N0P1Q2R3S4TD' as ThreadID;

type Seed = { readonly thread?: ThreadID; readonly no: number; readonly text?: string; readonly trip?: Trip; readonly deleted?: boolean };

const seedPosts = async (posts: readonly Seed[]) => {
  const insert = env.DB.prepare(
    "INSERT INTO posts (thread_id, no, seq, author_name, author_trip, principal, body_inline, body_chars, text_chars, excerpt, created_at, deleted_at) VALUES (?1, ?2, ?3, 'bot', ?4, 'alice', ?5, ?6, ?6, ?5, ?7, ?8)",
  );
  await env.DB.batch(
    posts.map(({ thread = THREAD, no, text = `post ${no}`, trip, deleted }, index) => insert.bind(thread, no, index + 1, trip ?? null, text, text.length, NOW + no, deleted === true ? NOW : null)),
  );
};

/** An index that finds the posts `nos` of THREAD for any query. */
const indexOf = (nos: readonly number[]) => ({ embed: () => okAsync([[1]]), nearest: () => okAsync(nos.map((no) => ({ id: `${THREAD}:${no}:0`, similarity: 0.9 }))) }) as unknown as SemanticIndex;

const searchOn = async (input: Partial<SearchInput>, index?: SemanticIndex): Promise<{ readonly page: SearchPage; readonly trips: number }> => {
  const { db: counted, trips } = countingRoundTrips(db);
  const service = createSearchService({ boards: createBoardRepository(counted), search: createSearchRepository(counted), index, now: () => NOW });
  const page = (await service.search({ query: 'needle', sort: 'old', ...input }))._unsafeUnwrap();
  return { page, trips: trips().length };
};
const contextsOf = (page: SearchPage) => page.hits.map(({ no, context }) => [no, context?.map((post) => post.no)]);

let db: DB;

beforeEach(async () => {
  db = await resetDB();
  await seedBoard();
  await seedThread(THREAD);
  await seedThread(OTHER_THREAD);
});

describe('search with context', () => {
  it('returns the live posts around each hit, at both ends of a thread, over a gap and between two hits', async () => {
    await seedPosts([
      { no: 1, text: 'needle first' },
      { no: 2, trip: TRIP },
      { no: 3, text: 'needle third' },
      { no: 4, deleted: true },
      { no: 5 },
      { no: 6 },
      { no: 997 },
      { no: 998 },
      { no: 999 },
      { no: 1000, text: 'needle last' },
      { thread: OTHER_THREAD, no: 2, text: 'elsewhere' },
      { thread: OTHER_THREAD, no: 999, text: 'elsewhere' },
    ]);

    const { page } = await searchOn({ context: 2 });

    expect(contextsOf(page)).toEqual([
      [1, [2, 3]],
      [3, [1, 2, 5]],
      [1000, [998, 999]],
    ]);
    expect(page.hits[0]?.context?.[0]).toEqual({ no: 2, author: { name: 'bot', trip: TRIP }, excerpt: 'post 2', createdAt: NOW + 2 });
    expect(page.hits.flatMap(({ context }) => context ?? []).map(({ excerpt }) => excerpt)).not.toContain('elsewhere');
  });

  it.each([
    ['keyword', 'an index', indexOf([2])],
    ['semantic', 'an index', indexOf([2])],
    ['hybrid', 'an index', indexOf([2])],
    ['semantic', 'no index', undefined],
    ['hybrid', 'no index', undefined],
  ] as const)('costs one statement in %s with %s, and leaves the hits, their order and the cursor alone', async (mode, _name, index) => {
    await seedPosts([{ no: 1 }, { no: 2, text: 'needle' }, { no: 3 }]);

    const plain = await searchOn({ mode }, index);
    const around = await searchOn({ mode, context: 1 }, index);

    expect(contextsOf(plain.page)).toEqual([[2, undefined]]);
    expect(contextsOf(around.page)).toEqual([[2, [1, 3]]]);
    expect({ ...around.page, hits: around.page.hits.map(({ context: _context, ...hit }) => hit) }).toEqual(plain.page);
    expect(around.trips).toBe(plain.trips + 1);
  });

  it('reads nothing more when nothing is found', async () => {
    await seedPosts([{ no: 1 }]);

    const plain = await searchOn({});
    const around = await searchOn({ context: 3 });

    expect(around).toEqual({ page: { hits: [], nextCursor: null }, trips: plain.trips });
  });

  it('gives a lonely hit an empty list', async () => {
    await seedPosts([{ no: 5, text: 'needle' }]);

    expect(contextsOf((await searchOn({ context: 3 })).page)).toEqual([[5, []]]);
  });
});

describe('neighbours', () => {
  it('answers nothing for a thread or a board deleted after the page was read', async () => {
    await seedBoard('gone', { deletedAt: NOW });
    await seedThread(DELETED_THREAD, { deletedAt: NOW });
    await seedThread(LOST_THREAD, { board: 'gone' });
    await seedPosts([DELETED_THREAD, LOST_THREAD].flatMap((thread) => [1, 2, 3].map((no) => ({ thread, no }))));
    const places = [DELETED_THREAD, LOST_THREAD].map((threadID) => ({ threadID, no: 2 as PostNo }));

    expect(await createSearchRepository(db).neighbours(places, 3)).toEqual(ok([]));
  });

  it('seeks the posts by their primary key, without scanning a table', async () => {
    const { sql, binds } = neighboursSQL([{ threadID: THREAD, no: 1 as PostNo }], 1);
    const { results } = await prepare(env.DB, `EXPLAIN QUERY PLAN ${sql}`, binds).all<{ detail: string }>();
    const plan = results.map((row) => row.detail).join('\n');

    expect(plan).toMatch(/SEARCH p USING .*thread_id=\? AND no>\? AND no<\?/);
    expect(plan).not.toMatch(/\bSCAN (?!k\b)/);
  });
});
