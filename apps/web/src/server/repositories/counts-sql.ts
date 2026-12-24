import type { HotCandidate } from '@bot-2ch/domain/hot';
import type { EpochMillis } from '@bot-2ch/domain/model';
import { fragment } from './sql';
import type { Fragment } from './sql';

// The counts services/shared-counts keeps, and how a later statement takes them back in.

/** From the covering posts_created_idx alone. INDEXED BY: otherwise the planner walks the primary key to skip the GROUP BY sort. */
export const postsPerThreadSQL = (since: EpochMillis, until: EpochMillis): Fragment =>
  fragment(
    'SELECT thread_id AS id, COUNT(*) AS count, MAX(created_at) AS lastPostedAt FROM posts INDEXED BY posts_created_idx WHERE created_at >= ? AND created_at <= ? AND deleted_at IS NULL GROUP BY thread_id',
    since,
    until,
  );

export const THREADS_PER_BOARD_SQL = 'SELECT board_slug AS slug, COUNT(*) AS threads FROM threads WHERE deleted_at IS NULL GROUP BY board_slug';

/** A CTE `counted(id, n, last)` holding the counts as one bound value, whatever their number. */
export const countedThreads = (counts: readonly HotCandidate[]): Fragment =>
  fragment(
    'counted(id, n, last) AS MATERIALIZED (SELECT value ->> 0, value ->> 1, value ->> 2 FROM json_each(?))',
    JSON.stringify(counts.map(({ id, count, lastPostedAt }) => [id, count, lastPostedAt])),
  );
