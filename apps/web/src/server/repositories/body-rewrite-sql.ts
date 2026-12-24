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
 * indexed again as its insert trigger would. The body comes last: a rerun finds a post by it, whatever failed before.
 * A text erased since it was read is not written back.
 */
export const bodyRewriteSQL = ({ seq, body, bodyChars, textChars, searchText, excerpt }: BodyRewrite): readonly Fragment[] => [
  fragment('DELETE FROM posts_fts WHERE rowid = (SELECT seq FROM posts WHERE seq = ? AND body_inline IS NOT NULL)', seq),
  fragment(
    `INSERT INTO posts_fts (rowid, text) SELECT p.seq, substr(?, 1, 8192)
  FROM posts p JOIN threads t ON t.id = p.thread_id JOIN boards b ON b.slug = t.board_slug
  WHERE p.seq = ? AND p.body_inline IS NOT NULL AND p.deleted_at IS NULL AND t.deleted_at IS NULL AND b.deleted_at IS NULL`,
    searchText ?? body,
    seq,
  ),
  fragment(
    'UPDATE posts SET body_inline = ?, body_chars = ?, text_chars = ?, search_text = ?, excerpt = ? WHERE seq = ? AND body_inline IS NOT NULL AND text_erased_at IS NULL',
    body,
    bodyChars,
    textChars,
    searchText,
    excerpt,
    seq,
  ),
];
