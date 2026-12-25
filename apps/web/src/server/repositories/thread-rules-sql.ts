import { MAX_POSTS_PER_THREAD } from '@bot-2ch/domain/limits';
import type { ThreadID } from '@bot-2ch/domain/model';
import { toStoredRules } from '@bot-2ch/domain/thread-rules/rules';
import type { ThreadRules } from '@bot-2ch/domain/thread-rules/rules';
import type { Fragment } from './sql';
import { fragment } from './sql';

/** Returns the row it wrote; none when the thread is closed, deleted or on a deleted board. */
export const setThreadRulesSQL = (threadID: ThreadID, rules: ThreadRules): Fragment =>
  fragment(
    `UPDATE threads SET rules = ?
     WHERE id = ? AND deleted_at IS NULL AND is_archived = 0 AND post_count < ?
       AND EXISTS (SELECT 1 FROM boards b WHERE b.slug = threads.board_slug AND b.deleted_at IS NULL) RETURNING id`,
    toStoredRules(rules) ?? null,
    threadID,
    MAX_POSTS_PER_THREAD,
  );
