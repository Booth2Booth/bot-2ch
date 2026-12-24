import type { ThreadSort } from '@bot-2ch/domain/model';
import { countedThreads } from './counts-sql';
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

/** Live boards in the order after the keyset position (boards_new_idx / boards_bump_idx), each with the counted posts of its live threads. */
export const listBoardsSQL = ({ order, after, limit, counts }: ListBoardsQuery): Fragment => {
  const column = sortColumn(order.sort);
  const direction = sqlDirection(order.direction);
  const counted = countedThreads(counts);
  const where = allOf([fragment('b.deleted_at IS NULL'), after === undefined ? undefined : beyond(`b.${column}, b.slug`, order.direction, [after.at, after.id])]);
  return {
    sql:
      `WITH ${counted.sql} SELECT b.slug, b.title, b.description, b.created_at AS createdAt, b.last_posted_at AS lastPostedAt, COALESCE(p.n, 0) AS posts24h FROM boards b ` +
      'LEFT JOIN (SELECT t.board_slug, SUM(c.n) AS n FROM counted c CROSS JOIN threads t ON t.id = c.id ' +
      'WHERE t.deleted_at IS NULL GROUP BY t.board_slug) p ON p.board_slug = b.slug ' +
      `WHERE ${where.sql} ORDER BY b.${column} ${direction}, b.slug ${direction} LIMIT ?`,
    binds: [...counted.binds, ...where.binds, limit],
  };
};
