import type { PostPlace } from './ports';
import { fragment } from './sql';
import type { Fragment } from './sql';

/** One row per hit and post near it, so a post between two hits comes twice. CROSS JOIN keeps every lookup on a primary key. */
const NEIGHBOURS = `SELECT k.key AS hit, p.no, p.author_name, p.author_trip, p.excerpt, p.created_at
  FROM json_each(?) k CROSS JOIN posts p ON p.thread_id = k.value ->> 0 AND p.no BETWEEN k.value ->> 2 AND k.value ->> 3
    CROSS JOIN threads t ON t.id = p.thread_id CROSS JOIN boards b ON b.slug = t.board_slug
  WHERE p.no <> k.value ->> 1 AND p.deleted_at IS NULL AND t.deleted_at IS NULL AND b.deleted_at IS NULL
  ORDER BY k.key, p.no`;

export const neighboursSQL = (hits: readonly PostPlace[], reach: number): Fragment => fragment(NEIGHBOURS, JSON.stringify(hits.map(({ threadID, no }) => [threadID, no, no - reach, no + reach])));
