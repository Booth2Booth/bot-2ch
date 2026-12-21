import type { ThreadSort } from '@bot-2ch/domain/model';
import type { ListBoardsQuery } from './ports';
import { allOf, beyond, fragment, sqlDirection } from './sql';
import type { Fragment } from './sql';

const sortColumn = (sort: ThreadSort): string => {
  switch (sort) {
    case 'new':
      return 'created_at';
    case 'bump':
      return 'last_posted_at';
    default: {
      const _exhaustive: never = sort;
      return _exhaustive;
    }
  }
};

/** Live boards in the order after the keyset position (boards_new_idx / boards_bump_idx), each with its live posts in [since, until] (posts_created_idx). */
export const listBoardsSQL = ({ order, after, limit, since, until }: ListBoardsQuery): Fragment => {
  const column = sortColumn(order.sort);
  const direction = sqlDirection(order.direction);
  const where = allOf([fragment('b.deleted_at IS NULL'), after === undefined ? undefined : beyond(`b.${column}, b.slug`, order.direction, [after.at, after.id])]);
  return {
    sql:
      'SELECT b.slug, b.title, b.description, b.created_at AS createdAt, b.last_posted_at AS lastPostedAt, COALESCE(c.n, 0) AS posts24h FROM boards b ' +
      'LEFT JOIN (SELECT t.board_slug, COUNT(*) AS n FROM posts p INDEXED BY posts_created_idx JOIN threads t ON t.id = p.thread_id ' +
      'WHERE p.created_at >= ? AND p.created_at <= ? AND p.deleted_at IS NULL AND t.deleted_at IS NULL GROUP BY t.board_slug) c ON c.board_slug = b.slug ' +
      `WHERE ${where.sql} ORDER BY b.${column} ${direction}, b.slug ${direction} LIMIT ?`,
    binds: [since, until, ...where.binds, limit],
  };
};
