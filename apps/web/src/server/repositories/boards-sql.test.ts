import { beforeEach, describe, expect, it } from 'vitest';
import type { DatabaseSync } from 'node:sqlite';
import { listBoardsSQL } from './boards-sql';
import { migratedSQLite, rowsOf, seedBoard, seedPost, seedThread } from './sqlite.fixture';

let db: DatabaseSync;

beforeEach(() => {
  db = migratedSQLite();
  seedBoard(db, { slug: 'aa', createdAt: 1 });
  seedBoard(db, { slug: 'bb', createdAt: 2 });
  seedBoard(db, { slug: 'cc', createdAt: 2 });
  seedBoard(db, { slug: 'dd', createdAt: 9, deletedAt: 10 });
  // Activity comes from the threads (0005 triggers): aa 30, bb 10 (its creation), cc 20.
  seedThread(db, { id: 't1', board: 'aa', createdAt: 1, lastPostedAt: 30 });
  seedThread(db, { id: 't2', board: 'cc', createdAt: 2, lastPostedAt: 20 });
  seedThread(db, { id: 't3', board: 'bb', createdAt: 2, lastPostedAt: 10 });
});

const WINDOW = { since: 0, until: 1000 };
const slugs = (query: Omit<Parameters<typeof listBoardsSQL>[0], 'since' | 'until'>) => rowsOf<{ slug: string }>(db, listBoardsSQL({ ...WINDOW, ...query })).map((row) => row.slug);

describe('listBoardsSQL', () => {
  it.each([
    ['new', 'desc', ['cc', 'bb', 'aa']],
    ['new', 'asc', ['aa', 'bb', 'cc']],
    ['bump', 'desc', ['aa', 'cc', 'bb']],
    ['bump', 'asc', ['bb', 'cc', 'aa']],
  ] as const)('lists live boards %s %s', (sort, direction, expected) => {
    expect(slugs({ order: { sort, direction }, limit: 10 })).toEqual(expected);
  });

  it.each([
    ['new', 'desc', { at: 2, id: 'cc' }, ['bb', 'aa']],
    ['new', 'asc', { at: 2, id: 'bb' }, ['cc']],
    ['bump', 'desc', { at: 20, id: 'cc' }, ['bb']],
    ['bump', 'asc', { at: 20, id: 'cc' }, ['aa']],
  ] as const)('continues %s %s strictly after %j', (sort, direction, after, expected) => {
    expect(slugs({ order: { sort, direction }, after, limit: 10 })).toEqual(expected);
  });

  it('stops at the limit and returns the columns the board needs', () => {
    expect(rowsOf(db, listBoardsSQL({ ...WINDOW, order: { sort: 'new', direction: 'asc' }, limit: 1 }))).toEqual([
      { slug: 'aa', title: 'aa', description: '', createdAt: 1, lastPostedAt: 30, posts24h: 0 },
    ]);
  });

  it('counts the live posts of live threads in the window beside each board', () => {
    seedPost(db, { thread: 't1', no: 1, seq: 1, text: 'x', createdAt: 100 });
    seedPost(db, { thread: 't1', no: 2, seq: 2, text: 'x', createdAt: 100, deletedAt: 5 });
    seedPost(db, { thread: 't2', no: 1, seq: 3, text: 'x', createdAt: 100 });
    seedPost(db, { thread: 't2', no: 2, seq: 4, text: 'x', createdAt: 200 });

    const rows = rowsOf<{ slug: string; posts24h: number }>(db, listBoardsSQL({ ...WINDOW, order: { sort: 'new', direction: 'asc' }, limit: 10 }));

    expect(rows.map((row) => [row.slug, row.posts24h])).toEqual([
      ['aa', 1],
      ['bb', 0],
      ['cc', 2],
    ]);
  });

  it('counts both edges of the window and nothing outside it', () => {
    seedPost(db, { thread: 't1', no: 1, seq: 1, text: 'x', createdAt: 99 });
    seedPost(db, { thread: 't1', no: 2, seq: 2, text: 'x', createdAt: 100 });
    seedPost(db, { thread: 't1', no: 3, seq: 3, text: 'x', createdAt: 200 });
    seedPost(db, { thread: 't1', no: 4, seq: 4, text: 'x', createdAt: 201 });

    const [first] = rowsOf<{ posts24h: number }>(db, listBoardsSQL({ since: 100, until: 200, order: { sort: 'new', direction: 'asc' }, limit: 1 }));

    expect(first?.posts24h).toBe(2);
  });

  it('does not count a deleted thread', () => {
    seedThread(db, { id: 't4', board: 'aa', createdAt: 1, lastPostedAt: 1, deletedAt: 3 });
    seedPost(db, { thread: 't4', no: 1, seq: 1, text: 'x', createdAt: 100 });

    expect(rowsOf<{ posts24h: number }>(db, listBoardsSQL({ ...WINDOW, order: { sort: 'new', direction: 'asc' }, limit: 1 })).map((row) => row.posts24h)).toEqual([0]);
  });

  it('binds the window before the keyset position and the limit', () => {
    expect(listBoardsSQL({ since: 7, until: 8, order: { sort: 'new', direction: 'desc' }, after: { at: 2, id: 'cc' }, limit: 5 }).binds).toEqual([7, 8, 2, 'cc', 5]);
    expect(listBoardsSQL({ since: 7, until: 8, order: { sort: 'new', direction: 'desc' }, limit: 5 }).binds).toEqual([7, 8, 5]);
    expect(listBoardsSQL({ since: 7, until: 8, order: { sort: 'new', direction: 'desc' }, limit: 5 }).sql).toContain(
      'LEFT JOIN (SELECT t.board_slug, COUNT(*) AS n FROM posts p INDEXED BY posts_created_idx',
    );
  });
});
