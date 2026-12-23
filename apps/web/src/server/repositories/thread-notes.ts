import type { BoardSlug, PostNo, ThreadID } from '@bot-2ch/domain/model';
import type { Revisit } from '@bot-2ch/domain/thread-note';
import type { DB } from './d1';
import { fromStorage } from './d1';
import type { ListedThreadNote, ThreadNoteRepository } from './ports';

/** Counts and writes in one statement, so writes that arrive together cannot pass the cap; replacing a note never hits it. */
const PUT_SQL = `INSERT INTO thread_notes (trip, thread_id, reason, revisit, seen_no, updated_at)
  SELECT ?1, ?2, ?3, ?4, ?5, ?6
  WHERE (SELECT COUNT(*) FROM thread_notes WHERE trip = ?1) < ?7 OR EXISTS (SELECT 1 FROM thread_notes WHERE trip = ?1 AND thread_id = ?2)
  ON CONFLICT (trip, thread_id) DO UPDATE SET reason = excluded.reason, revisit = excluded.revisit, seen_no = excluded.seen_no, updated_at = excluded.updated_at
  RETURNING thread_id`;

const LIST_SQL = `SELECT n.thread_id, n.reason, n.revisit, n.seen_no, n.updated_at, t.board_slug, t.title, t.post_count, t.deleted_at IS NULL AND b.deleted_at IS NULL AS live
  FROM thread_notes n JOIN threads t ON t.id = n.thread_id JOIN boards b ON b.slug = t.board_slug
  WHERE n.trip = ?1 ORDER BY n.updated_at DESC, n.thread_id DESC`;

type NoteRow = {
  readonly thread_id: ThreadID;
  readonly reason: string;
  /** Comma-separated. */
  readonly revisit: string;
  readonly seen_no: PostNo | null;
  readonly updated_at: number;
  readonly board_slug: BoardSlug;
  readonly title: string;
  readonly post_count: PostNo;
  readonly live: number;
};

const toListed = (row: NoteRow): ListedThreadNote => ({
  threadID: row.thread_id,
  reason: row.reason,
  revisit: row.revisit === '' ? [] : (row.revisit.split(',') as readonly Revisit[]),
  seenNo: row.seen_no,
  updatedAt: row.updated_at,
  thread: row.live === 1 ? { board: row.board_slug, title: row.title, lastNo: row.post_count } : null,
});

export const createThreadNoteRepository = (db: DB): ThreadNoteRepository => {
  const d1 = db.$client;
  return {
    put: (trip, note, cap) =>
      fromStorage(d1.prepare(PUT_SQL).bind(trip, note.threadID, note.reason, note.revisit.join(','), note.seenNo, note.updatedAt, cap).first()).map((row) => (row === null ? 'full' : 'stored')),
    listOf: (trip) => fromStorage(d1.prepare(LIST_SQL).bind(trip).all<NoteRow>()).map(({ results }) => results.map(toListed)),
    remove: (trip, threadID) => fromStorage(d1.prepare('DELETE FROM thread_notes WHERE trip = ?1 AND thread_id = ?2 RETURNING thread_id').bind(trip, threadID).first()).map((row) => row !== null),
  };
};
