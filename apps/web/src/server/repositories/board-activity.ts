import type { Board, BoardSlug } from '@bot-2ch/domain/model';
import type { DB } from './d1';
import { fromStorage } from './d1';
import type { BoardActivityRepository } from './ports';

type Row = { readonly slug: string; readonly title: string; readonly description: string; readonly createdAt: number; readonly lastPostedAt: number };

const toBoard = (row: Row): Board => ({ ...row, slug: row.slug as BoardSlug });

/** ?1 limit. Boards by their activity (boards_bump_idx, kept by the threads triggers of 0005). */
export const BOARD_ACTIVITY_SQL = `SELECT b.slug, b.title, b.description, b.created_at AS createdAt, b.last_posted_at AS lastPostedAt
  FROM boards b INDEXED BY boards_bump_idx WHERE b.deleted_at IS NULL ORDER BY b.last_posted_at DESC, b.slug DESC LIMIT ?1`;

export const createBoardActivityRepository = (db: DB): BoardActivityRepository => ({
  list: (limit) => fromStorage(db.$client.prepare(BOARD_ACTIVITY_SQL).bind(limit).all<Row>()).map(({ results }) => results.map(toBoard)),
});
