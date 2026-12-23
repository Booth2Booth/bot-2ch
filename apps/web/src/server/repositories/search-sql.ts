import type { SearchAfter } from '@bot-2ch/domain/cursor';
import type { EpochMillis } from '@bot-2ch/domain/model';
import type { SearchSort } from '@bot-2ch/domain/read-params';
import type { SearchFilter, SearchPageQuery, TimeRange, URLFilter } from './ports';
import { allOf, beyond, fragment } from './sql';
import type { Fragment } from './sql';

/** Live post, thread and board (FTS drops deleted rows through triggers; LIKE has to check itself). */
const LIVE = 'p.deleted_at IS NULL AND t.deleted_at IS NULL AND b.deleted_at IS NULL';

/**
 * The relevance score of `text`: BM25's term-frequency part with fixed k1 = 1.2, b = 0.75 and an average length of
 * 1000 characters, scaled to an integer. It depends only on the post and the query, so it never moves while others
 * write (FTS5's bm25() reads corpus statistics and would make the relevance cursor skip or repeat hits).
 */
const scoreOf = (text: string, needle: string): Fragment => {
  const occurrences = `((length(lower(${text})) - length(replace(lower(${text}), lower(?), ''))) / length(?))`;
  return fragment(`CAST(1000000.0 * ${occurrences} * 2.2 / (${occurrences} + 1.2 * (0.25 + 0.75 * length(${text}) / 1000.0)) AS INTEGER)`, needle, needle, needle, needle);
};

const HAS_ATTACHMENT = 'EXISTS (SELECT 1 FROM post_attachments pa WHERE pa.thread_id = p.thread_id AND pa.no = p.no)';

const withinRange = (column: string, { from, to }: TimeRange): readonly (Fragment | undefined)[] => [
  from === undefined ? undefined : fragment(`${column} >= ?`, from),
  to === undefined ? undefined : fragment(`${column} < ?`, to),
];

/** The text posts_fts indexed for a post (its triggers use the same expression); the contentless index keeps no copy. */
const INDEXED_TEXT = 'COALESCE(p.search_text, substr(p.body_inline, 1, 8192), p.excerpt)';

const replaceAll = (text: string, pairs: readonly (readonly [string, string])[]): string => pairs.reduce((inner, [from, to]) => `replace(${inner}, ${from}, ${to})`, text);

/** The indexed text in lower case, with ` \x01` for each `http(s)://`, `.` for the dots a browser reads as one, and a space wherever a host must have ended. */
const URL_TEXT = replaceAll(`lower(${INDEXED_TEXT})`, [
  ['char(1)', "' '"],
  ["'https://'", "'http://'"],
  ["'http://'", "' ' || char(1)"],
  ...['。', '．', '｡'].map((dot) => [`'${dot}'`, "'.'"] as const),
  ...["'/'", "'?'", "'#'", 'char(9)', 'char(10)', 'char(13)', "'\u3000'"].map((end) => [end, "' '"] as const),
]);

const HOST_CHARS = 'abcdefghijklmnopqrstuvwxyz0123456789-_.';

/**
 * Each URL of the indexed text: its host as far as it is plain ASCII, and the `tail` up to the path. Cut in SQL, not
 * matched with LIKE / GLOB: D1 takes patterns of at most 50 bytes, and a pattern cannot say where a host ends.
 */
const URLS = `WITH RECURSIVE
  found(rest, follows_scheme) AS (
    SELECT ${URL_TEXT}, 0
    UNION ALL SELECT substr(rest, instr(rest, char(1)) + 1), 1 FROM found WHERE instr(rest, char(1)) > 0
  ),
  authorities(authority) AS (SELECT substr(rest, 1, instr(rest || ' ', ' ') - 1) FROM found WHERE follows_scheme),
  urls(host, tail) AS (SELECT rtrim(substr(authority, 1, length(authority) - length(ltrim(authority, '${HOST_CHARS}'))), '.'), ltrim(authority, '${HOST_CHARS}') FROM authorities)`;

/**
 * Tails after which a browser reads another host: https://example.com@evil.net, https://example.com%2eevil.net,
 * https://example.comé.net. Other text right after a host (`https://example.comを見て`) ends it.
 */
const HOST_ENDS = "tail NOT GLOB '*@*' AND tail NOT GLOB '%*' AND tail NOT GLOB '[^ -~]*.[a-z0-9]*'";

/** The instr() spares a short query, which no index narrows, from cutting up texts that cannot match. */
const hasURL = (url: URLFilter): Fragment => {
  switch (url.kind) {
    case 'any':
      return fragment(`instr(${INDEXED_TEXT}, '://') > 0 AND EXISTS (${URLS} SELECT 1 FROM urls WHERE host <> '')`);
    case 'domain':
      return fragment(
        `instr(lower(${INDEXED_TEXT}), ?) > 0 AND EXISTS (${URLS} SELECT 1 FROM urls WHERE substr('.' || host, -length(?) - 1) = '.' || ? AND ${HOST_ENDS})`,
        url.domain,
        url.domain,
        url.domain,
      );
    default: {
      const _exhaustive: never = url;
      return _exhaustive;
    }
  }
};

/** Every filter goes into the scan itself, so relevance cuts its window from posts that already passed. */
const filterOf = (filter: SearchFilter, boardColumn: string): readonly (Fragment | undefined)[] => [
  filter.board === undefined ? undefined : fragment(`${boardColumn} = ?`, filter.board),
  filter.threadID === undefined ? undefined : fragment('p.thread_id = ?', filter.threadID),
  filter.trip === undefined ? undefined : fragment('p.author_trip = ?', filter.trip),
  filter.authorName === undefined ? undefined : fragment('p.author_name = ?', filter.authorName),
  ...withinRange('p.created_at', filter),
  filter.hasAttachment === true ? fragment(HAS_ATTACHMENT) : undefined,
  filter.url === undefined ? undefined : hasURL(filter.url),
];

/** The keyset of each sort: seq for new / old (the FTS rowid), (score, seq) for relevance. */
const keysetOf = (after: SearchAfter | undefined, sort: SearchSort, seqColumn: string): Fragment | undefined => {
  if (after === undefined) return undefined;
  switch (after.kind) {
    case 'seq':
      return beyond(seqColumn, sort === 'old' ? 'asc' : 'desc', [after.seq]);
    case 'score':
      return beyond('score, seq', 'desc', [after.score, after.seq]);
    default: {
      const _exhaustive: never = after;
      return _exhaustive;
    }
  }
};

/** The relevance window stays where the first page put it: up to its newest seq. */
const ceilingOf = (after: SearchAfter | undefined, seqColumn: string): Fragment | undefined => (after?.kind === 'score' ? fragment(`${seqColumn} <= ?`, after.ceiling) : undefined);

export type Source = { readonly select: string; readonly text: string; readonly needle: string; readonly where: readonly (Fragment | undefined)[]; readonly seqColumn: string };

const COLUMNS = 'p.seq AS seq, p.thread_id AS thread_id, t.board_slug AS board_slug, p.no AS no, t.title AS title, p.excerpt AS excerpt';

/** new / old: the keyset on the indexed seq column inside the scan; only the returned rows are scored. */
const byDate = (source: Source, page: SearchPageQuery, direction: 'ASC' | 'DESC'): Fragment => {
  const score = scoreOf(source.text, source.needle);
  const where = allOf([...source.where, keysetOf(page.after, page.sort, source.seqColumn)]);
  return {
    sql: `SELECT ${COLUMNS}, ${score.sql} AS score, 0 AS ceiling ${source.select} WHERE ${where.sql} ORDER BY ${source.seqColumn} ${direction} LIMIT ?`,
    binds: [...score.binds, ...where.binds, page.limit],
  };
};

/**
 * relevance: score only the newest `window` matches (up to the cursor's ceiling), then page them on (score, seq)
 * outside, since the score exists only once computed. The window's newest seq rides along for the next cursor.
 */
const byRelevance = (source: Source, page: SearchPageQuery): Fragment => {
  const where = allOf([...source.where, ceilingOf(page.after, source.seqColumn)]);
  const score = scoreOf('body', source.needle);
  const keyset = keysetOf(page.after, page.sort, source.seqColumn);
  const newest = `SELECT ${COLUMNS}, ${source.text} AS body ${source.select} WHERE ${where.sql} ORDER BY ${source.seqColumn} DESC LIMIT ?`;
  const scored = `SELECT seq, thread_id, board_slug, no, title, excerpt, ${score.sql} AS score, MAX(seq) OVER () AS ceiling FROM (${newest})`;
  return {
    sql: `SELECT * FROM (${scored})${keyset === undefined ? '' : ` WHERE ${keyset.sql}`} ORDER BY score DESC, seq DESC LIMIT ?`,
    binds: [...score.binds, ...where.binds, page.window, ...(keyset?.binds ?? []), page.limit],
  };
};

export const searchSQL = (source: Source, page: SearchPageQuery): Fragment => {
  switch (page.sort) {
    case 'relevance':
      return byRelevance(source, page);
    case 'new':
      return byDate(source, page, 'DESC');
    case 'old':
      return byDate(source, page, 'ASC');
    default: {
      const _exhaustive: never = page.sort;
      return _exhaustive;
    }
  }
};

const JOINS = 'JOIN threads t ON t.id = p.thread_id JOIN boards b ON b.slug = t.board_slug';

/** The FTS rowid is the seq: walk it, or the trip index (author_trip, seq) when a trip narrows the posts first. */
const fullTextSeqColumn = (filter: SearchFilter): string => (filter.trip === undefined ? 'f.rowid' : 'p.seq');

/** The words a post must hold: the query, and what every URL of the filter contains, so that few texts are read for one. */
const phrasesOf = (phrase: string, url: URLFilter | undefined): string => {
  if (url === undefined) return phrase;
  return [phrase, '"://"', ...(url.kind === 'domain' ? [`"${url.domain}"`] : [])].join(' AND ');
};

export const fullTextSource = (match: { readonly phrase: string; readonly needle: string }, filter: SearchFilter): Source => ({
  select: `FROM posts_fts f JOIN posts p ON p.seq = f.rowid ${JOINS}`,
  text: INDEXED_TEXT,
  needle: match.needle,
  where: [fragment('posts_fts MATCH ?', phrasesOf(match.phrase, filter.url)), ...filterOf(filter, 't.board_slug'), fragment(LIVE)],
  seqColumn: fullTextSeqColumn(filter),
});

/**
 * The posts of a short query. With a date range, the time index bounds the rows read to the range (walking seq would
 * read every newer post first); a thread holds at most 1000 posts, so its own index does.
 */
const scannedPosts = (filter: SearchFilter): string => (filter.threadID === undefined && (filter.from !== undefined || filter.to !== undefined) ? 'posts p INDEXED BY posts_created_idx' : 'posts p');

export const substringSource = (match: { readonly pattern: string; readonly needle: string; readonly since: EpochMillis }, filter: SearchFilter): Source => ({
  select: `FROM ${scannedPosts(filter)} ${JOINS}`,
  text: 'p.excerpt',
  needle: match.needle,
  where: [
    fragment("p.excerpt LIKE ? ESCAPE '\\'", match.pattern),
    // One lower bound: with two, SQLite may seek the index with the earlier one.
    ...filterOf({ ...filter, from: Math.max(match.since, filter.from ?? match.since) }, 't.board_slug'),
    fragment(LIVE),
  ],
  seqColumn: 'p.seq',
});

/** The time of the first post past the newest `posts` of the range, from the time index alone; no row when the range holds no more. */
export const scanStartSQL = (range: TimeRange, posts: number): Fragment => {
  const where = allOf(withinRange('created_at', { ...range, from: range.from ?? 0 }));
  return { sql: `SELECT created_at FROM posts INDEXED BY posts_created_idx WHERE ${where.sql} ORDER BY created_at DESC LIMIT 1 OFFSET ?`, binds: [...where.binds, posts] };
};
