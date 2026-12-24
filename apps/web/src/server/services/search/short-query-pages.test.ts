import type { BoardSlug, SearchCursor, Trip } from '@bot-2ch/domain/model';
import type { DatabaseSync, SQLInputValue } from 'node:sqlite';
import { okAsync } from 'neverthrow';
import { beforeEach, describe, expect, it } from 'vitest';
import { createDB } from '../../repositories/d1';
import { createLatestRepository } from '../../repositories/latest';
import { createSearchRepository } from '../../repositories/search';
import { migratedSQLite, seedBoard, seedPost, seedThread } from '../../repositories/sqlite.fixture';
import { createSocialService } from '../social';
import type { SocialServiceDeps } from '../social';
import type { SearchInput } from '../types';
import { createSearchService } from './index';
import { SHORT_QUERY_SCAN_POSTS } from './keyword';
import type { SearchServiceDeps } from './keyword';

// Short queries over the real SQL, on more posts than they read, with posts written between the pages: every hit is
// on a page, or older than what the last page says it searched from.

const NEWS = 'news' as BoardSlug;
const TRIP = 'AbCdEfGhIj' as Trip;
const NOW = 1_900_000_000_000;
const SECOND = 1000;
const POSTS = 7000;
const EVERY = 50;

let db: DatabaseSync;

/** One post a second, the first POSTS of them before NOW; every 50th holds the query. */
const timeOf = (seq: number): number => NOW + (seq - POSTS) * SECOND;

const anyHit = (): boolean => true;
const ofTrip = (seq: number): boolean => seq % (2 * EVERY) === 0;
const withURL = (seq: number): boolean => seq % (3 * EVERY) === 0;
const textOf = (seq: number): string => (seq % EVERY === 0 ? `猫 ${seq}${withURL(seq) ? ' https://example.com/' : ''}` : `犬 ${seq}`);

const write = (from: number, to: number): void => {
  db.exec('BEGIN');
  for (let seq = from; seq <= to; seq += 1) seedPost(db, { thread: 'T', no: seq, seq, text: textOf(seq), trip: ofTrip(seq) ? TRIP : undefined, createdAt: timeOf(seq) });
  db.exec('COMMIT');
};

const statement = (sql: string, binds: readonly SQLInputValue[] = []) => ({
  bind: (...values: readonly SQLInputValue[]) => statement(sql, values),
  all: () => Promise.resolve({ results: db.prepare(sql).all(...binds) }),
  first: () => Promise.resolve(db.prepare(sql).get(...binds) ?? null),
});

/** The part of D1 the two repositories use, on SQLite. */
const fakeD1 = {
  prepare: (sql: string) => statement(sql),
  batch: (statements: readonly ReturnType<typeof statement>[]) => Promise.all(statements.map((each) => each.all())),
} as unknown as D1Database;

const services = () => {
  const d1 = createDB(fakeD1);
  const boards = { require: () => okAsync({ slug: NEWS }) } as unknown as SearchServiceDeps['boards'];
  return {
    search: createSearchService({ boards, search: createSearchRepository(d1), index: undefined, now: () => NOW }),
    social: createSocialService({ boards, latest: createLatestRepository(d1), now: () => NOW } as unknown as SocialServiceDeps),
  };
};

type Page = { readonly seqs: readonly number[]; readonly cursor: string | null; readonly searchedFrom?: number };
type ReadPage = (cursor: string | undefined) => Promise<Page>;

const seqOf = (excerpt: string): number => Number(excerpt.replace(/\D/g, ''));

const searchPages =
  (input: Omit<SearchInput, 'cursor'>): ReadPage =>
  async (cursor) => {
    const page = (await services().search.search({ ...input, cursor: cursor as SearchCursor | undefined }))._unsafeUnwrap();
    return { seqs: page.hits.map((hit) => seqOf(hit.excerpt)), cursor: page.nextCursor, searchedFrom: page.searchedFrom };
  };

const latestPages =
  (input: { readonly board?: BoardSlug; readonly trip?: Trip; readonly query?: string } = {}): ReadPage =>
  async (cursor) => {
    const page = (await services().social.latest({ query: '猫', limit: 20, ...input, cursor }))._unsafeUnwrap();
    return { seqs: page.posts.map((post) => seqOf(post.excerpt)), cursor: page.nextCursor, searchedFrom: page.searchedFrom };
  };

const rest = async (read: ReadPage, cursor: string | null): Promise<readonly Page[]> => {
  if (cursor === null) return [];
  const page = await read(cursor);
  return [page, ...(await rest(read, page.cursor))];
};

/** All pages, with `written` posts arriving after the first. */
const readAll = async (read: ReadPage, written: number): Promise<{ readonly seqs: readonly number[]; readonly searchedFrom: number }> => {
  const first = await read(undefined);
  write(POSTS + 1, POSTS + written);
  const pages = [first, ...(await rest(read, first.cursor))];
  return { seqs: pages.flatMap((page) => page.seqs), searchedFrom: pages.at(-1)?.searchedFrom ?? 0 };
};

/** The hits that were there when the reading began, from `since` on. */
const hitsSince = (since: number): readonly number[] => Array.from({ length: POSTS / EVERY }, (_, index) => (index + 1) * EVERY).filter((seq) => timeOf(seq) >= since);

const ascending = (seqs: readonly number[]): readonly number[] => seqs.toSorted((a, b) => a - b);

beforeEach(() => {
  db = migratedSQLite();
  seedBoard(db, { slug: 'news', createdAt: 0 });
  seedThread(db, { id: 'T', board: 'news', createdAt: 0, lastPostedAt: 0 });
  // The schema caps a thread at 1000 posts; one long thread keeps this seed small.
  db.exec('PRAGMA ignore_check_constraints = ON');
  write(1, POSTS);
});

describe('the pages of a short query over more posts than it reads', () => {
  const sorts = (['new', 'old', 'relevance'] as const).flatMap((sort) =>
    // Every hit holds a 0; so do posts that are none.
    ['猫', '0 猫'].map((query) => [`search for ${query} by ${sort}`, () => searchPages({ query, sort, limit: 20 })] as const),
  );

  it.each([
    ...sorts,
    ['latest', () => latestPages()],
    ['latest for two words', () => latestPages({ query: '0 猫' })],
    ['latest of a board', () => latestPages({ board: NEWS })],
    ['latest of a trip', () => latestPages({ trip: TRIP }), ofTrip],
    ['search with a URL', () => searchPages({ query: '猫', sort: 'new', limit: 20, url: { kind: 'any' } }), withURL],
  ] as const)('%s misses and repeats nothing from where it says it searched, whatever is written meanwhile', async (_name, pages, passes = anyHit) => {
    for (const written of [0, 200]) {
      const { seqs, searchedFrom } = await readAll(pages(), written);
      const old = ascending(seqs.filter((seq) => seq <= POSTS));

      expect(new Set(seqs).size).toBe(seqs.length);
      expect(searchedFrom).toBe(timeOf(POSTS - SHORT_QUERY_SCAN_POSTS));
      expect(old).toEqual(hitsSince(searchedFrom).filter(passes));
    }
  });

  it.each([...sorts, ['search from a date', () => searchPages({ query: '猫', sort: 'new', limit: 20, from: timeOf(1) })], ['latest', () => latestPages()]] as const)(
    '%s says so when the posts written meanwhile move the start',
    async (_name, pages) => {
      const { seqs, searchedFrom } = await readAll(pages(), 1500);

      expect(searchedFrom).toBe(timeOf(POSTS + 1500 - 5900));
      expect(new Set(seqs).size).toBe(seqs.length);
      expect(hitsSince(searchedFrom).filter((seq) => !seqs.includes(seq))).toEqual([]);
    },
  );

  it.each([
    ['search', () => searchPages({ query: '猫', sort: 'new', limit: 20 })],
    ['search up to a date', () => searchPages({ query: '猫', sort: 'new', limit: 20, to: NOW + 1 })],
    ['search up to a date with a URL', () => searchPages({ query: '猫', sort: 'new', limit: 1, to: NOW + 1, url: { kind: 'any' } })],
    ['latest', () => latestPages()],
  ] as const)('%s reads no further back for a cursor with a changed start', async (_name, pages) => {
    const first = await pages()(undefined);
    const changed = `${first.cursor?.split('~')[0]}~0`;
    const later = await rest(pages(), changed);

    expect(Math.min(...later.flatMap((page) => page.seqs))).toBeGreaterThanOrEqual(POSTS - 5900);
    expect(later.map((page) => page.searchedFrom)).toEqual(later.map(() => timeOf(POSTS - 5900)));
  });
});
