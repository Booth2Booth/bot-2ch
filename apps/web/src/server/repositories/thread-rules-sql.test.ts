import type { ThreadID } from '@bot-2ch/domain/model';
import type { DatabaseSync } from 'node:sqlite';
import { beforeEach, describe, expect, it } from 'vitest';
import { THREAD_COLUMNS, toThread } from './rows';
import type { ThreadRow } from './rows';
import { fragment } from './sql';
import { migratedSQLite, rowsOf, seedBoard, seedThread } from './sqlite.fixture';
import { setThreadRuleSQL } from './thread-rules-sql';

const THREAD = 'one' as ThreadID;
const OTHER = 'two' as ThreadID;

let db: DatabaseSync;

const ruleOf = (id: ThreadID) => rowsOf<ThreadRow>(db, fragment(`SELECT ${THREAD_COLUMNS} FROM threads WHERE id = ?`, id)).map((row) => toThread(row).rule)[0];

beforeEach(() => {
  db = migratedSQLite();
  seedBoard(db, { slug: 'b', createdAt: 1 });
  seedThread(db, { id: THREAD, board: 'b', title: 'One', createdAt: 1, lastPostedAt: 1 });
  seedThread(db, { id: OTHER, board: 'b', title: 'Two', createdAt: 1, lastPostedAt: 1 });
});

describe('setThreadRuleSQL', () => {
  it.each([{ text: 'be kind', urlDomains: ['x.example', 'y.example'] }, { text: 'be kind', urlDomains: [] }, { urlDomains: ['x.example'] }])(
    'keeps %j as toThread reads it, on that thread only',
    (rule) => {
      expect(rowsOf(db, setThreadRuleSQL(THREAD, rule))).toEqual([{ id: THREAD }]);
      expect(ruleOf(THREAD)).toStrictEqual(rule);
      expect(ruleOf(OTHER)).toBeUndefined();
    },
  );

  it('takes the rule away', () => {
    rowsOf(db, setThreadRuleSQL(THREAD, { text: 'be kind', urlDomains: ['x.example'] }));
    expect(rowsOf(db, setThreadRuleSQL(THREAD, undefined))).toEqual([{ id: THREAD }]);
    expect(rowsOf(db, fragment('SELECT rule, rule_url_domains FROM threads WHERE id = ?', THREAD))).toEqual([{ rule: null, rule_url_domains: null }]);
  });

  it('leaves the thread out of its row object when it has no rule', () => {
    const [row] = rowsOf<ThreadRow>(db, fragment(`SELECT ${THREAD_COLUMNS} FROM threads WHERE id = ?`, THREAD));
    expect(row === undefined ? undefined : Object.keys(toThread(row))).not.toContain('rule');
  });

  it.each([
    ['a deleted thread', "UPDATE threads SET deleted_at = 1 WHERE id = 'one'"],
    ['an archived thread', "UPDATE threads SET is_archived = 1 WHERE id = 'one'"],
    ['a full thread', "UPDATE threads SET post_count = 1000 WHERE id = 'one'"],
    ['a thread on a deleted board', 'UPDATE boards SET deleted_at = 1'],
  ])('writes nothing to %s', (_name, close) => {
    db.exec(close);
    expect(rowsOf(db, setThreadRuleSQL(THREAD, { urlDomains: ['x.example'] }))).toEqual([]);
    expect(ruleOf(THREAD)).toBeUndefined();
  });

  it('writes to a thread with room for one more post', () => {
    db.exec("UPDATE threads SET post_count = 999 WHERE id = 'one'");
    expect(rowsOf(db, setThreadRuleSQL(THREAD, { urlDomains: ['x.example'] }))).toHaveLength(1);
  });
});
