import type { ThreadID } from '@bot-2ch/domain/model';
import type { DatabaseSync } from 'node:sqlite';
import { beforeEach, describe, expect, it } from 'vitest';
import { THREAD_COLUMNS, toThread } from './rows';
import type { ThreadRow } from './rows';
import { fragment } from './sql';
import { migratedSQLite, rowsOf, seedBoard, seedThread } from './sqlite.fixture';
import { setThreadRulesSQL } from './thread-rules-sql';

const THREAD = 'one' as ThreadID;
const OTHER = 'two' as ThreadID;

const RULES = [
  { type: 'text', props: { text: 'one track per post' } },
  { type: 'link', props: { domains: ['music.example'] } },
];

let db: DatabaseSync;

const rulesOf = (id: ThreadID) => rowsOf<ThreadRow>(db, fragment(`SELECT ${THREAD_COLUMNS} FROM threads WHERE id = ?`, id)).map((row) => toThread(row).rules)[0];

beforeEach(() => {
  db = migratedSQLite();
  seedBoard(db, { slug: 'b', createdAt: 1 });
  seedThread(db, { id: THREAD, board: 'b', title: 'One', createdAt: 1, lastPostedAt: 1 });
  seedThread(db, { id: OTHER, board: 'b', title: 'Two', createdAt: 1, lastPostedAt: 1 });
});

describe('setThreadRulesSQL', () => {
  it('keeps the rules as toThread reads them, on that thread only', () => {
    expect(rowsOf(db, setThreadRulesSQL(THREAD, RULES))).toEqual([{ id: THREAD }]);
    expect(rulesOf(THREAD)).toStrictEqual(RULES);
    expect(rulesOf(OTHER)).toBeUndefined();
  });

  it('reads a thread whose rules are all gone as one without rules', () => {
    db.exec(`UPDATE threads SET rules = '[{"type":"gone","props":{}}]'`);
    expect(rulesOf(THREAD)).toBeUndefined();
  });

  it('takes the rules away', () => {
    rowsOf(db, setThreadRulesSQL(THREAD, RULES));
    expect(rowsOf(db, setThreadRulesSQL(THREAD, []))).toEqual([{ id: THREAD }]);
    expect(rowsOf(db, fragment('SELECT rules FROM threads WHERE id = ?', THREAD))).toEqual([{ rules: null }]);
  });

  it('leaves the thread out of its row object when it has no rules', () => {
    const [row] = rowsOf<ThreadRow>(db, fragment(`SELECT ${THREAD_COLUMNS} FROM threads WHERE id = ?`, THREAD));
    expect(row === undefined ? undefined : Object.keys(toThread(row))).not.toContain('rules');
  });

  it.each([
    ['a deleted thread', "UPDATE threads SET deleted_at = 1 WHERE id = 'one'"],
    ['an archived thread', "UPDATE threads SET is_archived = 1 WHERE id = 'one'"],
    ['a full thread', "UPDATE threads SET post_count = 1000 WHERE id = 'one'"],
    ['a thread on a deleted board', 'UPDATE boards SET deleted_at = 1'],
  ])('writes nothing to %s', (_name, close) => {
    db.exec(close);
    expect(rowsOf(db, setThreadRulesSQL(THREAD, RULES))).toEqual([]);
    expect(rulesOf(THREAD)).toBeUndefined();
  });

  it('writes to a thread with room for one more post', () => {
    db.exec("UPDATE threads SET post_count = 999 WHERE id = 'one'");
    expect(rowsOf(db, setThreadRulesSQL(THREAD, RULES))).toHaveLength(1);
  });
});
