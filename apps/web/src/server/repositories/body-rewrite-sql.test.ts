import type { DatabaseSync } from 'node:sqlite';
import { describe, expect, it } from 'vitest';
import { bodyRewriteSQL, type BodyRewrite } from './body-rewrite-sql';
import { trigramsOf } from './full-text-sql';
import { migratedSQLite, rowsOf, seedBoard, seedPost, seedThread } from './sqlite.fixture';
import { fragment } from './sql';

const rewrite: BodyRewrite = { seq: 1, body: 'short answer', bodyChars: 12, textChars: 11, searchText: null, excerpt: 'short' };

const run = (db: DatabaseSync, next: BodyRewrite): void => {
  for (const { sql, binds } of bodyRewriteSQL(next)) db.prepare(sql).run(...binds);
};

const hits = (db: DatabaseSync, words: string): readonly number[] =>
  rowsOf<{ rowid: number }>(db, fragment('SELECT rowid FROM posts_fts WHERE posts_fts MATCH ? ORDER BY rowid', trigramsOf(words))).map(({ rowid }) => rowid);

type Deleted = { readonly board?: number; readonly thread?: number; readonly post?: number };

const seeded = ({ board, thread, post }: Deleted = {}): DatabaseSync => {
  const db = migratedSQLite();
  seedBoard(db, { slug: 'b1', createdAt: 1, ...(board === undefined ? {} : { deletedAt: board }) });
  seedThread(db, { id: 't1', board: 'b1', createdAt: 1, lastPostedAt: 1, ...(thread === undefined ? {} : { deletedAt: thread }) });
  seedPost(db, { thread: 't1', no: 1, seq: 1, text: 'answer', body: 'answer with commands', searchText: 'answer [ui: commands]', ...(post === undefined ? {} : { deletedAt: post }) });
  seedPost(db, { thread: 't1', no: 2, seq: 2, text: 'answer with commands' });
  return db;
};

describe('bodyRewriteSQL', () => {
  it('replaces the body and every column derived from it, of that post only', () => {
    const db = seeded();
    run(db, rewrite);
    expect(rowsOf(db, fragment('SELECT seq, body_inline, body_chars, text_chars, search_text, excerpt FROM posts ORDER BY seq'))).toEqual([
      { seq: 1, body_inline: 'short answer', body_chars: 12, text_chars: 11, search_text: null, excerpt: 'short' },
      { seq: 2, body_inline: 'answer with commands', body_chars: 20, text_chars: 20, search_text: null, excerpt: 'answer with commands' },
    ]);
  });

  it('finds the post by its new words and no longer by the removed ones', () => {
    const db = seeded();
    expect(hits(db, 'commands')).toEqual([1, 2]);
    run(db, rewrite);
    expect([hits(db, 'commands'), hits(db, 'short answer')]).toEqual([[2], [1]]);
  });

  it('indexes the search text when the body has one', () => {
    const db = seeded();
    run(db, { ...rewrite, searchText: 'plain summary' });
    expect([hits(db, 'plain summary'), hits(db, 'short answer')]).toEqual([[1], []]);
  });

  // The body decides whether a rerun picks the post up, so it must be the last thing written.
  it('leaves the old body in place until the index is written', () => {
    const db = seeded();
    for (const { sql, binds } of bodyRewriteSQL(rewrite).slice(0, -1)) db.prepare(sql).run(...binds);
    expect(rowsOf(db, fragment('SELECT body_inline FROM posts WHERE seq = 1'))).toEqual([{ body_inline: 'answer with commands' }]);
    expect(hits(db, 'short answer')).toEqual([1]);
  });

  it('indexes the post once when it runs twice', () => {
    const db = seeded();
    run(db, rewrite);
    run(db, rewrite);
    expect(hits(db, 'short answer')).toEqual([1]);
  });

  it.each<[string, Deleted]>([
    ['post', { post: 5 }],
    ['thread', { thread: 5 }],
    ['board', { board: 5 }],
  ])('keeps a deleted %s out of the index', (_name, deleted) => {
    const db = seeded(deleted);
    run(db, rewrite);
    expect(hits(db, 'short answer')).toEqual([]);
  });

  it('does not write back a text that was erased after it was read', () => {
    const db = seeded({ post: 5 });
    db.exec("UPDATE posts SET body_inline = '', search_text = NULL, excerpt = '', text_erased_at = 9 WHERE seq = 1");
    run(db, rewrite);
    expect(rowsOf(db, fragment('SELECT body_inline, search_text, excerpt FROM posts WHERE seq = 1'))).toEqual([{ body_inline: '', search_text: null, excerpt: '' }]);
  });

  it('leaves a body in R2 where it is', () => {
    const db = seeded();
    seedPost(db, { thread: 't1', no: 3, seq: 3, text: 'long', body: null });
    run(db, { ...rewrite, seq: 3 });
    expect(rowsOf(db, fragment('SELECT body_inline, excerpt FROM posts WHERE seq = 3'))).toEqual([{ body_inline: null, excerpt: 'long' }]);
    expect([hits(db, 'long'), hits(db, 'short answer')]).toEqual([[3], []]);
  });
});
