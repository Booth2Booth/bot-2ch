import type { BoardSlug, Trip } from '@bot-2ch/domain/model';
import { ok } from 'neverthrow';
import { beforeEach, describe, expect, it } from 'vitest';
import { createLatestRepository } from '../../src/server/repositories/latest';
import { createPostRepository } from '../../src/server/repositories/posts';
import type { SearchFilter } from '../../src/server/repositories/ports';
import { createSearchRepository } from '../../src/server/repositories/search';
import { ALICE, resetDB, seedBoard, seedThread, THREAD } from './seed';

// The full-text queries on D1, which has limits of its own (the depth of an expression,
// the values a statement binds) that Node's SQLite does not.

const LETTERS = 'абвгдежзийклмнопрстуфхцчшщъыьэюяαβγδεζηθικλμνξοπρστυφχψω';
const TEXTS = ['the station', 'a stat, an action, a ratio', 'ＣＡＦÉ ａｕ ｌａｉｔ', LETTERS.toUpperCase(), 'say "hello" OR bye'];

beforeEach(async () => {
  const db = await resetDB();
  await seedBoard();
  await seedThread(THREAD);
  const posts = createPostRepository(db);
  for (const text of TEXTS)
    (
      await posts.append(THREAD, {
        principal: ALICE,
        author: { name: 'a', trip: null },
        body: { kind: 'inline', text },
        bodyChars: text.length,
        textChars: text.length,
        searchText: null,
        excerpt: text,
        replyTo: [],
        corrects: [],
        mentions: [],
        attachmentIDs: [],
        now: 1,
      })
    )._unsafeUnwrap();
  repositories = { search: createSearchRepository(db), latest: createLatestRepository(db) };
});

let repositories: { readonly search: ReturnType<typeof createSearchRepository>; readonly latest: ReturnType<typeof createLatestRepository> };

const ALL_FILTERS: SearchFilter = {
  board: 'news' as BoardSlug,
  threadID: THREAD,
  trip: 'AbCdEfGh_-' as Trip,
  authorName: 'a',
  from: 1,
  to: 9,
  hasAttachment: true,
  url: { kind: 'domain', domain: 'example.com' },
};

describe('a query of several words on D1', () => {
  const page = { limit: 10, window: 1000, checked: 2000 } as const;
  /** 200 characters hold no more than these: many words, most letters in two cases, one word past 50 of them. */
  const MOST = [LETTERS, ...Array.from({ length: 40 }, (_, index) => `щ${LETTERS[index]}ю`)];

  it.each([
    [['ratio', 'a', 'stat'], [2]],
    [['ａｕ', 'ｃａｆé'], [3]],
    [['OR bye', 'say'], [5]],
    [['station', 'zz'], []],
  ])('finds for %j the posts %j', async (words, expected) => {
    const { search, latest } = repositories;

    expect((await search.fullText({ words }, {}, { ...page, sort: 'new' }))._unsafeUnwrap().rows.map(({ no }) => no)).toEqual(expected);
    expect((await search.fullText({ words }, {}, { ...page, sort: 'relevance' }))._unsafeUnwrap().rows.map(({ no }) => no)).toEqual(expected);
    expect((await latest.latest({ text: { kind: 'fullText', words } }, undefined, 10))._unsafeUnwrap().map(({ no }) => no)).toEqual(expected);
  });

  it.each([
    ['new', { kind: 'seq', seq: 9 }],
    ['relevance', { kind: 'score', score: 9, seq: 9, ceiling: 9 }],
  ] as const)('stays within the values and the depth of a statement by %s, whatever it is asked', async (sort, after) => {
    const { search, latest } = repositories;
    const patterns = MOST.map((word) => `%${word}%`);

    expect((await search.fullText({ words: MOST }, ALL_FILTERS, { ...page, sort, after })).map(({ rows }) => rows)).toEqual(ok([]));
    expect(await search.fullTextStart({ words: MOST }, ALL_FILTERS, 1000)).toEqual(ok(null));
    expect((await search.substring({ words: MOST, patterns, since: 1, newest: 6000 }, ALL_FILTERS, { ...page, sort, after })).map(({ rows }) => rows)).toEqual(ok([]));
    expect(await latest.latest({ board: ALL_FILTERS.board, trip: ALL_FILTERS.trip, text: { kind: 'fullText', words: MOST } }, 9, 10)).toEqual(ok([]));
  });
});

describe('a full-text query without positions on D1', () => {
  it.each([
    ['station', [1]],
    ['ｃａｆé', [3]],
    [LETTERS, [4]],
    ['a'.repeat(200), []],
    ['"hello" OR', [5]],
  ])('finds %s in posts %j', async (needle, expected) => {
    const page = { limit: 10, window: 1000, checked: 2000 } as const;
    const { search, latest } = repositories;

    expect((await search.fullText({ words: [needle] }, {}, { ...page, sort: 'new' }))._unsafeUnwrap().rows.map(({ no }) => no)).toEqual(expected);
    expect((await search.fullText({ words: [needle] }, {}, { ...page, sort: 'relevance' }))._unsafeUnwrap().rows.map(({ no }) => no)).toEqual(expected);
    expect((await latest.latest({ text: { kind: 'fullText', words: [needle] } }, undefined, 10))._unsafeUnwrap().map(({ no }) => no)).toEqual(expected);
  });
});
