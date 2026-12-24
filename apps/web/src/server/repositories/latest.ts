import type { Author, BoardSlug, PostNo, ThreadID, Trip } from '@bot-2ch/domain/model';
import type { DB } from './d1';
import { fromStorage } from './d1';
import { checkedWordsOf, holdsText, INDEXED_TEXT, matchOf } from './full-text-sql';
import { AMONG_NEWEST, excerptHolds, fullTextSeqColumn, POSTS_FIRST, recentStartSQL } from './search-sql';
import { allOf, fragment } from './sql';
import type { LatestFilter, LatestRepository, PostSummaryRow } from './ports';

export type PostSummaryDBRow = {
  readonly seq: number;
  readonly thread_id: string;
  readonly board_slug: string;
  readonly title: string;
  readonly no: number;
  readonly author_name: string;
  readonly author_trip: string | null;
  readonly excerpt: string;
  readonly created_at: number;
};

export const toPostSummary = (row: PostSummaryDBRow): PostSummaryRow => {
  const author: Author = { name: row.author_name, trip: row.author_trip as Trip | null };
  return {
    seq: row.seq,
    threadID: row.thread_id as ThreadID,
    board: row.board_slug as BoardSlug,
    title: row.title,
    no: row.no as PostNo,
    author,
    excerpt: row.excerpt,
    createdAt: row.created_at,
  };
};

const COLUMNS = 'p.seq, p.thread_id, t.board_slug, t.title, p.no, p.author_name, p.author_trip, p.excerpt, p.created_at';
const LIVE = 'p.deleted_at IS NULL AND t.deleted_at IS NULL AND b.deleted_at IS NULL';
const JOINS = 'JOIN threads t ON t.id = p.thread_id JOIN boards b ON b.slug = t.board_slug';

type Bound = string | number | null;

/** The FROM and text predicate of each text match, with its bound values, and the seq in whose order its rows are read. */
const textPart = (filter: LatestFilter): { readonly seq: string; readonly from: string; readonly where: readonly string[]; readonly params: readonly Bound[] } => {
  const { text } = filter;
  switch (text?.kind) {
    case undefined:
      return { seq: 'p.seq', from: `posts p ${JOINS}`, where: [], params: [] };
    case 'fullText': {
      const where = allOf([fragment('posts_fts MATCH ?', matchOf(text.words)), ...checkedWordsOf(text.words).map((word) => holdsText(INDEXED_TEXT, word))]);
      return {
        seq: fullTextSeqColumn(filter),
        from: `posts_fts f JOIN posts p ON p.seq = f.rowid ${JOINS}`,
        where: [where.sql],
        params: where.binds,
      };
    }
    case 'substring': {
      const where = allOf([...excerptHolds(text.patterns), fragment('p.created_at >= ?', text.since), fragment(AMONG_NEWEST, text.newest)]);
      return { seq: 'p.seq', from: `posts p ${POSTS_FIRST}`, where: [where.sql], params: where.binds };
    }
    default: {
      const _exhaustive: never = text;
      return _exhaustive;
    }
  }
};

/**
 * Only the filters given become predicates (no `? IS NULL OR …`), so SQLite can seek an index for them:
 * a trip seeks posts_author_trip_idx (author_trip, seq), a board the threads of that board.
 */
export const latestSQL = (filter: LatestFilter, before: number | undefined, limit: number): { readonly sql: string; readonly params: readonly Bound[] } => {
  const text = textPart(filter);
  const optional: readonly (readonly [string, Bound] | undefined)[] = [
    filter.board === undefined ? undefined : ['t.board_slug = ?', filter.board],
    filter.trip === undefined ? undefined : ['p.author_trip = ?', filter.trip],
    before === undefined ? undefined : [`${text.seq} < ?`, before],
  ];
  const given = optional.filter((part) => part !== undefined);
  const where = [...text.where, ...given.map(([predicate]) => predicate), LIVE].join(' AND ');
  return {
    sql: `SELECT ${COLUMNS} FROM ${text.from} WHERE ${where} ORDER BY ${text.seq} DESC LIMIT ?`,
    params: [...text.params, ...given.map(([, value]) => value), limit],
  };
};

export const createLatestRepository = (db: DB): LatestRepository => {
  const d1 = db.$client;
  return {
    latest: (filter: LatestFilter, before, limit) => {
      const { sql, params } = latestSQL(filter, before, limit);
      return fromStorage(
        d1
          .prepare(sql)
          .bind(...params)
          .all<PostSummaryDBRow>(),
      ).map(({ results }) => results.map(toPostSummary));
    },
    recentStart: (posts) => {
      const { sql, binds } = recentStartSQL(posts);
      return fromStorage(
        d1
          .prepare(sql)
          .bind(...binds)
          .first<{ readonly created_at: number }>(),
      ).map((row) => row?.created_at ?? null);
    },
  };
};
