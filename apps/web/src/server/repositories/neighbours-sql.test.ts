import type { DatabaseSync } from 'node:sqlite';
import type { PostNo, ThreadID } from '@bot-2ch/domain/model';
import { beforeEach, describe, expect, it } from 'vitest';
import { neighboursSQL } from './neighbours-sql';
import { migratedSQLite, rowsOf, seedBoard, seedPost, seedThread } from './sqlite.fixture';

type Row = { readonly hit: number; readonly no: number; readonly author_name: string; readonly author_trip: string | null; readonly excerpt: string; readonly created_at: number };

let db: DatabaseSync;

const place = (thread: string, no: number) => ({ threadID: thread as ThreadID, no: no as PostNo });
const around = (places: readonly (readonly [string, number])[], reach: number): readonly Row[] =>
  rowsOf<Row>(
    db,
    neighboursSQL(
      places.map(([thread, no]) => place(thread, no)),
      reach,
    ),
  );
const near = (places: readonly (readonly [string, number])[], reach: number) => around(places, reach).map(({ hit, excerpt }) => [hit, excerpt]);

/** T holds 1-7 without the deleted 4, and 997-1000; U has the same numbers 1-3. D is a deleted thread, G is on a deleted board. */
beforeEach(() => {
  db = migratedSQLite();
  seedBoard(db, { slug: 'news', createdAt: 0 });
  seedBoard(db, { slug: 'gone', createdAt: 0, deletedAt: 1 });
  seedThread(db, { id: 'T', board: 'news', createdAt: 0, lastPostedAt: 0 });
  seedThread(db, { id: 'U', board: 'news', createdAt: 0, lastPostedAt: 0 });
  seedThread(db, { id: 'D', board: 'news', createdAt: 0, lastPostedAt: 0, deletedAt: 1 });
  seedThread(db, { id: 'G', board: 'gone', createdAt: 0, lastPostedAt: 0 });
  const posts = [...[1, 2, 3, 4, 5, 6, 7, 997, 998, 999, 1000].map((no) => ['T', no] as const), ...['U', 'D', 'G'].flatMap((thread) => [1, 2, 3].map((no) => [thread, no] as const))];
  for (const [index, [thread, no]] of posts.entries()) {
    seedPost(db, { thread, no, seq: index + 1, text: `${thread}${no}`, createdAt: no * 10, ...(thread === 'T' && no === 4 ? { deletedAt: 1 } : {}) });
  }
});

describe('neighboursSQL', () => {
  it.each([
    [1, ['T5', 'T7']],
    [2, ['T5', 'T7']],
    [3, ['T3', 'T5', 'T7']],
  ])('reads %i numbers each way, without the hit, and does not fill the gap of a deleted post', (reach, expected) => {
    expect(near([['T', 6]], reach)).toEqual(expected.map((excerpt) => [0, excerpt]));
  });

  it('stops at both ends of a thread', () => {
    expect(near([['T', 1]], 2)).toEqual([
      [0, 'T2'],
      [0, 'T3'],
    ]);
    expect(near([['T', 1000]], 2)).toEqual([
      [0, 'T998'],
      [0, 'T999'],
    ]);
  });

  it('gives a post between two hits to both, and a hit next to another as its neighbour', () => {
    expect(
      near(
        [
          ['T', 3],
          ['T', 1],
          ['T', 2],
        ],
        1,
      ),
    ).toEqual([
      [0, 'T2'],
      [1, 'T2'],
      [2, 'T1'],
      [2, 'T3'],
    ]);
  });

  it('stays in the thread of each hit', () => {
    expect(
      near(
        [
          ['U', 2],
          ['T', 2],
        ],
        1,
      ),
    ).toEqual([
      [0, 'U1'],
      [0, 'U3'],
      [1, 'T1'],
      [1, 'T3'],
    ]);
  });

  it('shows nothing of a deleted thread or board', () => {
    expect(
      near(
        [
          ['D', 2],
          ['G', 2],
        ],
        3,
      ),
    ).toEqual([]);
  });

  it('returns the author, the excerpt and the time', () => {
    seedPost(db, { thread: 'U', no: 4, seq: 90, text: 'last', name: 'bot', trip: 'AbCdEfGh_-', createdAt: 77 });

    expect(around([['U', 5]], 1)).toEqual([{ hit: 0, no: 4, author_name: 'bot', author_trip: 'AbCdEfGh_-', excerpt: 'last', created_at: 77 }]);
  });

  it('binds the posts as one JSON value, however many there are', () => {
    expect(neighboursSQL([place('T', 1), place('U', 9)], 2).binds).toEqual(['[["T",1,-1,3],["U",9,7,11]]']);
  });

  it('seeks the posts by their primary key, without scanning a table', () => {
    const { sql, binds } = neighboursSQL([place('T', 1)], 1);
    const plan = (db.prepare(`EXPLAIN QUERY PLAN ${sql}`).all(...binds) as { detail: string }[]).map((row) => row.detail).join('\n');

    expect(plan).toMatch(/SEARCH p USING .*thread_id=\? AND no>\? AND no<\?/);
    expect(plan).not.toMatch(/\bSCAN (?!k\b)/);
  });
});
