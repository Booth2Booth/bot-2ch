import type { BoardSlug } from '@bot-2ch/domain/model';
import type { DatabaseSync } from 'node:sqlite';
import { beforeEach, describe, expect, it } from 'vitest';
import { archivableBodiesSQL, switchBodySQL } from './body-archive-sql';
import type { Fragment } from './sql';
import { fragment } from './sql';
import { migratedSQLite, rowsOf, seedBoard, seedPost, seedThread } from './sqlite.fixture';

const MEMORY = 'agent-memory' as BoardSlug;
const DUE = 100;
const LONG = `${'あ'.repeat(280)}needle in the tail`;
const EXCERPT = 'あ'.repeat(280);
const KEY = 'bodies/NEW';

let db: DatabaseSync;

const post = (thread: string, seq: number, more: { readonly text?: string; readonly body?: null; readonly searchText?: string; readonly createdAt?: number } = {}): void => {
  seedPost(db, { thread, no: seq, seq, text: LONG, ...more });
  db.prepare('UPDATE posts SET excerpt = substr(excerpt, 1, 280) WHERE seq = ?').run(seq);
};
const listed = (limit = 10) => rowsOf<{ readonly seq: number }>(db, archivableBodiesSQL(MEMORY, DUE, limit)).map(({ seq }) => seq);
const run = (statements: readonly Fragment[]): void => {
  for (const { sql, binds } of statements) db.prepare(sql).run(...binds);
};
const switchTo = (seq: number, text = LONG): void => run(switchBodySQL({ seq, text, key: KEY, bytes: 858 }));
const rowOf = (seq: number) => rowsOf(db, fragment('SELECT body_inline, body_r2_key, body_r2_bytes, search_text, excerpt, body_chars FROM posts WHERE seq = ?', seq))[0];
const found = (words: string) => rowsOf<{ readonly rowid: number }>(db, fragment('SELECT rowid FROM posts_fts WHERE posts_fts MATCH ?', words)).map(({ rowid }) => rowid);

beforeEach(() => {
  db = migratedSQLite();
  for (const slug of [MEMORY, 'news']) seedBoard(db, { slug, createdAt: 1 });
  seedThread(db, { id: 'm', board: MEMORY, createdAt: 1, lastPostedAt: 1 });
  seedThread(db, { id: 'n', board: 'news', createdAt: 1, lastPostedAt: 1 });
  post('m', 1);
});

describe('archivableBodiesSQL', () => {
  it('gives what the switch needs', () => {
    expect(rowsOf(db, archivableBodiesSQL(MEMORY, DUE, 10))).toEqual([{ seq: 1, text: LONG, created_at: DUE, body_chars: LONG.length }]);
  });

  it('leaves the other boards, newer posts, short bodies and bodies in R2', () => {
    post('n', 2);
    post('m', 3, { createdAt: DUE + 1 });
    post('m', 4, { text: EXCERPT });
    post('m', 5, { text: `${EXCERPT}い` });
    post('m', 6, { body: null });

    expect(listed()).toEqual([1, 5]);
  });

  it.each([
    ['post', 'UPDATE posts SET deleted_at = 1 WHERE seq = 1'],
    ['thread', "UPDATE threads SET deleted_at = 1 WHERE id = 'm'"],
    ['board', "UPDATE boards SET deleted_at = 1 WHERE slug = 'agent-memory'"],
  ])('leaves what a deleted %s holds', (_what, sql) => {
    db.exec(sql);

    expect(listed()).toEqual([]);
  });

  it('stops at the limit', () => {
    post('m', 2);

    expect(listed(1)).toEqual([1]);
  });

  it('reads the threads of the board and its own index only', () => {
    const { sql, binds } = archivableBodiesSQL(MEMORY, DUE, 10);
    const plan = rowsOf<{ readonly detail: string }>(db, fragment(`EXPLAIN QUERY PLAN ${sql}`, ...binds)).map(({ detail }) => detail);

    expect(plan).toEqual([
      expect.stringMatching(/^SEARCH b USING .*\(slug=\?\)$/u),
      expect.stringMatching(/^SEARCH t USING INDEX threads_board_\w+ \(board_slug=\?\)$/u),
      'SEARCH p USING INDEX posts_archivable_idx (thread_id=? AND created_at<?)',
    ]);
  });
});

describe('switchBodySQL', () => {
  it('points the row at the object, and leaves the excerpt to the search', () => {
    post('m', 2, { searchText: 'words' });
    expect([found('nee'), found('wor')]).toEqual([[1], [2]]);

    switchTo(1);
    switchTo(2);

    expect(rowOf(1)).toEqual({ body_inline: null, body_r2_key: KEY, body_r2_bytes: 858, search_text: null, excerpt: EXCERPT, body_chars: LONG.length });
    expect(rowOf(2)).toEqual(rowOf(1));
    expect([found('nee'), found('wor'), found('あああ')]).toEqual([[], [], [1, 2]]);
    expect(listed()).toEqual([]);
  });

  it('touches no other post', () => {
    post('m', 2);
    const before = rowOf(2);

    switchTo(1);

    expect([rowOf(2), found('nee')]).toEqual([before, [2]]);
  });

  it.each([
    ['the body was rewritten', "UPDATE posts SET body_inline = 'shorter' WHERE seq = 1"],
    ['the body moved already', "UPDATE posts SET body_inline = NULL, body_r2_key = 'bodies/OLD' WHERE seq = 1"],
    ['the post was deleted', 'UPDATE posts SET deleted_at = 1 WHERE seq = 1'],
    ['the thread was deleted', "UPDATE threads SET deleted_at = 1 WHERE id = 'm'"],
    ['the board was deleted', "UPDATE boards SET deleted_at = 1 WHERE slug = 'agent-memory'"],
  ])('writes nothing when %s since the list', (_what, sql) => {
    db.exec(sql);
    const before = [rowOf(1), found('nee'), found('あああ')];

    switchTo(1);

    expect([rowOf(1), found('nee'), found('あああ')]).toEqual(before);
  });
});
