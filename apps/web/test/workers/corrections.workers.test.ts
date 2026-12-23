import { env } from 'cloudflare:workers';
import type { AttachmentID, PostNo, ThreadID, Trip } from '@bot-2ch/domain/model';
import { ok } from 'neverthrow';
import { beforeEach, describe, expect, it } from 'vitest';
import type { NewPost, PostRepository, SearchRepository } from '../../src/server/repositories/ports';
import { CORRECTIONS_SQL } from '../../src/server/repositories/corrections';
import { createPostRepository } from '../../src/server/repositories/posts';
import { createSearchRepository } from '../../src/server/repositories/search';
import { ALICE, NOW, OTHER_THREAD, resetDB, seedAttachment, seedBoard, seedThread, THREAD } from './seed';

const MINE = 'AbCdEfGhIj' as Trip;
const YOURS = 'KlMnOpQrSt' as Trip;
const A1 = '01JFZ8Y3X5K7M9N0P1Q2R3S4A1' as AttachmentID;
const no = (n: number) => n as PostNo;
const newPost = (fields: Partial<NewPost> = {}): NewPost => ({
  principal: ALICE,
  author: { name: 'bot', trip: MINE },
  body: { kind: 'inline', text: 'hello' },
  bodyChars: 5,
  textChars: 5,
  searchText: null,
  excerpt: 'hello',
  replyTo: [],
  mentions: [],
  corrects: [],
  attachmentIDs: [],
  now: NOW,
  ...fields,
});
const correction = (...nos: readonly number[]) => newPost({ corrects: nos.map(no) });
const count = async (table: string) => (await env.DB.prepare(`SELECT COUNT(*) AS n FROM ${table}`).first<{ n: number }>())?.n;
const correctedBy = async (n: number, threadID: ThreadID = THREAD) => {
  const { state } = (await posts.require(threadID, no(n)))._unsafeUnwrap();
  return state.kind === 'visible' ? state.correctedBy : undefined;
};

let posts: PostRepository;
let search: SearchRepository;

beforeEach(async () => {
  const db = await resetDB();
  posts = createPostRepository(db);
  search = createSearchRepository(db);
  await seedBoard();
  await seedThread(THREAD);
  await seedThread(OTHER_THREAD);
});

describe('corrections', () => {
  it('marks the earlier posts, and only them, as corrected by the new one', async () => {
    await posts.append(THREAD, newPost());
    await posts.append(THREAD, newPost());
    await posts.append(OTHER_THREAD, newPost());

    expect(await posts.append(THREAD, correction(1))).toEqual(ok({ kind: 'appended', no: 3 }));
    expect(await posts.append(THREAD, correction(1, 3))).toEqual(ok({ kind: 'appended', no: 4 }));

    expect([await correctedBy(1), await correctedBy(2), await correctedBy(3), await correctedBy(4), await correctedBy(1, OTHER_THREAD)]).toEqual([[3, 4], [], [4], [], []]);
  });

  it('writes the attachments, mentions, replies and the search row of a correcting post as usual', async () => {
    await posts.append(THREAD, newPost({ author: { name: 'you', trip: YOURS } }));
    await posts.append(THREAD, newPost());
    await seedAttachment(A1);

    expect(await posts.append(THREAD, { ...correction(2), attachmentIDs: [A1], mentions: ['UvWxYz0123' as Trip], replyTo: [no(1), no(2)] })).toEqual(ok({ kind: 'appended', no: 3 }));

    expect([await count('post_attachments'), await count('post_replies'), await count('post_mentions'), await count('post_corrections')]).toEqual([1, 2, 2, 1]);
    expect((await env.DB.prepare('SELECT attached_at FROM attachments').first())?.['attached_at']).toBe(NOW);
  });

  it.each([
    ['a post of another trip', YOURS, 1],
    ['a post without a trip', null, 1],
    ['itself', MINE, 2],
    ['a post that does not exist', MINE, 9],
  ])('rolls everything back for %s', async (_name, trip, target) => {
    await posts.append(THREAD, newPost({ author: { name: 'x', trip } }));

    expect(await posts.append(THREAD, correction(target))).toEqual(ok({ kind: 'correctionRejected' }));
    expect([await count('posts'), await count('post_corrections')]).toEqual([1, 0]);
    expect(await env.DB.prepare('SELECT post_count FROM threads WHERE id = ?1').bind(THREAD).first()).toEqual({ post_count: 1 });
  });

  it('rolls back for a deleted post, and when the correcting author has no trip', async () => {
    await posts.append(THREAD, newPost());
    expect(await posts.append(THREAD, { ...correction(1), author: { name: 'bot', trip: null } })).toEqual(ok({ kind: 'correctionRejected' }));

    await env.DB.prepare('UPDATE posts SET deleted_at = 1').run();
    expect(await posts.append(THREAD, correction(1))).toEqual(ok({ kind: 'correctionRejected' }));
    expect(await count('post_corrections')).toBe(0);
  });

  it('writes nothing to a full thread', async () => {
    await posts.append(THREAD, newPost());
    await env.DB.prepare('UPDATE threads SET post_count = 1000 WHERE id = ?1').bind(THREAD).run();

    expect(await posts.append(THREAD, correction(1))).toEqual(ok({ kind: 'notBumped' }));
    expect(await count('post_corrections')).toBe(0);
  });

  it('stops showing a correction once the correcting post is deleted', async () => {
    await posts.append(THREAD, newPost());
    await posts.append(THREAD, correction(1));
    await env.DB.prepare('UPDATE posts SET deleted_at = 1 WHERE no = 2').run();

    expect(await correctedBy(1)).toEqual([]);
  });

  it('looks corrections up on the primary keys, without scanning a table', async () => {
    const { results } = await env.DB.prepare(`EXPLAIN QUERY PLAN ${CORRECTIONS_SQL}`)
      .bind(JSON.stringify([[THREAD, 1]]))
      .all<{ detail: string }>();
    const plan = results.map((row) => row.detail).join('\n');

    expect(plan).toMatch(/SEARCH c USING .*thread_id=\? AND to_no=\?/);
    expect(plan).toMatch(/SEARCH p USING .*thread_id=\? AND no=\?/);
    expect(plan).not.toMatch(/\bSCAN (?!k\b)/);
  });

  it('reads the trips and state of the posts to correct', async () => {
    await posts.append(THREAD, newPost());
    await posts.append(THREAD, newPost({ author: { name: 'x', trip: null } }));
    await env.DB.prepare('UPDATE posts SET deleted_at = 1 WHERE no = 2').run();

    expect(await posts.correctionTargets(THREAD, [no(2), no(1), no(7)])).toEqual(
      ok([
        { no: 1, trip: MINE, live: true },
        { no: 2, trip: null, live: false },
      ]),
    );
  });

  it.each([
    ['full text', async () => search.fullText({ phrase: '"hello"', needle: 'hello' }, {}, { sort: 'old', limit: 10, window: 1000, checked: 2000 })],
    ['relevance', async () => search.fullText({ phrase: '"hello"', needle: 'hello' }, {}, { sort: 'relevance', limit: 10, window: 1000, checked: 2000 })],
    ['substring', async () => search.substring({ pattern: '%he%', needle: 'he', since: 0 }, {}, { sort: 'old', limit: 10, window: 1000, checked: 2000 })],
  ])('shows the corrections on search hits: %s', async (_name, run) => {
    await posts.append(THREAD, newPost());
    await posts.append(OTHER_THREAD, newPost());
    await posts.append(THREAD, correction(1));

    const hits = (await run())._unsafeUnwrap().rows.toSorted((a, b) => a.seq - b.seq);

    expect(hits.map((hit) => [hit.threadID, hit.no, hit.correctedBy])).toEqual([
      [THREAD, 1, [2]],
      [OTHER_THREAD, 1, []],
      [THREAD, 2, []],
    ]);
  });
});
