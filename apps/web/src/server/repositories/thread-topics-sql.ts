import { MAX_POSTS_PER_THREAD } from '@bot-2ch/domain/limits';
import type { EpochMillis, Principal, ThreadID, Trip } from '@bot-2ch/domain/model';
import { MAX_ACTIVE_TOPICS } from '@bot-2ch/domain/thread-topic';
import type { TopicID } from '@bot-2ch/domain/thread-topic';
import type { NewTopic } from './ports';
import type { Fragment } from './sql';
import { allOf, fragment } from './sql';

// The statements of thread_topics (specs/thread-topic.qnt). Aliases: o a topic, t its thread, b that thread's board.

const BOARD_OF_THREAD = 'JOIN boards b ON b.slug = t.board_slug';
const TOPICS_WITH_THREADS = `thread_topics o JOIN threads t ON t.id = o.thread_id ${BOARD_OF_THREAD}`;

const writable = fragment('t.deleted_at IS NULL AND b.deleted_at IS NULL AND t.is_archived = 0 AND t.post_count < ?', MAX_POSTS_PER_THREAD);

/** What "active" means, for every statement that asks; `topic` names the thread_topics row. */
const activeAt = (topic: string, now: EpochMillis): Fragment => allOf([fragment(`${topic}.ended_at IS NULL AND ${topic}.ends_at > ?`, now), writable]);

export const activeTopicsSQL = (now: EpochMillis, trip: Trip | null): Fragment => {
  const active = activeAt('o', now);
  // `+` keeps the lookup on the posts' primary key: it reads only the posts written since the topic was set.
  return fragment(
    `SELECT o.id, o.thread_id AS threadID, t.board_slug AS board, t.title, o.ask, o.started_at AS startedAt, o.ends_at AS endsAt, t.post_count AS postCount,
       CASE WHEN ? IS NOT NULL THEN EXISTS (SELECT 1 FROM posts p WHERE p.thread_id = o.thread_id AND p.no > o.start_no AND +p.author_trip = ? AND p.deleted_at IS NULL) END AS joined
     FROM ${TOPICS_WITH_THREADS} WHERE ${active.sql} ORDER BY o.started_at DESC, o.id DESC`,
    trip,
    trip,
    ...active.binds,
  );
};

/** The thread can be written to and there is room for its topic; the thread's own one is replaced, so it does not count. */
const settable = (threadID: ThreadID, now: EpochMillis): Fragment => {
  const active = activeAt('o', now);
  return fragment(
    `EXISTS (SELECT 1 FROM threads t ${BOARD_OF_THREAD} WHERE t.id = ? AND ${writable.sql})
     AND (SELECT COUNT(*) FROM ${TOPICS_WITH_THREADS} WHERE o.thread_id <> ? AND ${active.sql}) < ?`,
    threadID,
    ...writable.binds,
    threadID,
    ...active.binds,
    MAX_ACTIVE_TOPICS,
  );
};

/** One batch: the insert does not ask whether the first statement closed a row. */
export const setTopicSQL = ({ threadID, ask, endsAt }: NewTopic, by: Principal, now: EpochMillis): readonly [Fragment, Fragment] => {
  const allowed = settable(threadID, now);
  return [
    fragment(
      `UPDATE thread_topics SET ended_at = MIN(ends_at, ?), end_reason = CASE WHEN ends_at <= ? THEN 'expired' ELSE 'replaced' END, ended_by = CASE WHEN ends_at > ? THEN ? END
       WHERE thread_id = ? AND ended_at IS NULL AND ${allowed.sql}`,
      now,
      now,
      now,
      by,
      threadID,
      ...allowed.binds,
    ),
    fragment(
      `INSERT INTO thread_topics (thread_id, ask, start_no, started_at, ends_at, created_by)
       SELECT id, ?, post_count, ?, ?, ? FROM threads WHERE id = ? AND ${allowed.sql} RETURNING id`,
      ask,
      now,
      endsAt,
      by,
      threadID,
      ...allowed.binds,
    ),
  ];
};

/** One batch: end the topic if it is active, then say whether there is one at all. */
export const endTopicSQL = (id: TopicID, by: Principal, now: EpochMillis): readonly [Fragment, Fragment] => {
  const active = activeAt('thread_topics', now);
  return [
    fragment(
      `UPDATE thread_topics SET ended_at = ?, end_reason = 'stopped', ended_by = ?
       WHERE id = ? AND EXISTS (SELECT 1 FROM threads t ${BOARD_OF_THREAD} WHERE t.id = thread_topics.thread_id AND ${active.sql})`,
      now,
      by,
      id,
      ...active.binds,
    ),
    fragment('SELECT 1 AS found FROM thread_topics WHERE id = ?', id),
  ];
};
