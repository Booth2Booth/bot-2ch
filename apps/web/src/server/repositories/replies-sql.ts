import type { PostNo, ThreadID } from '@bot-2ch/domain/model';
import { postLinkOf } from '@bot-2ch/domain/post-link';
import { holdsText, INDEXED_TEXT, trigramsOf } from './full-text-sql';
import { allOf, fragment } from './sql';
import type { Fragment } from './sql';

export type RepliesQuery = { readonly threadID: ThreadID; readonly no: PostNo; readonly before: number | undefined; readonly limit: number };

const JOINS = 'JOIN threads t ON t.id = p.thread_id JOIN boards b ON b.slug = t.board_slug';
const LIVE = 'p.deleted_at IS NULL AND t.deleted_at IS NULL AND b.deleted_at IS NULL';

/** Characters of the whole plain text; a post older than text_chars has 0 there and no ui fence, so its body counts. */
const WHOLE_CHARS = 'COALESCE(NULLIF(p.text_chars, 0), p.body_chars)';

/** What follows the indexed text: its end closes a number, unless the text was cut there (`#res-30` cut to `#res-3`). */
const END_OF_TEXT = `CASE WHEN length(${INDEXED_TEXT}) < ${WHOLE_CHARS} THEN '' ELSE ' ' END`;

/** `>>N` inside the thread. Left to itself, SQLite walks every post or every reply of the thread instead of this index. */
const IN_THREAD = `SELECT p.seq AS seq, 1 AS exact FROM post_replies r INDEXED BY post_replies_to_idx CROSS JOIN posts p ON p.thread_id = r.thread_id AND p.no = r.from_no ${JOINS}
  WHERE r.thread_id = ? AND r.to_no = ? AND p.seq < ? AND ${LIVE} ORDER BY p.seq DESC LIMIT ?`;

/** The index finds `…#res-3` inside `…#res-30` too: `exact` says whether a link ends at the number. */
const linkedSQL = (link: string, before: number, limit: number): Fragment => {
  const where = allOf([fragment('posts_fts MATCH ?', trigramsOf(link)), fragment('f.rowid < ?', before), fragment(LIVE), holdsText(INDEXED_TEXT, link)]);
  return {
    sql: `SELECT f.rowid AS seq, (${INDEXED_TEXT} || ${END_OF_TEXT}) GLOB ? AS exact FROM posts_fts f JOIN posts p ON p.seq = f.rowid ${JOINS}
  WHERE ${where.sql} ORDER BY f.rowid DESC LIMIT ?`,
    binds: [`*${link}[^0-9]*`, ...where.binds, limit],
  };
};

const repliesFrom = (linked: string): string => `WITH found AS (SELECT * FROM (${IN_THREAD}) UNION ALL SELECT * FROM (${linked}))
  SELECT p.seq, p.thread_id, t.board_slug, t.title, p.no, p.author_name, p.author_trip, p.excerpt, p.created_at, MAX(found.exact) AS exact
  FROM found JOIN posts p ON p.seq = found.seq ${JOINS} GROUP BY found.seq ORDER BY found.seq DESC LIMIT ?`;

/**
 * The posts that may reply to a post, newest first below `before`: each source reads at most `limit` rows, and a page
 * goes on by the rows read, so the ones that are not `exact` cost a page some of its length and never a reply.
 */
export const repliesSQL = ({ threadID, no, before = Number.MAX_SAFE_INTEGER, limit }: RepliesQuery): Fragment => {
  const linked = linkedSQL(postLinkOf(threadID, no), before, limit);
  return { sql: repliesFrom(linked.sql), binds: [threadID, no, before, limit, ...linked.binds, limit] };
};
