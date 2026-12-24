import { beforeEach, describe, expect, it } from 'vitest';
import { createLatestRepository } from '../../src/server/repositories/latest';
import { createPostRepository } from '../../src/server/repositories/posts';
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

    expect((await search.fullText({ needle }, {}, { ...page, sort: 'new' }))._unsafeUnwrap().rows.map(({ no }) => no)).toEqual(expected);
    expect((await search.fullText({ needle }, {}, { ...page, sort: 'relevance' }))._unsafeUnwrap().rows.map(({ no }) => no)).toEqual(expected);
    expect((await latest.latest({ text: { kind: 'fullText', needle } }, undefined, 10))._unsafeUnwrap().map(({ no }) => no)).toEqual(expected);
  });
});
