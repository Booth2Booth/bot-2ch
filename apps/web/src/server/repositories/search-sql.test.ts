import { beforeEach, describe, expect, it } from 'vitest';
import type { DatabaseSync } from 'node:sqlite';
import type { BoardSlug, ThreadID, Trip } from '@bot-2ch/domain/model';
import type { SearchFilter, SearchPageQuery } from './ports';
import { fullTextSource, scanStartSQL, searchSQL, substringSource } from './search-sql';
import { migratedSQLite, rowsOf, seedBoard, seedPost, seedPostAttachment, seedThread } from './sqlite.fixture';

type Hit = {
  readonly seq: number;
  readonly thread_id: string;
  readonly board_slug: string;
  readonly no: number;
  readonly title: string;
  readonly excerpt: string;
  readonly score: number;
  readonly ceiling: number;
};

const TRIP = 'AbCdEfGh_-' as Trip;
let db: DatabaseSync;

/** The score the SQL computes, in JS: BM25's tf part, k1 = 1.2, b = 0.75, average length 1000. */
const expectedScore = (text: string, needle: string): number => {
  const occurrences = text.toLowerCase().split(needle.toLowerCase()).length - 1;
  return Math.trunc((1_000_000 * occurrences * 2.2) / (occurrences + 1.2 * (0.25 + (0.75 * text.length) / 1000)));
};

const TEXTS: Readonly<Record<number, string>> = { 1: 'I like my Cat', 2: 'cat CAT cat cat', 3: `the cat once ${'filler '.repeat(40)}`, 4: 'dogs only', 5: 'cat', 6: 'cat by the dead' };

beforeEach(() => {
  db = migratedSQLite();
  seedBoard(db, { slug: 'news', createdAt: 0 });
  seedBoard(db, { slug: 'misc', createdAt: 0 });
  seedThread(db, { id: 'T', board: 'news', title: 'tt', createdAt: 0, lastPostedAt: 0 });
  seedThread(db, { id: 'U', board: 'misc', title: 'uu', createdAt: 0, lastPostedAt: 0 });
  seedPost(db, { thread: 'T', no: 1, seq: 1, text: TEXTS[1] ?? '', createdAt: 10 });
  seedPost(db, { thread: 'U', no: 1, seq: 2, text: TEXTS[2] ?? '', name: 'bot', trip: TRIP, createdAt: 20 });
  seedPost(db, { thread: 'T', no: 2, seq: 3, text: TEXTS[3] ?? '', name: 'bot', createdAt: 30 });
  seedPost(db, { thread: 'U', no: 2, seq: 4, text: TEXTS[4] ?? '', createdAt: 40 });
  seedPost(db, { thread: 'T', no: 3, seq: 5, text: TEXTS[5] ?? '', trip: TRIP, createdAt: 50 });
  seedPost(db, { thread: 'T', no: 4, seq: 6, text: TEXTS[6] ?? '', createdAt: 60, deletedAt: 61 });
  seedPostAttachment(db, { thread: 'T', no: 1, id: 'A1' });
  seedPostAttachment(db, { thread: 'U', no: 1, id: 'A2' });
});

const fullText = (filter: SearchFilter = {}) => fullTextSource({ phrase: '"cat"', needle: 'cat' }, filter);
const substring = (filter: SearchFilter = {}, since = 0) => substringSource({ pattern: '%cat%', needle: 'cat', since }, filter);
const page = (query: Partial<SearchPageQuery> & Pick<SearchPageQuery, 'sort'>): SearchPageQuery => ({ limit: 10, window: 1000, ...query });
const seqs = (source: ReturnType<typeof fullText>, query: SearchPageQuery) => rowsOf<Hit>(db, searchSQL(source, query)).map((hit) => hit.seq);

describe.each([
  ['full text', fullText],
  ['substring', substring],
] as const)('searchSQL over %s', (_name, source) => {
  it.each([
    ['new', [5, 3, 2, 1]],
    ['old', [1, 2, 3, 5]],
  ] as const)('orders %s by seq, live posts only', (sort, expected) => {
    expect(seqs(source(), page({ sort }))).toEqual(expected);
  });

  it.each([
    ['new', 3, [2, 1]],
    ['old', 2, [3, 5]],
  ] as const)('continues %s strictly after seq %d, up to the limit', (sort, seq, expected) => {
    expect(seqs(source(), page({ sort, after: { kind: 'seq', seq }, limit: 2 }))).toEqual(expected);
    expect(seqs(source(), page({ sort, limit: 1 }))).toHaveLength(1);
  });

  it('returns the hit, its score and no ceiling for a date sort', () => {
    expect(rowsOf<Hit>(db, searchSQL(source(), page({ sort: 'new', limit: 1 })))).toEqual([
      { seq: 5, thread_id: 'T', board_slug: 'news', no: 3, title: 'tt', excerpt: 'cat', score: expectedScore('cat', 'cat'), ceiling: 0 },
    ]);
  });

  it('ranks by a score of the text alone, denser first, ties by newer seq', () => {
    const hits = rowsOf<Hit>(db, searchSQL(source(), page({ sort: 'relevance' })));

    expect(hits.map((hit) => [hit.seq, hit.score])).toEqual([2, 5, 1, 3].map((seq) => [seq, expectedScore(TEXTS[seq] ?? '', 'cat')]));
    expect(hits.every((hit) => hit.ceiling === 5)).toBe(true);
  });

  it('pages relevance strictly after (score, seq) inside the ceiling', () => {
    const [first, second] = rowsOf<Hit>(db, searchSQL(source(), page({ sort: 'relevance' })));
    const after = { kind: 'score', score: second?.score ?? 0, seq: second?.seq ?? 0, ceiling: first?.ceiling ?? 0 } as const;

    expect(seqs(source(), page({ sort: 'relevance', after, limit: 1 }))).toEqual([1]);
    expect(seqs(source(), page({ sort: 'relevance', after: { ...after, ceiling: 3 } }))).toEqual([1, 3]);
  });

  it('ranks only the newest `window` matches', () => {
    expect(seqs(source(), page({ sort: 'relevance', window: 2 })).toSorted((a, b) => a - b)).toEqual([3, 5]);
    expect(rowsOf<Hit>(db, searchSQL(source(), page({ sort: 'relevance', after: { kind: 'score', score: 1e9, seq: 9, ceiling: 3 }, window: 2 }))).map((hit) => [hit.seq, hit.ceiling])).toEqual([
      [2, 3],
      [3, 3],
    ]);
  });

  it.each([
    [{ board: 'misc' as BoardSlug }, [2]],
    [{ threadID: 'U' as ThreadID }, [2]],
    [{ trip: TRIP }, [5, 2]],
    [{ threadID: 'T' as ThreadID, trip: TRIP }, [5]],
    [{ from: 20 }, [5, 3, 2]],
    [{ from: 21 }, [5, 3]],
    [{ to: 30 }, [2, 1]],
    [{ to: 31 }, [3, 2, 1]],
    [{ from: 20, to: 50 }, [3, 2]],
    [{ authorName: 'bot' }, [3, 2]],
    [{ authorName: 'bo' }, []],
    [{ authorName: 'Bot' }, []],
    [{ authorName: 'bot', trip: TRIP }, [2]],
    [{ hasAttachment: true }, [2, 1]],
    [{ hasAttachment: false }, [5, 3, 2, 1]],
    [{ board: 'misc' as BoardSlug, trip: TRIP, authorName: 'bot', from: 20, to: 21, hasAttachment: true }, [2]],
    [{ threadID: 'T' as ThreadID, from: 10, to: 31, hasAttachment: true }, [1]],
  ])('filters by %j', (filter, expected) => {
    expect(seqs(source(filter), page({ sort: 'new' }))).toEqual(expected);
  });

  it('filters before the relevance window is cut, and keeps the filter and the ceiling on the next page', () => {
    const filter = { to: 31 };
    const first = rowsOf<Hit>(db, searchSQL(source(filter), page({ sort: 'relevance', window: 2, limit: 1 })));

    expect(first.map((hit) => [hit.seq, hit.ceiling])).toEqual([[2, 3]]);
    expect(seqs(source(filter), page({ sort: 'relevance', window: 2, after: { kind: 'score', score: first[0]?.score ?? 0, seq: 2, ceiling: 3 } }))).toEqual([3]);
  });

  it.each([
    ['new', 3, [2]],
    ['old', 2, [3]],
  ] as const)('continues %s from a cursor inside a date range', (sort, seq, expected) => {
    expect(seqs(source({ from: 20, to: 50 }), page({ sort, after: { kind: 'seq', seq } }))).toEqual(expected);
  });

  it('drops posts of a deleted thread or board', () => {
    db.exec("UPDATE threads SET deleted_at = 1 WHERE id = 'U'");
    expect(seqs(source(), page({ sort: 'new' }))).toEqual([5, 3, 1]);
    db.exec("UPDATE boards SET deleted_at = 1 WHERE slug = 'news'");
    expect(seqs(source(), page({ sort: 'new' }))).toEqual([]);
  });
});

describe('searchSQL query plans', () => {
  const plan = (sql: { readonly sql: string; readonly binds: readonly (string | number | null)[] }): string =>
    (db.prepare(`EXPLAIN QUERY PLAN ${sql.sql}`).all(...sql.binds) as { detail: string }[]).map((row) => row.detail).join('\n');

  it.each(['new', 'old'] as const)('walks the FTS rowid for %s, or the trip index with a trip', (sort) => {
    const plain = plan(searchSQL(fullText(), page({ sort })));
    const byTrip = plan(searchSQL(fullText({ trip: TRIP }), page({ sort })));

    expect(plain).not.toContain('TEMP B-TREE');
    expect(byTrip).toContain('posts_author_trip_idx');
    expect(byTrip).not.toContain('TEMP B-TREE');
  });
});

describe('date range query plans of a short query', () => {
  const plan = (sql: { readonly sql: string; readonly binds: readonly (string | number | null)[] }): string =>
    (db.prepare(`EXPLAIN QUERY PLAN ${sql.sql}`).all(...sql.binds) as { detail: string }[]).map((row) => row.detail).join('\n');

  it.each([{ from: 20 }, { to: 50 }, { from: 20, to: 50, trip: TRIP }, { from: 20, board: 'news' as BoardSlug }])('seeks the time index for %j, never the whole table', (filter) => {
    expect(plan(searchSQL(substring(filter), page({ sort: 'new' })))).toMatch(/posts_created_idx \(created_at>/);
  });

  it('reads the thread for a thread', () => {
    expect(plan(searchSQL(substring({ from: 20, threadID: 'T' as ThreadID }), page({ sort: 'new' })))).toContain('(thread_id=?)');
  });

  it('keeps the plan of a search without a range', () => {
    expect(plan(searchSQL(substring({ trip: TRIP }), page({ sort: 'new' })))).toContain('posts_author_trip_idx');
  });

  it('finds the scan start in the time index alone', () => {
    expect(plan(scanStartSQL({ from: 0, to: 60 }, 2))).toContain('COVERING INDEX posts_created_idx (created_at>? AND created_at<?)');
  });
});

describe('scanStartSQL', () => {
  const start = (range: { readonly from?: number; readonly to?: number }, posts: number) => rowsOf<{ created_at: number }>(db, scanStartSQL(range, posts)).map((row) => row.created_at);

  // Six posts (one deleted) at 10, 20, … 60.
  it.each([
    [{}, 2, [40]],
    [{ to: 60 }, 2, [30]],
    [{ from: 40 }, 2, [40]],
    [{ from: 41 }, 2, []],
    [{ from: 20, to: 50 }, 3, []],
    [{ from: 20, to: 51 }, 3, [20]],
  ])('for %j and %d posts gives %j: the time of the first post past the newest ones', (range, posts, expected) => {
    expect(start(range, posts)).toEqual(expected);
  });
});

describe('substring window', () => {
  it('only scans posts written since the window start', () => {
    expect(seqs(substring({}, 30), page({ sort: 'new' }))).toEqual([5, 3]);
  });
});
