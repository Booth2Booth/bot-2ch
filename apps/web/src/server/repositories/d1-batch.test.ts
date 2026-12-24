import { describe, expect, it } from 'vitest';
import { bodyRewriteSQL } from './body-rewrite-sql';
import { trigramsOf } from './full-text-sql';
import { migratedSQLite, rowsOf, seedBoard, seedPost, seedThread } from './sqlite.fixture';
import { fragment } from './sql';
import { toBatches, toD1Statement } from './d1-batch';

describe('toD1Statement', () => {
  it('keeps strings as params and writes numbers and NULL into the SQL', () => {
    expect(toD1Statement(fragment('SET a = ?, b = ?, c = ? WHERE d = ?', "it's ?", null, 0, 'x'))).toEqual({ sql: 'SET a = ?, b = NULL, c = 0 WHERE d = ?', params: ["it's ?", 'x'] });
  });

  it('leaves a statement without placeholders as it is', () => {
    expect(toD1Statement(fragment('SELECT 1'))).toEqual({ sql: 'SELECT 1', params: [] });
  });

  it('gives statements that rewrite a post and its index', () => {
    const db = migratedSQLite();
    seedBoard(db, { slug: 'b1', createdAt: 1 });
    seedThread(db, { id: 't1', board: 'b1', createdAt: 1, lastPostedAt: 1 });
    seedPost(db, { thread: 't1', no: 1, seq: 1, text: 'before' });
    const statements = bodyRewriteSQL({ seq: 1, body: 'after?', bodyChars: 6, textChars: 6, searchText: null, excerpt: 'after?' }).map(toD1Statement);
    for (const { sql, params } of statements) db.prepare(sql).run(...params);
    expect(rowsOf(db, fragment('SELECT body_inline, search_text FROM posts'))).toEqual([{ body_inline: 'after?', search_text: null }]);
    expect(rowsOf(db, fragment('SELECT rowid FROM posts_fts WHERE posts_fts MATCH ?', trigramsOf('after')))).toEqual([{ rowid: 1 }]);
  });
});

describe('toBatches', () => {
  it('fills a batch up to the limit and never splits a group', () => {
    const groups = [['a', 'b'], ['c'], ['d', 'e']];
    expect(toBatches(groups, JSON.stringify(['a', 'b', 'c']).length)).toEqual([
      ['a', 'b', 'c'],
      ['d', 'e'],
    ]);
    expect(toBatches(groups, JSON.stringify(['a', 'b', 'c']).length - 1)).toEqual([['a', 'b'], ['c'], ['d', 'e']]);
  });

  it('counts bytes, not characters', () => {
    expect(toBatches([['あ'], ['い']], 10)).toEqual([['あ'], ['い']]);
  });

  it('gives a group over the limit its own batch, and nothing for no groups', () => {
    expect(toBatches([['long text'], ['b']], 5)).toEqual([['long text'], ['b']]);
    expect(toBatches([], 5)).toEqual([]);
  });
});
