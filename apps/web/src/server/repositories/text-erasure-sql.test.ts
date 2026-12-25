import type { ThreadID } from '@bot-2ch/domain/model';
import type { DatabaseSync } from 'node:sqlite';
import { beforeEach, describe, expect, it } from 'vitest';
import type { Fragment } from './sql';
import { fragment } from './sql';
import { migratedSQLite, rowsOf, seedBoard, seedPost, seedThread } from './sqlite.fixture';
import { dueDigestsSQL, duePostsSQL, dueThreadsSQL, eraseDigestSQL, erasePostSQL, eraseThreadSQL } from './text-erasure-sql';

const DUE = 1000;
const NOW = 5000;
const GONE = 'gone' as ThreadID;
const LIVE = 'live' as ThreadID;

const ERASED = { body_inline: '', body_r2_key: null, body_r2_bytes: null, search_text: null, excerpt: '', text_erased_at: NOW };

let db: DatabaseSync;

const run = (statements: readonly Fragment[]): number => statements.map(({ sql, binds }) => Number(db.prepare(sql).run(...binds).changes)).reduce((sum, changes) => sum + changes, 0);
const textOf = (seq: number) => rowsOf(db, fragment('SELECT body_inline, body_r2_key, body_r2_bytes, search_text, excerpt, text_erased_at FROM posts WHERE seq = ?', seq))[0];
const everything = () => ['threads', 'posts', 'thread_digests', 'thread_notes', 'thread_topics'].map((table) => rowsOf(db, fragment(`SELECT * FROM ${table}`)));
const planOf = ({ sql, binds }: Fragment): string =>
  rowsOf<{ readonly detail: string }>(db, fragment(`EXPLAIN QUERY PLAN ${sql}`, ...binds))
    .map(({ detail }) => detail)
    .join('\n');

const seedWords = (thread: string): void => {
  const digest = db.prepare(
    "INSERT INTO thread_digests (thread_id, version, replaces, body, covers_to_no, source_nos, author_name, author_trip, principal, created_at) VALUES (?, ?, 0, 'digest', 1, '[1]', 'a', 't', 'a', 1)",
  );
  digest.run(thread, 1);
  digest.run(thread, 2);
  db.prepare("INSERT INTO thread_notes (trip, thread_id, reason, revisit, updated_at) VALUES ('t', ?, 'why', 'when', 1)").run(thread);
  const topic = db.prepare("INSERT INTO thread_topics (thread_id, ask, start_no, started_at, ends_at, ended_at, created_by) VALUES (?, ?, 0, 1, 2, ?, 'admin')");
  topic.run(thread, 'ended ask', 2);
  topic.run(thread, 'open ask', null);
};

beforeEach(() => {
  db = migratedSQLite();
  seedBoard(db, { slug: 'b', createdAt: 1 });
  seedThread(db, { id: GONE, board: 'b', title: 'Gone', createdAt: 1, lastPostedAt: 1 });
  seedThread(db, { id: LIVE, board: 'b', title: 'Live', createdAt: 1, lastPostedAt: 1 });
  seedPost(db, { thread: GONE, no: 1, seq: 1, text: 'inline', searchText: 'words' });
  seedPost(db, { thread: GONE, no: 2, seq: 2, text: 'long', body: null });
  seedPost(db, { thread: LIVE, no: 1, seq: 3, text: 'stays' });
  seedPost(db, { thread: LIVE, no: 2, seq: 4, text: 'removed', searchText: 'words' });
  db.exec('UPDATE posts SET body_r2_bytes = 70000 WHERE seq = 2');
  seedWords(GONE);
  seedWords(LIVE);
  db.exec("UPDATE threads SET rule = 'be kind', rule_url_domains = 'x.co'");
  db.exec(`UPDATE threads SET deleted_at = ${DUE} WHERE id = 'gone'; UPDATE posts SET deleted_at = ${DUE} WHERE seq = 4`);
});

describe('the work lists', () => {
  const rows = (sql: Fragment) => rowsOf(db, sql);

  it('name what was deleted at or before the limit', () => {
    expect([rows(dueThreadsSQL(DUE, 10)), rows(dueThreadsSQL(DUE - 1, 10))]).toEqual([[{ id: GONE, deleted_at: DUE }], []]);
    expect([rows(duePostsSQL(DUE, 10)), rows(duePostsSQL(DUE - 1, 10))]).toEqual([[{ seq: 4, deleted_at: DUE }], []]);
  });

  it('give the oldest deletions first, up to the limit', () => {
    db.exec("UPDATE threads SET deleted_at = 7 WHERE id = 'live'; UPDATE posts SET deleted_at = 8 WHERE seq = 3");

    expect(rows(dueThreadsSQL(DUE, 1))).toEqual([{ id: LIVE, deleted_at: 7 }]);
    expect(rows(duePostsSQL(DUE, 1))).toEqual([{ seq: 3, deleted_at: 8 }]);
    expect(rows(duePostsSQL(DUE, 2))).toEqual([
      { seq: 3, deleted_at: 8 },
      { seq: 4, deleted_at: DUE },
    ]);
  });

  it('forget what was erased', () => {
    run([...eraseThreadSQL(GONE, DUE, NOW), erasePostSQL(4, DUE, NOW)]);

    expect([rows(dueThreadsSQL(DUE, 10)), rows(duePostsSQL(DUE, 10))]).toEqual([[], []]);
  });

  it('read only their own index, so an hour with nothing to erase costs nothing', () => {
    expect(planOf(dueThreadsSQL(DUE, 10))).toMatch(
      /^SEARCH threads USING INDEX threads_text_erasure_idx \(deleted_at>\? AND deleted_at<\?\)$|^SEARCH threads USING INDEX threads_text_erasure_idx \(deleted_at<\?\)$/u,
    );
    expect(planOf(duePostsSQL(DUE, 10))).toMatch(
      /^SEARCH posts USING INDEX posts_text_erasure_idx \(deleted_at>\? AND deleted_at<\?\)$|^SEARCH posts USING INDEX posts_text_erasure_idx \(deleted_at<\?\)$/u,
    );
  });
});

describe('eraseThreadSQL', () => {
  it('erases the title and every text of the thread, and keeps its rows', () => {
    run(eraseThreadSQL(GONE, DUE, NOW));

    expect(rowsOf(db, fragment('SELECT title, rule, rule_url_domains, text_erased_at FROM threads ORDER BY id'))).toEqual([
      { title: '', rule: null, rule_url_domains: null, text_erased_at: NOW },
      { title: 'Live', rule: 'be kind', rule_url_domains: 'x.co', text_erased_at: null },
    ]);
    expect([textOf(1), textOf(2)]).toEqual([ERASED, ERASED]);
    expect(rowsOf(db, fragment('SELECT no, seq, body_chars FROM posts WHERE thread_id = ? ORDER BY no', GONE))).toEqual([
      { no: 1, seq: 1, body_chars: 6 },
      { no: 2, seq: 2, body_chars: 4 },
    ]);
    expect(rowsOf(db, fragment('SELECT thread_id, version, body FROM thread_digests ORDER BY thread_id, version'))).toEqual([
      { thread_id: GONE, version: 1, body: '' },
      { thread_id: GONE, version: 2, body: '' },
      { thread_id: LIVE, version: 1, body: 'digest' },
      { thread_id: LIVE, version: 2, body: 'digest' },
    ]);
    expect(rowsOf(db, fragment('SELECT thread_id, reason, revisit FROM thread_notes ORDER BY thread_id'))).toEqual([
      { thread_id: GONE, reason: '', revisit: '' },
      { thread_id: LIVE, reason: 'why', revisit: 'when' },
    ]);
    expect(rowsOf(db, fragment('SELECT thread_id, ask FROM thread_topics ORDER BY thread_id, id'))).toEqual([
      { thread_id: GONE, ask: '' },
      { thread_id: GONE, ask: '' },
      { thread_id: LIVE, ask: 'ended ask' },
      { thread_id: LIVE, ask: 'open ask' },
    ]);
  });

  it('leaves the other thread alone', () => {
    const before = [textOf(3), textOf(4)];

    run(eraseThreadSQL(GONE, DUE, NOW));

    expect([textOf(3), textOf(4)]).toEqual(before);
  });

  it('keeps the time a post was erased before its thread', () => {
    run([fragment('UPDATE posts SET deleted_at = 5 WHERE seq = 1'), erasePostSQL(1, DUE, NOW - 1), ...eraseThreadSQL(GONE, DUE, NOW)]);

    expect([textOf(1), textOf(2)]).toEqual([{ ...ERASED, text_erased_at: NOW - 1 }, ERASED]);
  });

  it.each([
    ['put back since it was listed', 'UPDATE threads SET deleted_at = NULL', DUE],
    ['put back and deleted again', `UPDATE threads SET deleted_at = ${DUE + 1} WHERE id = 'gone'`, DUE],
    ['not due yet', 'SELECT 1', DUE - 1],
  ])('writes nothing for a thread %s', (_name, change, due) => {
    db.exec(change);
    const before = everything();

    expect(run(eraseThreadSQL(GONE, due, NOW))).toBe(0);
    expect(everything()).toEqual(before);
  });

  it.each([
    ['put back', 'NULL'],
    ['put back and deleted again', `${DUE + 1}`],
  ])('leaves the new posts of an erased thread that was %s', (_name, deletedAt) => {
    run(eraseThreadSQL(GONE, DUE, NOW));
    db.exec(`UPDATE threads SET deleted_at = ${deletedAt} WHERE id = 'gone'`);
    seedPost(db, { thread: GONE, no: 3, seq: 5, text: 'new words' });
    db.exec(
      "UPDATE thread_digests SET body = 'new' WHERE thread_id = 'gone' AND version = 2; UPDATE thread_notes SET reason = 'new' WHERE thread_id = 'gone'; UPDATE thread_topics SET ask = 'new' WHERE thread_id = 'gone'",
    );
    const before = everything();

    expect(run(eraseThreadSQL(GONE, DUE, NOW + 1))).toBe(0);
    expect(everything()).toEqual(before);
  });

  it('writes nothing the second time', () => {
    run(eraseThreadSQL(GONE, DUE, NOW));
    const once = everything();

    expect(run(eraseThreadSQL(GONE, DUE, NOW + 1))).toBe(0);
    expect(everything()).toEqual(once);
  });
});

describe('erasePostSQL', () => {
  it('erases the post alone', () => {
    const before = [textOf(1), textOf(2), textOf(3)];

    expect(run([erasePostSQL(4, DUE, NOW)])).toBe(1);

    expect(textOf(4)).toEqual(ERASED);
    expect([textOf(1), textOf(2), textOf(3)]).toEqual(before);
  });

  it.each([
    ['put back since it was listed', 'UPDATE posts SET deleted_at = NULL', DUE],
    ['put back and deleted again', `UPDATE posts SET deleted_at = ${DUE + 1} WHERE seq = 4`, DUE],
    ['not due yet', 'SELECT 1', DUE - 1],
    ['erased before', 'UPDATE posts SET text_erased_at = 1 WHERE seq = 4', DUE],
  ])('writes nothing for a post %s', (_name, change, due) => {
    db.exec(change);
    const before = everything();

    expect(run([erasePostSQL(4, due, NOW)])).toBe(0);
    expect(everything()).toEqual(before);
  });
});

describe('a digest version deleted on a live thread', () => {
  const digests = () => rowsOf(db, fragment('SELECT thread_id, version, body FROM thread_digests ORDER BY thread_id, version'));
  const due = (deletedBy: number, limit = 10) => rowsOf(db, dueDigestsSQL(deletedBy, limit));

  beforeEach(() => {
    db.exec(`UPDATE thread_digests SET deleted_at = ${DUE} WHERE thread_id = 'live' AND version = 1`);
  });

  it('is listed from the limit on, the oldest deletion first, until it is erased', () => {
    expect([due(DUE - 1), due(DUE)]).toEqual([[], [{ thread_id: LIVE, version: 1, deleted_at: DUE }]]);

    db.exec("UPDATE thread_digests SET deleted_at = 7 WHERE thread_id = 'live' AND version = 2");
    expect(due(DUE, 1)).toEqual([{ thread_id: LIVE, version: 2, deleted_at: 7 }]);

    run([eraseDigestSQL(LIVE, 1, DUE), eraseDigestSQL(LIVE, 2, DUE)]);
    expect(due(DUE)).toEqual([]);
  });

  it('is listed from its own index', () => {
    expect(planOf(dueDigestsSQL(DUE, 10))).toMatch(/^SEARCH thread_digests USING INDEX thread_digests_text_erasure_idx \(deleted_at/u);
    expect(planOf(dueDigestsSQL(DUE, 10))).not.toContain('TEMP B-TREE');
  });

  it('loses its text alone, once', () => {
    expect(run([eraseDigestSQL(LIVE, 1, DUE)])).toBe(1);
    expect(digests()).toEqual([
      { thread_id: GONE, version: 1, body: 'digest' },
      { thread_id: GONE, version: 2, body: 'digest' },
      { thread_id: LIVE, version: 1, body: '' },
      { thread_id: LIVE, version: 2, body: 'digest' },
    ]);
    expect(run([eraseDigestSQL(LIVE, 1, DUE)])).toBe(0);
  });

  it.each([
    ['put back since it was listed', 'UPDATE thread_digests SET deleted_at = NULL', DUE],
    ['put back and deleted again', `UPDATE thread_digests SET deleted_at = ${DUE + 1} WHERE version = 1`, DUE],
    ['not due yet', 'SELECT 1', DUE - 1],
  ])('keeps its text when it was %s', (_name, change, deletedBy) => {
    db.exec(change);
    const before = everything();

    expect(run([eraseDigestSQL(LIVE, 1, deletedBy)])).toBe(0);
    expect(everything()).toEqual(before);
  });
});
