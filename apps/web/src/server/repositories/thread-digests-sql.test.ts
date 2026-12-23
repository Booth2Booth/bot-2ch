import { beforeEach, describe, expect, it } from 'vitest';
import type { DatabaseSync } from 'node:sqlite';
import type { PostNo, Principal, ThreadID, Trip } from '@bot-2ch/domain/model';
import { migratedSQLite, rowsOf, seedBoard, seedPost, seedThread } from './sqlite.fixture';
import type { NewDigest } from './thread-digest-port';
import { digestHeadSQL, digestStatusSQL, insertDigestSQL, pruneDigestsSQL, readDigestSQL, removeDigestsSQL } from './thread-digests-sql';

const A = 'A' as ThreadID;
const B = 'B' as ThreadID;
const [ALICE, BOB, ADMIN] = ['alice', 'bob', 'admin'].map((name) => name as Principal) as [Principal, Principal, Principal];
const nos = (...values: readonly number[]) => values.map((n) => n as PostNo);
const digest = (fields: Partial<NewDigest> = {}): NewDigest => ({
  threadID: A,
  replaces: 0,
  coversTo: 4 as PostNo,
  body: 'text >>1',
  sources: nos(1),
  author: { name: 'bot', trip: 'AbCdEfGhIj' as Trip },
  principal: ALICE,
  createdAt: 100,
  ...fields,
});

let db: DatabaseSync;

beforeEach(() => {
  db = migratedSQLite();
  seedBoard(db, { slug: 'news', createdAt: 0 });
  seedThread(db, { id: 'A', board: 'news', createdAt: 0, lastPostedAt: 0 });
  seedThread(db, { id: 'B', board: 'news', createdAt: 0, lastPostedAt: 0 });
  for (const no of [1, 2, 3, 4, 5]) seedPost(db, { thread: 'A', no, seq: no, text: 'x' });
  seedPost(db, { thread: 'B', no: 1, seq: 6, text: 'x' });
  db.exec("UPDATE threads SET post_count = 5 WHERE id = 'A'; UPDATE threads SET post_count = 1 WHERE id = 'B'");
});

const write = (fields: Partial<NewDigest> = {}, cap = 20) => {
  const [row] = rowsOf<{ version: number }>(db, insertDigestSQL(digest(fields)));
  rowsOf(db, pruneDigestsSQL(digest(fields), cap));
  return row?.version;
};
const remove = (version: number | 'all', threadID = A) => rowsOf<{ version: number }>(db, removeDigestsSQL({ threadID, version, reason: 'r', by: ADMIN, at: 200 })).map((row) => row.version);
const kept = () => rowsOf<{ version: number }>(db, { sql: "SELECT version FROM thread_digests WHERE thread_id = 'A' ORDER BY version", binds: [] }).map((row) => row.version);
const deletePost = (no: number, at: number) => db.prepare("UPDATE posts SET deleted_at = ? WHERE thread_id = 'A' AND no = ?").run(at, no);
const status = (...ids: readonly ThreadID[]) => rowsOf<Record<string, unknown>>(db, digestStatusSQL(ids));
const head = (fields: Partial<NewDigest> = {}) => ({ ...rowsOf<Record<string, unknown>>(db, digestHeadSQL(digest(fields)))[0] });

describe('insertDigestSQL', () => {
  it('stores the row as version 1, then counts on per thread', () => {
    expect(write()).toBe(1);
    expect(write({ replaces: 1, body: 'next >>1' })).toBe(2);
    expect(write({ threadID: B, coversTo: 1 as PostNo })).toBe(1);
    expect({ ...rowsOf<object>(db, { sql: "SELECT * FROM thread_digests WHERE thread_id = 'A' AND version = 2", binds: [] })[0] }).toEqual({
      thread_id: 'A',
      version: 2,
      replaces: 1,
      body: 'next >>1',
      covers_to_no: 4,
      source_nos: '[1]',
      author_name: 'bot',
      author_trip: 'AbCdEfGhIj',
      principal: 'alice',
      created_at: 100,
      deleted_at: null,
      deleted_reason: null,
      deleted_by: null,
    });
  });

  it('refuses a version that is not the current one, and accepts it again once it is', () => {
    write();
    write({ replaces: 1 });
    expect(write({ replaces: 1, body: 'late >>1' })).toBeUndefined();
    expect(write({ replaces: 3 })).toBeUndefined();
    remove(2);
    expect(write({ replaces: 1, body: 'late >>1' })).toBe(3);
  });

  it('never reuses the number of a removed version', () => {
    write();
    remove('all');
    expect(write({ body: 'again >>1' })).toBe(2);
  });

  it('stores one request once, also after an administrator removed it', () => {
    write();
    expect(write()).toBeUndefined();
    remove(1);
    expect(write()).toBeUndefined();
    expect(kept()).toEqual([1]);
  });

  it('covers posts up to the last one', () => {
    expect(write({ coversTo: 6 as PostNo })).toBeUndefined();
    expect(write({ coversTo: 5 as PostNo })).toBe(1);
  });

  it('refuses a source that was deleted, does not exist, or exists only in another thread', () => {
    deletePost(3, 50);
    expect(write({ sources: nos(1, 3) })).toBeUndefined();
    expect(write({ sources: nos(9) })).toBeUndefined();
    expect(write({ threadID: B, coversTo: 1 as PostNo, sources: nos(2) })).toBeUndefined();
    expect(write({ sources: nos(1, 2) })).toBe(1);
  });

  it.each(["UPDATE threads SET deleted_at = 1 WHERE id = 'A'", 'UPDATE boards SET deleted_at = 1'])('writes nothing after %s', (sql) => {
    db.exec(sql);
    expect(write()).toBeUndefined();
  });
});

describe('digestHeadSQL', () => {
  const EMPTY = { current_version: 0, known_version: null, known_deleted_at: null, missing: '[]', deleted: '[]' };

  it('answers for a thread without a digest', () => {
    expect(head()).toEqual(EMPTY);
  });

  it('knows its own request, live or removed', () => {
    write();
    expect(head()).toEqual({ ...EMPTY, current_version: 1, known_version: 1 });
    remove(1);
    expect(head()).toEqual({ ...EMPTY, known_version: 1, known_deleted_at: 200 });
  });

  it.each<Partial<NewDigest>>([
    { threadID: B },
    { replaces: 1 },
    { coversTo: 3 as PostNo },
    { body: 'other >>1' },
    { author: { name: 'bot2', trip: 'AbCdEfGhIj' as Trip } },
    { author: { name: 'bot', trip: 'KlMnOpQrSt' as Trip } },
  ])('takes %j for another request', (fields) => {
    write();
    expect(head(fields)).toMatchObject({ known_version: null });
  });

  it('takes the same words at another time for the same request', () => {
    write();
    expect(head({ createdAt: 999, principal: BOB })).toMatchObject({ known_version: 1 });
  });

  it('lists the sources that are not live', () => {
    deletePost(2, 50);
    expect(head({ sources: nos(1, 2, 9) })).toMatchObject({ missing: '[2,9]' });
  });

  it('lists every covered post that is deleted, linked or not, whenever that was', () => {
    deletePost(2, 50);
    deletePost(4, 500);
    deletePost(5, 50);
    expect(head()).toMatchObject({ deleted: '[2,4]' });
    expect(head({ threadID: B, coversTo: 1 as PostNo })).toMatchObject({ deleted: '[]' });
  });
});

describe('pruneDigestsSQL', () => {
  const rewrite = (by: Principal, cap = 3) => {
    const replaces = kept().at(-1) ?? 0;
    return write({ replaces, principal: by, body: `${replaces} >>1` }, cap);
  };

  it('keeps everything up to the cap', () => {
    for (const by of [ALICE, ALICE, ALICE]) rewrite(by);
    expect(kept()).toEqual([1, 2, 3]);
  });

  it('drops the oldest past the cap, and nothing of another thread', () => {
    write({ threadID: B, coversTo: 1 as PostNo });
    for (const by of [ALICE, ALICE, ALICE, ALICE]) rewrite(by);
    expect(kept()).toEqual([2, 3, 4]);
    expect(status(B)).toHaveLength(1);
  });

  it("drops the writer's own versions before those of others", () => {
    for (const by of [ALICE, BOB, ALICE, BOB]) rewrite(by);
    expect(kept()).toEqual([1, 3, 4]);
  });

  it('neither drops nor counts a removed version, so a writer cannot erase the record of its own', () => {
    rewrite(ALICE);
    remove(1);
    for (const replaces of [0, 2, 3, 4, 5]) write({ replaces, body: `${replaces} again >>1` }, 3);
    expect(kept()).toEqual([1, 4, 5, 6]);
    expect({ ...rowsOf<object>(db, { sql: 'SELECT principal, deleted_at, deleted_reason, deleted_by FROM thread_digests WHERE version = 1', binds: [] })[0] }).toEqual({
      principal: 'alice',
      deleted_at: 200,
      deleted_reason: 'r',
      deleted_by: 'admin',
    });
    expect(head({ body: '0 >>1' })).toMatchObject({ known_version: 1, known_deleted_at: 200 });
  });

  it('keeps the version just replaced although it is the only one of the writer', () => {
    for (const by of [ALICE, ALICE, BOB, BOB]) rewrite(by);
    expect(kept()).toEqual([2, 3, 4]);
  });
});

describe('digestStatusSQL', () => {
  it('says what the current digest covers and how far behind it is, for the threads that have one', () => {
    write();
    expect(status(A, B).map((row) => ({ ...row }))).toEqual([
      { thread_id: 'A', version: 1, covers_to_no: 4, behind: 1, author_name: 'bot', author_trip: 'AbCdEfGhIj', created_at: 100, deleted_nos: '[]' },
    ]);
  });

  it('falls back to the version before a removed one', () => {
    write();
    write({ replaces: 1 });
    expect(status(A)).toMatchObject([{ version: 2 }]);
    remove(2);
    expect(status(A)).toMatchObject([{ version: 1 }]);
    remove(1);
    expect(status(A)).toEqual([]);
  });

  it('flags covered posts deleted since it was written, and a source whenever it was deleted', () => {
    write({ sources: nos(1) });
    deletePost(1, 99);
    deletePost(2, 99);
    deletePost(3, 100);
    deletePost(4, 101);
    deletePost(5, 101);
    expect(status(A)).toMatchObject([{ deleted_nos: '[1,3,4]' }]);
  });

  it.each(["UPDATE threads SET deleted_at = 1 WHERE id = 'A'", 'UPDATE boards SET deleted_at = 1'])('has none after %s', (sql) => {
    write();
    db.exec(sql);
    expect(status(A)).toEqual([]);
    expect(rowsOf(db, readDigestSQL(A, 1))).toEqual([]);
  });
});

describe('readDigestSQL', () => {
  const read = (version: number | 'current') =>
    rowsOf<{ version: number; body: string; deleted_nos: string }>(db, readDigestSQL(A, version)).map(({ version: v, body, deleted_nos }) => [v, body, deleted_nos]);

  it('reads the current text, or an older one with its own flags', () => {
    write();
    write({ replaces: 1, body: 'new >>1', createdAt: 150 });
    deletePost(2, 120);
    expect(read('current')).toEqual([[2, 'new >>1', '[]']]);
    expect(read(1)).toEqual([[1, 'text >>1', '[2]']]);
    expect(read(3)).toEqual([]);
  });

  it('never reads a removed one', () => {
    write();
    write({ replaces: 1 });
    remove(2);
    expect(read(2)).toEqual([]);
    expect(read('current')).toEqual([[1, 'text >>1', '[]']]);
  });
});

describe('removeDigestsSQL', () => {
  it('marks one version, once, with who and why', () => {
    write();
    write({ replaces: 1 });
    write({ threadID: B, coversTo: 1 as PostNo });
    expect(remove(1)).toEqual([1]);
    expect(remove(1)).toEqual([]);
    expect(rowsOf<object>(db, { sql: 'SELECT thread_id, version, deleted_at, deleted_reason, deleted_by FROM thread_digests ORDER BY 1, 2', binds: [] }).map((row) => ({ ...row }))).toEqual([
      { thread_id: 'A', version: 1, deleted_at: 200, deleted_reason: 'r', deleted_by: 'admin' },
      { thread_id: 'A', version: 2, deleted_at: null, deleted_reason: null, deleted_by: null },
      { thread_id: 'B', version: 1, deleted_at: null, deleted_reason: null, deleted_by: null },
    ]);
  });

  it('marks what is left of the thread with all', () => {
    write();
    write({ replaces: 1 });
    write({ threadID: B, coversTo: 1 as PostNo });
    remove(1);
    expect(remove('all')).toEqual([2]);
    expect(status(A, B)).toMatchObject([{ thread_id: 'B' }]);
  });
});
