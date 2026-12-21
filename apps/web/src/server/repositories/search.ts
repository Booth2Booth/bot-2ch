import type { BoardSlug, PostNo, ThreadID, Trip } from '@bot-2ch/domain/model';
import type { DB } from './d1';
import { fromStorage, prepare } from './d1';
import type { ChangeRow, SearchPageQuery, SearchRepository, SearchRow, UpdatesFrom, UpdatesRepository } from './ports';
import { fullTextSource, searchSQL, substringSource } from './search-sql';
import type { Source } from './search-sql';

type HitRow = {
  readonly seq: number;
  readonly thread_id: string;
  readonly board_slug: string;
  readonly no: number;
  readonly title: string;
  readonly excerpt: string;
  readonly score: number;
  readonly ceiling: number;
};

const toHit = (row: HitRow): SearchRow => ({
  seq: row.seq,
  threadID: row.thread_id as ThreadID,
  board: row.board_slug as BoardSlug,
  no: row.no as PostNo,
  title: row.title,
  excerpt: row.excerpt,
  score: row.score,
  ceiling: row.ceiling,
});

export const createSearchRepository = (db: DB): SearchRepository => {
  const d1 = db.$client;
  const run = (source: Source, page: SearchPageQuery) => {
    const { sql, binds } = searchSQL(source, page);
    return fromStorage(prepare(d1, sql, binds).all<HitRow>()).map(({ results }) => results.map(toHit));
  };
  return {
    fullText: (match, filter, page) => run(fullTextSource(match, filter), page),
    substring: (match, filter, page) => run(substringSource(match, filter), page),
  };
};

type ChangeRowRaw = {
  readonly seq: number;
  readonly thread_id: string;
  readonly board_slug: string;
  readonly title: string;
  readonly no: number;
  readonly author_trip: string | null;
  readonly live: number;
};

/** since_time: the first post at or after ?1 by created_at, the lower seq on a tie. */
export const TIME_START_SQL = 'SELECT seq FROM posts INDEXED BY posts_created_idx WHERE created_at >= ?1 ORDER BY created_at, seq LIMIT 1';

/**
 * The posts after ?1, or after the since_time ?4 start (maxSeq when no post is that late), on board ?2, at most ?3.
 * The start is a scalar subquery so that it and the rows come from one snapshot.
 */
export const UPDATES_SQL = `SELECT p.seq, p.thread_id, t.board_slug, t.title, p.no, p.author_trip, p.deleted_at IS NULL AS live
  FROM posts p JOIN threads t ON t.id = p.thread_id JOIN boards b ON b.slug = t.board_slug
  WHERE p.seq > COALESCE(?1, (${TIME_START_SQL.replace('?1', '?4')}) - 1, (SELECT COALESCE(MAX(seq), 0) FROM posts))
    AND (?2 IS NULL OR t.board_slug = ?2) AND t.deleted_at IS NULL AND b.deleted_at IS NULL
  ORDER BY p.seq LIMIT ?3`;

const fromBinds = (from: UpdatesFrom): readonly [number | null, number | null] => {
  switch (from.kind) {
    case 'seq':
      return [from.seq, null];
    case 'time':
      return [null, from.at];
    default: {
      const _exhaustive: never = from;
      return _exhaustive;
    }
  }
};

export const createUpdatesRepository = (db: DB): UpdatesRepository => {
  const d1 = db.$client;
  return {
    // One batch is one snapshot: max(seq) and the rows agree, so nothing committed in between is skipped.
    changesSince: (from, board, limit) => {
      const [seq, at] = fromBinds(from);
      return fromStorage(d1.batch([d1.prepare(UPDATES_SQL).bind(seq, board ?? null, limit, at), d1.prepare('SELECT COALESCE(MAX(seq), 0) AS max_seq FROM posts')])).map(([rows, max]) => ({
        rows: ((rows?.results ?? []) as readonly ChangeRowRaw[]).map(
          (row): ChangeRow => ({
            seq: row.seq,
            threadID: row.thread_id as ThreadID,
            board: row.board_slug as BoardSlug,
            title: row.title,
            no: row.no as PostNo,
            trip: row.author_trip as Trip | null,
            live: row.live === 1,
          }),
        ),
        maxSeq: ((max?.results ?? [])[0] as { max_seq: number } | undefined)?.max_seq ?? 0,
      }));
    },
  };
};
