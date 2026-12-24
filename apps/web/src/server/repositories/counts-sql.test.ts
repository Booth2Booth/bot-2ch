import type { DatabaseSync } from 'node:sqlite';
import { beforeEach, describe, expect, it } from 'vitest';
import { countedThreads, postsPerThreadSQL, THREADS_PER_BOARD_SQL } from './counts-sql';
import { fragment } from './sql';
import { migratedSQLite, rowsOf, seedBoard, seedPost, seedThread } from './sqlite.fixture';

let db: DatabaseSync;

beforeEach(() => {
  db = migratedSQLite();
  seedBoard(db, { slug: 'aa', createdAt: 1 });
  seedBoard(db, { slug: 'bb', createdAt: 2 });
  seedThread(db, { id: 't1', board: 'aa', createdAt: 1, lastPostedAt: 1 });
  seedThread(db, { id: 't2', board: 'aa', createdAt: 1, lastPostedAt: 1 });
});

describe('postsPerThreadSQL', () => {
  it('counts both edges of the window and nothing outside it, with the latest post inside', () => {
    [99, 100, 150, 200, 201].forEach((createdAt, index) => seedPost(db, { thread: 't1', no: index + 1, seq: index + 1, text: 'x', createdAt }));

    expect(rowsOf(db, postsPerThreadSQL(100, 200))).toEqual([{ id: 't1', count: 3, lastPostedAt: 200 }]);
  });

  it('leaves out deleted posts, and a thread that has only those', () => {
    seedPost(db, { thread: 't1', no: 1, seq: 1, text: 'x', createdAt: 100 });
    seedPost(db, { thread: 't1', no: 2, seq: 2, text: 'x', createdAt: 150, deletedAt: 5 });
    seedPost(db, { thread: 't2', no: 1, seq: 3, text: 'x', createdAt: 100, deletedAt: 5 });

    expect(rowsOf(db, postsPerThreadSQL(100, 200))).toEqual([{ id: 't1', count: 1, lastPostedAt: 100 }]);
  });
});

describe('THREADS_PER_BOARD_SQL', () => {
  it('counts the live threads of each board that has one', () => {
    seedThread(db, { id: 't3', board: 'aa', createdAt: 1, lastPostedAt: 1, deletedAt: 3 });
    seedThread(db, { id: 't4', board: 'bb', createdAt: 1, lastPostedAt: 1, deletedAt: 3 });

    expect(rowsOf(db, fragment(THREADS_PER_BOARD_SQL))).toEqual([{ slug: 'aa', threads: 2 }]);
  });
});

describe('countedThreads', () => {
  it('gives the counts back as rows, the numbers as numbers', () => {
    const { sql, binds } = countedThreads([
      { id: 'a', count: 2, lastPostedAt: 7 },
      { id: 'b', count: 1, lastPostedAt: 9 },
    ]);

    expect(rowsOf(db, fragment(`WITH ${sql} SELECT id, n, last, typeof(n) AS type FROM counted`, ...binds))).toEqual([
      { id: 'a', n: 2, last: 7, type: 'integer' },
      { id: 'b', n: 1, last: 9, type: 'integer' },
    ]);
  });
});
