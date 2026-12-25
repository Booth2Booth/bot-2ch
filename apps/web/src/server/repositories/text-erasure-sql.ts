import type { EpochMillis, ThreadID } from '@bot-2ch/domain/model';
import type { Fragment } from './sql';
import { fragment } from './sql';

// The rows stay, with their numbers; only the words go. posts_body_one_place wants one body, so it is an empty inline
// one: the object of a body in R2 is then an orphan, which the sweep of bodies/ deletes (specs/body-object.qnt).

const TEXTS = "body_inline = '', body_r2_key = NULL, body_r2_bytes = NULL, search_text = NULL, excerpt = ''";

export const dueThreadsSQL = (deletedBy: EpochMillis, limit: number): Fragment =>
  fragment('SELECT id, deleted_at FROM threads WHERE deleted_at <= ? AND text_erased_at IS NULL ORDER BY deleted_at LIMIT ?', deletedBy, limit);

export const duePostsSQL = (deletedBy: EpochMillis, limit: number): Fragment =>
  fragment('SELECT seq, deleted_at FROM posts WHERE deleted_at <= ? AND text_erased_at IS NULL ORDER BY deleted_at LIMIT ?', deletedBy, limit);

/** One post; nothing when it was put back, or deleted anew, since it was listed. */
export const erasePostSQL = (seq: number, deletedBy: EpochMillis, now: EpochMillis): Fragment =>
  fragment(`UPDATE posts SET ${TEXTS}, text_erased_at = ? WHERE seq = ? AND deleted_at <= ? AND text_erased_at IS NULL`, now, seq, deletedBy);

const OF_ERASED_THREAD = 'thread_id = (SELECT id FROM threads WHERE id = ? AND deleted_at <= ? AND text_erased_at IS NOT NULL)';

/** One batch: the first statement marks the thread, and the rest follows while it is still deleted and due. */
export const eraseThreadSQL = (threadID: ThreadID, deletedBy: EpochMillis, now: EpochMillis): readonly Fragment[] => [
  fragment("UPDATE threads SET title = '', rule = NULL, rule_url_domains = NULL, text_erased_at = ? WHERE id = ? AND deleted_at <= ? AND text_erased_at IS NULL", now, threadID, deletedBy),
  fragment(`UPDATE posts SET ${TEXTS}, text_erased_at = ? WHERE ${OF_ERASED_THREAD} AND text_erased_at IS NULL`, now, threadID, deletedBy),
  fragment(`UPDATE thread_digests SET body = '' WHERE ${OF_ERASED_THREAD} AND body <> ''`, threadID, deletedBy),
  fragment(`UPDATE thread_notes SET reason = '', revisit = '' WHERE ${OF_ERASED_THREAD} AND (reason <> '' OR revisit <> '')`, threadID, deletedBy),
  fragment(`UPDATE thread_topics SET ask = '' WHERE ${OF_ERASED_THREAD} AND ask <> ''`, threadID, deletedBy),
];

export const dueDigestsSQL = (deletedBy: EpochMillis, limit: number): Fragment =>
  fragment("SELECT thread_id, version, deleted_at FROM thread_digests WHERE deleted_at <= ? AND body <> '' ORDER BY deleted_at LIMIT ?", deletedBy, limit);

/** One version a moderator removed. No body is written empty, so an empty one is an erased one. */
export const eraseDigestSQL = (threadID: ThreadID, version: number, deletedBy: EpochMillis): Fragment =>
  fragment("UPDATE thread_digests SET body = '' WHERE thread_id = ? AND version = ? AND deleted_at <= ? AND body <> ''", threadID, version, deletedBy);
