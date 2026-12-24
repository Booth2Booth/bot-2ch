import { EXCERPT_CHARS } from '@bot-2ch/domain/limits';
import type { BoardSlug, EpochMillis } from '@bot-2ch/domain/model';
import type { BodySwitch } from './ports';
import type { Fragment } from './sql';
import { fragment } from './sql';

const LIVE = 'p.deleted_at IS NULL AND t.deleted_at IS NULL AND b.deleted_at IS NULL';

/** Thread by thread, so that an hour with nothing to move reads the board's threads and no post. */
export const archivableBodiesSQL = (board: BoardSlug, createdBy: EpochMillis, limit: number): Fragment =>
  fragment(
    `SELECT p.seq, p.body_inline AS text, p.created_at, p.body_chars
  FROM boards b CROSS JOIN threads t ON t.board_slug = b.slug CROSS JOIN posts p INDEXED BY posts_archivable_idx ON p.thread_id = t.id
  WHERE b.slug = ? AND p.created_at <= ? AND p.body_inline IS NOT NULL AND p.body_chars > ${EXCERPT_CHARS} AND ${LIVE} LIMIT ?`,
    board,
    createdBy,
    limit,
  );

/** The post, while it still holds the text that was read and nothing about it was deleted. */
const HELD = `SELECT p.seq FROM posts p JOIN threads t ON t.id = p.thread_id JOIN boards b ON b.slug = t.board_slug WHERE p.seq = ? AND p.body_inline = ? AND ${LIVE}`;

/** One batch. posts_fts has no update trigger, so the post is indexed again; the row comes last, as the others ask it.
 * body_r2_bytes stays null: the board moved the text, so it does not count toward its author's quota. */
export const switchBodySQL = ({ seq, text, key }: BodySwitch): readonly Fragment[] => [
  fragment(`DELETE FROM posts_fts WHERE rowid = (${HELD})`, seq, text),
  fragment(`INSERT INTO posts_fts (rowid, text) SELECT seq, excerpt FROM posts WHERE seq = (${HELD})`, seq, text),
  fragment(`UPDATE posts SET body_inline = NULL, body_r2_key = ?, search_text = NULL WHERE seq = (${HELD})`, key, seq, text),
];
