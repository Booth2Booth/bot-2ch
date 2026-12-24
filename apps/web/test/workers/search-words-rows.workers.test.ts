import { env } from 'cloudflare:workers';
import type { BoardSlug, ThreadID, Trip } from '@bot-2ch/domain/model';
import { RELEVANCE_WINDOW } from '@bot-2ch/domain/read-params';
import { beforeAll, describe, expect, it } from 'vitest';
import type { DB } from '../../src/server/repositories/d1';
import { RANKED_POSTS, SHORT_QUERY_SCAN_LIMIT, WALKED_POSTS } from '../../src/server/services/search/keyword';
import { request } from './counting-services';
import { NOW, resetDB, seedBoard } from './seed';

// The rows D1 bills for a search of several words. The index brings together the words it knows, so only the posts
// that hold all of them are read; a shorter word is looked for in each of those.

const THREADS = 60;
const POSTS = 6000;
const PAGE = 20;
const FEW = 20;
const TRIP = 'AbCdEfGhIj' as Trip;

/** Rows read for each post the index names: its entry and the post. */
const PER_CANDIDATE = 2;
/** For each hit on the page: also its thread, its board and the links to it. */
const PER_HIT = 9;
/** A call that stops reads each post of its walk, its entry again to find where it stopped, and the times around there. */
const STOPPED = WALKED_POSTS * (PER_CANDIDATE + 1) + 100;
/** Relevance reads each match with its thread and board, and again to score and to sort them all. */
const PER_SCORED = 7;

/** Posts that hold each word: all of them, every second, third, 400th, 600th and fifth one, and a single post. */
const WORDS = [
  [1, 'everywhere http://a.example'],
  [2, 'migration done'],
  [3, 'deploying now'],
  [400, 'zebra'],
  [600, 'quokka'],
  [5, 'DB'],
  [3000, 'QQ'],
] as const;

const seedPosts = async (): Promise<void> => {
  const text = WORDS.map(([every, word]) => `CASE WHEN i % ${every} = 0 THEN ' / ${word}' ELSE '' END`).join(' || ');
  await env.DB.prepare(
    `WITH RECURSIVE s(i) AS (SELECT 0 UNION ALL SELECT i + 1 FROM s WHERE i < ?1 - 1)
     INSERT INTO threads (id, board_slug, title, created_by_principal, created_at, last_posted_at, post_count)
     SELECT printf('thread-%03d', i), 'news', 'title ' || i, 'a', ?2, ?2, 100 FROM s`,
  )
    .bind(THREADS, NOW)
    .run();
  await env.DB.prepare(
    `WITH RECURSIVE s(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM s WHERE i < ?1), b(i, t) AS (SELECT i, 'n' || i || ${text} FROM s)
     INSERT INTO posts (thread_id, no, seq, author_name, principal, body_inline, body_chars, text_chars, excerpt, created_at)
     SELECT printf('thread-%03d', i % ?2), i / ?2 + 1, i, 'a', 'a', t, length(t), length(t), t, ?3 - ?1 + i FROM b`,
  )
    .bind(POSTS, THREADS, NOW)
    .run();
};

let db: DB;
beforeAll(async () => {
  db = await resetDB();
  await seedBoard('news');
  await seedBoard('quiet');
  await seedPosts();
  await env.DB.prepare("UPDATE threads SET board_slug = 'quiet' WHERE id = 'thread-002'").run();
  await env.DB.prepare('UPDATE posts SET author_trip = ? WHERE seq % 3 = 0').bind(TRIP).run();
});

describe('rows read for several words', () => {
  it.each([
    ['one word', 'migration', 'new', PAGE, (PAGE + 1) * PER_HIT],
    ['two common words', 'deploying migration', 'new', PAGE, (PAGE + 1) * PER_HIT],
    ['two common words', 'deploying migration', 'relevance', PAGE, RELEVANCE_WINDOW * PER_SCORED + PAGE * PER_HIT],
    ['two rare words', 'quokka zebra', 'new', 5, 5 * PER_HIT],
    ['two rare words', 'quokka zebra', 'relevance', 5, 5 * (PER_HIT + PER_SCORED)],
    ['a rare and a short word', 'DB zebra', 'new', 15, 15 * PER_HIT],
    ['a common and a short word no post holds', 'everywhere ZZ', 'new', 0, STOPPED],
    ['the same, oldest first', 'everywhere ZZ', 'old', 0, STOPPED],
    ['two short words no post holds', 'DB ZZ', 'new', 0, SHORT_QUERY_SCAN_LIMIT],
  ] as const)('%s: %s by %s, %i hits', async (_name, query, sort, hits, limit) => {
    const { answer, rowsRead } = await request({ db, cacheName: 'rows-words' }, async (services) => services.search.search({ query, sort, limit: PAGE }));

    expect(answer._unsafeUnwrap().hits).toHaveLength(hits);
    expect(rowsRead).toBeLessThanOrEqual(limit + FEW);
  });

  it('spends on a stopped call about what a short query may', () => {
    expect(STOPPED).toBeLessThanOrEqual(SHORT_QUERY_SCAN_LIMIT + 100);
  });

  const sorted = (['new', 'old'] as const).flatMap((sort) =>
    (
      [
        ['an author no post has', { authorName: 'nobody' }, 0, STOPPED],
        ['attachments no post has', { hasAttachment: true }, 0, STOPPED],
        ['a board of few posts', { board: 'quiet' as BoardSlug }, 0, STOPPED + 100],
        ['a trip of many posts', { trip: TRIP }, PAGE, 2 * (PAGE + 1) * PER_HIT],
        ['a URL and an author no post has', { url: { kind: 'any' }, authorName: 'nobody' }, 0, STOPPED + WALKED_POSTS * PER_CANDIDATE],
        ['a thread', { threadID: 'thread-004' as ThreadID }, PAGE, 500],
        ['the last few posts', { from: NOW - 9 }, 9, 500],
        ['the first posts', { to: NOW - POSTS + 100 }, PAGE, 500],
      ] as const
    ).map(([name, filter, hits, limit]) => [sort, name, filter, hits, limit] as const),
  );

  it.each(sorted)('by %s with %s: a bounded walk', async (sort, _name, filter, hits, limit) => {
    const { answer, rowsRead } = await request({ db, cacheName: 'rows-words' }, async (services) => services.search.search({ query: 'everywhere', sort, limit: PAGE, ...filter }));

    expect(answer._unsafeUnwrap().hits.length).toBeGreaterThanOrEqual(hits);
    expect(rowsRead).toBeLessThanOrEqual(limit + FEW);
  });

  const RANKED = RANKED_POSTS * (PER_CANDIDATE + 1) + 100;

  it.each([
    ['an author no post has', { authorName: 'nobody' }, RANKED],
    ['attachments no post has', { hasAttachment: true }, RANKED],
    ['a board of few posts', { board: 'quiet' as BoardSlug }, RANKED + RANKED_POSTS + 100 * PER_SCORED + PAGE * PER_HIT],
    ['a trip and an author no post has', { trip: TRIP, authorName: 'nobody' }, (POSTS / 3) * (PER_CANDIDATE + 1)],
    ['no filter', {}, RELEVANCE_WINDOW * PER_SCORED + PAGE * PER_HIT],
  ] as const)('by relevance with %s: a bounded walk', async (_name, filter, limit) => {
    const { answer, rowsRead } = await request({ db, cacheName: 'rows-words' }, async (services) => services.search.search({ query: 'everywhere', sort: 'relevance', limit: PAGE, ...filter }));

    expect(answer.isOk()).toBe(true);
    expect(rowsRead).toBeLessThanOrEqual(limit + FEW);
  });

  it.each([
    ['one word', { query: 'migration' }, PAGE * PER_HIT],
    ['a word no post holds beside a common one', { query: 'everywhere ZZ' }, STOPPED],
    ['a board of few posts', { query: 'everywhere', board: 'quiet' as BoardSlug }, STOPPED + 100],
  ])('the latest posts with %s', async (_name, input, limit) => {
    const { rowsRead } = await request({ db, cacheName: 'rows-words' }, async (services) => services.social.latest({ limit: PAGE, ...input }));

    expect(rowsRead).toBeLessThanOrEqual(limit + FEW);
  });
});
