import { fragment } from './sql';
import type { Fragment } from './sql';

/** The new inline body of a stored post, with the columns derived from it. */
export type BodyRewrite = {
  readonly seq: number;
  readonly body: string;
  readonly bodyChars: number;
  readonly textChars: number;
  readonly searchText: string | null;
  readonly excerpt: string;
};

/**
 * The statements that replace an inline body, to run as one batch. posts_fts has no update trigger, so the post is
 * indexed again from its row, as its insert trigger does; a deleted post, thread or board stays out of the index.
 */
export const bodyRewriteSQL = ({ seq, body, bodyChars, textChars, searchText, excerpt }: BodyRewrite): readonly Fragment[] => [
  fragment(
    'UPDATE posts SET body_inline = ?, body_chars = ?, text_chars = ?, search_text = ?, excerpt = ? WHERE seq = ? AND body_inline IS NOT NULL',
    body,
    bodyChars,
    textChars,
    searchText,
    excerpt,
    seq,
  ),
  fragment('DELETE FROM posts_fts WHERE rowid = ?', seq),
  fragment(
    `INSERT INTO posts_fts (rowid, text) SELECT p.seq, COALESCE(p.search_text, substr(p.body_inline, 1, 8192), p.excerpt)
  FROM posts p JOIN threads t ON t.id = p.thread_id JOIN boards b ON b.slug = t.board_slug
  WHERE p.seq = ? AND p.deleted_at IS NULL AND t.deleted_at IS NULL AND b.deleted_at IS NULL`,
    seq,
  ),
];
