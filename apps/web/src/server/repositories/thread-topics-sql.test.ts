import type { EpochMillis, Principal, ThreadID, Trip } from '@bot-2ch/domain/model';
import type { TopicID } from '@bot-2ch/domain/thread-topic';
import type { DatabaseSync } from 'node:sqlite';
import { beforeEach, describe, expect, it } from 'vitest';
import type { NewTopic } from './ports';
import type { Fragment } from './sql';
import { fragment } from './sql';
import { migratedSQLite, rowsOf, seedBoard, seedPost, seedThread } from './sqlite.fixture';
import { activeTopicsSQL, endTopicSQL, setTopicSQL } from './thread-topics-sql';

const ADMIN = 'root' as Principal;
const TRIP = 'AbCdEfGhIj' as Trip;
const NOW: EpochMillis = 1000;
const ENDS: EpochMillis = 5000;

let db: DatabaseSync;

const thread = (id: string): ThreadID => id as ThreadID;
const topic = (id: string, fields: Partial<NewTopic> = {}): NewTopic => ({ threadID: thread(id), ask: 'tell us', endsAt: ENDS, ...fields });

/** The batch as D1 runs it; the second statement's rows. */
const batch = ([first, second]: readonly [Fragment, Fragment]) => {
  db.prepare(first.sql).run(...first.binds);
  return rowsOf<Record<string, unknown>>(db, second);
};
const set = (id: string, fields: Partial<NewTopic> = {}, now = NOW) => batch(setTopicSQL(topic(id, fields), ADMIN, now));
const end = (id: number, now = NOW) => batch(endTopicSQL(id as TopicID, ADMIN, now));
const active = (trip: Trip | null = null, now = NOW) => rowsOf<Record<string, unknown>>(db, activeTopicsSQL(now, trip));
const activeThreads = () => active().map((row) => row['threadID']);
const stored = () => rowsOf(db, fragment('SELECT thread_id, ask, ended_at, end_reason, ended_by FROM thread_topics ORDER BY id'));

beforeEach(() => {
  db = migratedSQLite();
  seedBoard(db, { slug: 'b', createdAt: 1 });
  seedBoard(db, { slug: 'gone', createdAt: 1, deletedAt: 2 });
  for (const id of ['a', 'c', 'd', 'e']) seedThread(db, { id, board: 'b', title: `title ${id}`, createdAt: 1, lastPostedAt: 1 });
  seedThread(db, { id: 'buried', board: 'gone', createdAt: 1, lastPostedAt: 1 });
});

describe('activeTopicsSQL', () => {
  it('reads each topic with its thread, the newest first', () => {
    set('a');
    set('c', { endsAt: 4000 }, NOW + 1);

    expect(active(null, NOW + 1)).toEqual([
      { id: 2, threadID: 'c', board: 'b', title: 'title c', ask: 'tell us', startedAt: NOW + 1, endsAt: 4000, postCount: 0, joined: null },
      { id: 1, threadID: 'a', board: 'b', title: 'title a', ask: 'tell us', startedAt: NOW, endsAt: ENDS, postCount: 0, joined: null },
    ]);
  });

  it.each([
    ['its deadline has come', `UPDATE thread_topics SET ends_at = ${NOW}`],
    ['it has ended', 'UPDATE thread_topics SET ended_at = 3'],
    ['its thread has 1000 posts', 'UPDATE threads SET post_count = 1000'],
    ['its thread is archived', 'UPDATE threads SET is_archived = 1'],
    ['its thread is deleted', 'UPDATE threads SET deleted_at = 3'],
    ['its board is deleted', 'UPDATE boards SET deleted_at = 3'],
  ])('leaves a topic out once %s', (_name, change) => {
    set('a');
    db.exec(change);

    expect(active()).toEqual([]);
  });

  it.each([
    ['only before the topic began', 2, null, 0],
    ['after it', 3, null, 1],
    ['after it, in a post since deleted', 3, 4, 0],
  ])('says whether the trip posted: %s', (_name, no, deletedAt, joined) => {
    db.exec("UPDATE threads SET post_count = 2 WHERE id = 'a'");
    set('a');
    seedPost(db, { thread: 'a', no, seq: no, text: 'x', trip: TRIP, ...(deletedAt === null ? {} : { deletedAt }) });

    expect(active(TRIP).map((row) => row['joined'])).toEqual([joined]);
  });

  it('walks the deadlines, and the posts of the thread from where the topic began', () => {
    const { sql, binds } = activeTopicsSQL(NOW, TRIP);
    const plan = rowsOf<{ readonly detail: string }>(db, fragment(`EXPLAIN QUERY PLAN ${sql}`, ...binds)).map(({ detail }) => detail);

    expect(plan).toContain('SEARCH o USING INDEX thread_topics_deadline_idx (ends_at>?)');
    expect(plan).toContain('SEARCH p USING INDEX sqlite_autoindex_posts_1 (thread_id=? AND no>?)');
  });
});

describe('setTopicSQL', () => {
  it('returns the id of the row it wrote', () => {
    expect(set('a')).toEqual([{ id: 1 }]);
  });

  it('closes the thread row that is still in time as replaced', () => {
    set('a');
    set('a', { ask: 'more' }, 2000);

    expect(stored()).toEqual([
      { thread_id: 'a', ask: 'tell us', ended_at: 2000, end_reason: 'replaced', ended_by: ADMIN },
      { thread_id: 'a', ask: 'more', ended_at: null, end_reason: null, ended_by: null },
    ]);
  });

  it('closes a row past its deadline as expired then, by nobody', () => {
    set('a');
    set('a', { ask: 'more', endsAt: 9000 }, ENDS);

    expect(stored()[0]).toEqual({ thread_id: 'a', ask: 'tell us', ended_at: ENDS, end_reason: 'expired', ended_by: null });
  });

  it.each([
    ['that is full', "UPDATE threads SET post_count = 1000 WHERE id = 'a'"],
    ['that is archived', "UPDATE threads SET is_archived = 1 WHERE id = 'a'"],
    ['that is deleted', "UPDATE threads SET deleted_at = 3 WHERE id = 'a'"],
    ['of a deleted board', "UPDATE threads SET board_slug = 'gone' WHERE id = 'a'"],
  ])('writes nothing to a thread %s', (_name, change) => {
    set('a');
    db.exec(change);
    const before = stored();

    expect(set('a', { ask: 'more' })).toEqual([]);
    expect(stored()).toEqual(before);
  });

  it('writes nothing for a 4th thread, and replaces one of the 3', () => {
    for (const id of ['a', 'c', 'd']) set(id);
    const before = stored();

    expect(set('e')).toEqual([]);
    expect(stored()).toEqual(before);
    expect(set('a', { ask: 'more' })).toEqual([{ id: 4 }]);
    expect(activeThreads()).toHaveLength(3);
  });

  it('does not count a topic that is not active', () => {
    for (const id of ['a', 'c', 'd']) set(id);
    db.exec("UPDATE threads SET is_archived = 1 WHERE id = 'a'");

    expect(set('e')).toEqual([{ id: 4 }]);
  });
});

describe('endTopicSQL', () => {
  it('stops the named topic alone', () => {
    set('a');
    set('c');

    expect(end(1, 2000)).toEqual([{ found: 1 }]);
    expect(stored()).toEqual([
      { thread_id: 'a', ask: 'tell us', ended_at: 2000, end_reason: 'stopped', ended_by: ADMIN },
      { thread_id: 'c', ask: 'tell us', ended_at: null, end_reason: null, ended_by: null },
    ]);
  });

  it.each([
    ['has ended', "UPDATE thread_topics SET ended_at = 3, end_reason = 'replaced'"],
    ['is past its deadline', `UPDATE thread_topics SET ends_at = ${NOW}`],
    ['is on a full thread', 'UPDATE threads SET post_count = 1000'],
    ['is on a deleted board', 'UPDATE boards SET deleted_at = 3'],
  ])('finds a topic that %s and leaves it', (_name, change) => {
    set('a');
    db.exec(change);
    const before = stored();

    expect(end(1)).toEqual([{ found: 1 }]);
    expect(stored()).toEqual(before);
  });

  it('finds nothing for an id no topic has', () => {
    expect(end(9)).toEqual([]);
  });
});
