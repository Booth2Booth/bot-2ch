import type { DatabaseSync } from 'node:sqlite';
import type { PostNo, ThreadID } from '@bot-2ch/domain/model';
import { beforeEach, describe, expect, it } from 'vitest';
import { repliesSQL } from './replies-sql';
import { migratedSQLite, rowsOf, seedBoard, seedPost, seedThread } from './sqlite.fixture';
import type { PostSeed } from './sqlite.fixture';

const TARGET = '01JFZ8Y3X5K7M9N0P1Q2R3S4TA' as ThreadID;
const OTHER = '01JFZ8Y3X5K7M9N0P1Q2R3S4TB' as ThreadID;
const link = (no: number, thread: string = TARGET) => `https://bbs.example/news/${thread}#res-${no}`;

type Row = { readonly seq: number; readonly exact: number };
let db: DatabaseSync;

beforeEach(() => {
  db = migratedSQLite();
  seedBoard(db, { slug: 'news', createdAt: 0 });
  seedBoard(db, { slug: 'misc', createdAt: 0 });
  seedThread(db, { id: TARGET, board: 'news', title: 'target', createdAt: 0, lastPostedAt: 0 });
  seedThread(db, { id: OTHER, board: 'misc', title: 'other', createdAt: 0, lastPostedAt: 0 });
});

const other = (seq: number, text: string, fields: Partial<PostSeed> = {}) => seedPost(db, { thread: OTHER, no: seq, seq, text, ...fields });
const reply = (seq: number, to: number, fields: Partial<PostSeed> = {}) => {
  seedPost(db, { thread: TARGET, no: seq, seq, text: `>>${to}`, ...fields });
  db.prepare('INSERT INTO post_replies (thread_id, from_no, to_no) VALUES (?, ?, ?)').run(TARGET, seq, to);
};
const read = ({ no = 3, before, limit = 10 }: { readonly no?: number; readonly before?: number; readonly limit?: number } = {}) =>
  rowsOf<Row>(db, repliesSQL({ threadID: TARGET, no: no as PostNo, before, limit }));
const found = (query?: Parameters<typeof read>[0]) => read(query).map((row) => [row.seq, row.exact]);

describe('repliesSQL', () => {
  it('merges the >>N replies of the thread and the links of other threads, newest first', () => {
    reply(10, 3);
    other(11, `see ${link(3)}`);
    reply(12, 3);
    other(13, `see ${link(3)}, please`);

    expect(found()).toEqual([
      [13, 1],
      [12, 1],
      [11, 1],
      [10, 1],
    ]);
  });

  it('returns the post with its thread', () => {
    other(11, link(3), { name: 'bot', trip: 'AbCdEfGhIj', createdAt: 7 });

    expect(read()).toEqual([{ seq: 11, thread_id: OTHER, board_slug: 'misc', title: 'other', no: 11, author_name: 'bot', author_trip: 'AbCdEfGhIj', excerpt: link(3), created_at: 7, exact: 1 }]);
  });

  it('leaves out replies and links to other posts and threads', () => {
    reply(10, 4);
    other(11, link(4));
    other(12, link(3, OTHER));
    other(13, `https://bbs.example/news/${TARGET} >>3`);

    expect(found()).toEqual([]);
  });

  it('marks a link to a longer number as not exact, unless the post links the number too', () => {
    other(10, link(30));
    other(11, `${link(30)} ${link(3)}`);
    other(12, `${link(3)}\n${link(300)}`);

    expect(found()).toEqual([
      [12, 1],
      [11, 1],
      [10, 0],
    ]);
  });

  it('returns a post once when it replies with >>N and links the post, exact by either', () => {
    reply(10, 3, { text: `>>3 ${link(3)}` });
    reply(11, 3, { text: `>>3 ${link(30)}` });

    expect(found()).toEqual([
      [11, 1],
      [10, 1],
    ]);
  });

  it('reads the text the index holds: the plain text of a ui fence, or the excerpt of a body in R2', () => {
    other(10, 'x', { searchText: link(3), textChars: link(3).length });
    seedPost(db, { thread: OTHER, no: 11, seq: 11, text: `${link(3)} and`, body: null, textChars: 70_000 });

    expect(found()).toEqual([
      [11, 1],
      [10, 1],
    ]);
  });

  // Red when this file's copy of the indexed text is shorter than what the triggers index.
  it('finds a link that ends just before character 8192 of a longer post', () => {
    other(10, `${`${link(3)} `.padStart(8192, 'x')}and more`);

    expect(found()).toEqual([[10, 1]]);
  });

  it('takes the end of a whole text as the end of the number', () => {
    other(10, link(3).padStart(8192, 'x'));

    expect(found()).toEqual([[10, 1]]);
  });

  it.each<[string, string, Partial<PostSeed>]>([
    ['a body', `${link(3).padStart(8192, 'x')}0`, {}],
    ['a body written before text_chars was counted', `${link(3).padStart(8192, 'x')}0`, { textChars: 0 }],
    ['the excerpt of a body in R2', link(3).padStart(280, 'x'), { body: null, textChars: 70_000 }],
    ['the search text of a ui fence', 'x', { searchText: link(3).padStart(8192, 'x'), textChars: 8193 }],
  ])('does not take the cut of %s for the end of a number', (_name, text, fields) => {
    other(10, text, fields);

    expect(found()).toEqual([[10, 0]]);
  });

  it('misses a link past the indexed 8192 characters', () => {
    other(10, `${'x'.repeat(8192)}${link(3)}`);

    expect(found()).toEqual([]);
  });

  it.each(['posts', 'threads', 'boards'])('leaves out the rows of deleted %s', (table) => {
    reply(10, 3);
    other(11, link(3));
    db.exec(`UPDATE ${table} SET deleted_at = 1`);

    expect(found()).toEqual([]);
  });

  // The triggers empty the index on a delete; the query must not depend on them alone.
  it.each(['posts', 'threads', 'boards'])('checks deleted %s itself, not only through the index', (table) => {
    db.exec('DROP TRIGGER posts_fts_after_delete_mark; DROP TRIGGER posts_fts_after_thread_delete_mark; DROP TRIGGER posts_fts_after_board_delete_mark;');
    other(11, link(3));
    db.exec(`UPDATE ${table} SET deleted_at = 1`);

    expect(found()).toEqual([]);
  });

  it('pages below the cursor over both sources, at most `limit` rows', () => {
    reply(10, 3);
    other(11, link(3));
    reply(12, 3);
    other(13, link(30));

    expect(found({ limit: 2 })).toEqual([
      [13, 0],
      [12, 1],
    ]);
    expect(found({ limit: 2, before: 12 })).toEqual([
      [11, 1],
      [10, 1],
    ]);
    expect(found({ before: 11 })).toEqual([[10, 1]]);
    expect(found({ before: 10 })).toEqual([]);
  });
});
