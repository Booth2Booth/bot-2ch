import type { ThreadID, Trip } from '@bot-2ch/domain/model';
import type { DatabaseSync } from 'node:sqlite';
import { beforeEach, describe, expect, it } from 'vitest';
import type { SearchFilter, SearchPageQuery } from './ports';
import { candidateStartSQL, fullTextSource, leavesUnchecked, searchSQL, substringSource } from './search-sql';
import { fragment } from './sql';
import { migratedSQLite, rowsOf, seedBoard, seedPost, seedThread } from './sqlite.fixture';

// Where a walk over the index starts and stops when the times and the seqs of posts disagree on the order.

const POSTS = 400;
const TRIP = 'AbCdEfGhIj' as Trip;
let db: DatabaseSync;

/** Post 250 took its seq late: it was written with the 200th. Post 150 is the other way round. */
const timeOf = (seq: number): number => {
  if (seq === 250) return 2000;
  return seq === 150 ? 2005 : seq * 10;
};

beforeEach(() => {
  db = migratedSQLite();
  seedBoard(db, { slug: 'news', createdAt: 0 });
  seedThread(db, { id: 'T', board: 'news', createdAt: 0, lastPostedAt: 0 });
  seedThread(db, { id: 'U', board: 'news', createdAt: 0, lastPostedAt: 0 });
  for (let seq = 1; seq <= POSTS; seq += 1)
    seedPost(db, { thread: seq % 100 === 0 ? 'U' : 'T', no: seq, seq, text: 'migration', name: 'a', createdAt: timeOf(seq), ...(seq % 2 === 0 ? { trip: TRIP } : {}) });
});

type Row = { readonly seq: number; readonly stopped_at: number | null };
type Ask = { readonly sort: 'new' | 'old'; readonly filter?: SearchFilter; readonly walked?: number; readonly limit?: number };

const sqlOf = ({ sort, filter = {}, walked = 1000, limit = 1000 }: Ask) => searchSQL(fullTextSource({ words: ['migration'] }, filter), { sort, limit, window: 1000, checked: 2000, walked });
const rows = (ask: Ask): readonly Row[] => rowsOf<Row>(db, sqlOf(ask));
const stopOf = (ask: Ask) => rows(ask).find(({ stopped_at }) => stopped_at !== null);

describe('a walk', () => {
  it.each([
    [{ from: 2000, to: 2006 }, [150, 200, 250]],
    [{ from: 2000, to: 2001 }, [200, 250]],
    [{ from: 2005, to: 2006 }, [150]],
    [{ from: 3990 }, [399, 400]],
    [{ to: 21 }, [1, 2]],
    [{ from: 9000 }, []],
    [{ to: 5 }, []],
  ] as const)('finds every post of the range %j', (filter, expected) => {
    expect(rows({ sort: 'old', filter }).map(({ seq }) => seq)).toEqual(expected);
    expect(rows({ sort: 'new', filter }).map(({ seq }) => seq)).toEqual(expected.toReversed());
  });

  it('stops at the first post left, with the time past which none is left', () => {
    expect(stopOf({ sort: 'new', filter: { authorName: 'b' }, walked: 100 })).toMatchObject({ seq: 300, stopped_at: 3000 });
    expect(stopOf({ sort: 'new', filter: { authorName: 'b' }, walked: 201 })).toMatchObject({ seq: 199, stopped_at: 2005 });
    expect(stopOf({ sort: 'old', filter: { authorName: 'b' }, walked: 100 })).toMatchObject({ seq: 101, stopped_at: 1010 });
    expect(stopOf({ sort: 'old', filter: { authorName: 'b' }, walked: 200 })).toMatchObject({ seq: 201, stopped_at: 2000 });
  });

  it('has no stop when it looked at every post', () => {
    expect(rows({ sort: 'new', filter: { authorName: 'b' }, walked: POSTS })).toEqual([]);
    expect(rows({ sort: 'new', filter: { authorName: 'b' }, walked: POSTS - 1 })).toHaveLength(1);
  });

  it('does not say where it stopped once the page is full', () => {
    expect(rows({ sort: 'new', walked: 3, limit: 3 })).toMatchObject([400, 399, 398].map((seq) => ({ seq, stopped_at: null })));
    expect(rows({ sort: 'new', walked: 3, limit: 4 }).at(-1)).toMatchObject({ seq: 397, stopped_at: 3970 });
  });

  it('counts the posts of a trip, and looks at a whole thread', () => {
    expect(stopOf({ sort: 'new', filter: { trip: TRIP, authorName: 'b' }, walked: 10 })?.seq).toBe(380);
    expect(rows({ sort: 'new', filter: { threadID: 'U' as ThreadID }, walked: 1 }).map(({ seq }) => seq)).toEqual([400, 300, 200, 100]);
  });

  it.each([
    [{}, /SCAN posts_fts VIRTUAL TABLE/],
    [{ trip: TRIP }, /SEARCH posts USING (COVERING )?INDEX posts_author_trip_idx \(author_trip=\?/],
    [{ threadID: 'U' as ThreadID }, /SEARCH posts USING INDEX sqlite_autoindex_posts_1 \(thread_id=\?\)/],
  ])('takes its candidates for %j from their own index', (filter, expected) => {
    const { sql, binds } = sqlOf({ sort: 'new', filter });
    const plan = rowsOf<{ readonly detail: string }>(db, fragment(`EXPLAIN QUERY PLAN ${sql}`, ...binds)).map(({ detail }) => detail);

    expect(plan.join('\n')).toMatch(expected);
  });
});

describe('a ranking by relevance', () => {
  const rank = (filter: SearchFilter, query: Partial<SearchPageQuery> = {}): readonly Row[] =>
    rowsOf<Row>(db, searchSQL(fullTextSource({ words: ['migration'] }, filter), { sort: 'relevance', limit: 1000, window: 1000, checked: 2000, walked: 100, ...query }));

  it('ranks the posts it walked, and says where it stopped on every page', () => {
    const rows = rank({ trip: TRIP }, { limit: 2, walked: 10 });

    expect(
      rows
        .filter(({ stopped_at }) => stopped_at === null)
        .slice(0, 2)
        .map(({ seq }) => seq),
    ).toEqual([400, 398]);
    expect(rows.find(({ stopped_at }) => stopped_at !== null)).toMatchObject({ seq: 380, stopped_at: 3800 });
    expect(rank({ authorName: 'b' })).toMatchObject([{ seq: 300, stopped_at: 3000 }]);
  });

  it('keeps the stop on a later page, whose hits all come after the cursor', () => {
    const [first] = rowsOf<Row & { readonly score: number }>(
      db,
      searchSQL(fullTextSource({ words: ['migration'] }, {}), { sort: 'relevance', limit: 1, window: 1000, checked: 2000, walked: 3 }),
    ).filter(({ stopped_at }) => stopped_at === null);
    const rows = rank({}, { walked: 3, after: { kind: 'score', score: first?.score ?? 0, seq: 400, ceiling: 400 } });

    expect(rows.map(({ seq }) => seq).toSorted((a, b) => a - b)).toEqual([397, 398, 399]);
    expect(rows.find(({ stopped_at }) => stopped_at !== null)?.seq).toBe(397);
  });

  it('does not say where it stopped once the window is full, or every post was looked at', () => {
    expect(rank({}, { window: 100 })).toHaveLength(100);
    expect(rank({}, { window: 100 }).every(({ stopped_at }) => stopped_at === null)).toBe(true);
    expect(rank({ authorName: 'b' }, { walked: POSTS })).toEqual([]);
    expect(rank({ authorName: 'b' }, { walked: POSTS - 1 })).toHaveLength(1);
  });
});

describe('the texts a page leaves unchecked', () => {
  const page = { sort: 'new', limit: 3, window: 1000, checked: 2000 } as const;
  const url = { kind: 'any' } as const;
  const words = { words: ['migration'] };

  it.each([
    ['without a URL filter', fullTextSource(words, {}), undefined, false],
    ['of a walk as long as the check', fullTextSource(words, { url }), 2000, false],
    ['of a longer walk', fullTextSource(words, { url }), 2001, true],
    ['of every match', fullTextSource(words, { url }), undefined, true],
    ['of a short query, which does not walk the index', substringSource({ ...words, patterns: ['%m%'], since: 0 }, { url }), 2000, true],
  ])('%s', (_name, source, walked, expected) => {
    expect(leavesUnchecked(source, { ...page, walked })).toBe(expected);
  });

  it('starts among the posts of the walk', () => {
    const source = fullTextSource(words, {});

    expect(rowsOf(db, candidateStartSQL(source, 4, 5))).toEqual([{ seq: 396, created_at: 3960 }]);
    expect(rowsOf(db, candidateStartSQL(source, 5, 5))).toEqual([]);
  });
});
