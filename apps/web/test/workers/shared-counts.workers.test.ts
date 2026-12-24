import { env } from 'cloudflare:workers';
import type { BoardSlug } from '@bot-2ch/domain/model';
import { beforeEach, describe, expect, it } from 'vitest';
import type { DB } from '../../src/server/repositories/d1';
import { createModerationRepository } from '../../src/server/repositories/moderation';
import { request } from './counting-services';
import type { CountingServices } from './counting-services';
import { ALICE, NOW, OTHER_THREAD, resetDB, seedBoard, seedThread, SLUG, THREAD } from './seed';

// What a moderator changes while a count is shared (services/shared-counts), over D1 and the Cache API.

const OTHER = 'other' as BoardSlug;
const MINUTE = 60_000;

let db: DB;
/** Of its own for each test: the Cache API outlives them. */
let cacheName: string;

const seedPost = async (threadID: string, seq: number): Promise<void> => {
  await env.DB.prepare("INSERT INTO posts (thread_id, no, seq, author_name, principal, body_inline, body_chars, text_chars, excerpt, created_at) VALUES (?, 1, ?, 'a', 'a', 'x', 1, 1, 'x', ?)")
    .bind(threadID, seq, NOW - seq)
    .run();
};

beforeEach(async () => {
  db = await resetDB();
  cacheName = `shared-${crypto.randomUUID()}`;
  await seedBoard(SLUG, { createdAt: 1 });
  await seedBoard(OTHER, { createdAt: 2 });
  await seedThread(THREAD, { title: 'moved' });
  await seedThread(OTHER_THREAD, { title: 'stays' });
  await seedPost(THREAD, 1);
  await seedPost(OTHER_THREAD, 2);
});

/** `ranking` as [title, board]; `onBoard` the ranking of SLUG; `posts` and `threads` counted per board. */
const look = async ({ board, social }: CountingServices) => {
  const { threads } = (await social.hot({ window: '24h', sort: 'latest' }))._unsafeUnwrap();
  const onBoard = (await social.hot({ window: '24h', sort: 'latest', board: SLUG }))._unsafeUnwrap().threads;
  const boards = (await board.list({ sort: 'new', direction: 'desc' }))._unsafeUnwrap().items;
  const activity = (await social.boardActivity())._unsafeUnwrap();
  return {
    ranking: threads.map((thread) => [thread.title, thread.board]),
    onBoard: onBoard.map((thread) => thread.title),
    posts: Object.fromEntries(boards.map((row) => [row.board.slug, row.posts24h])),
    threads: Object.fromEntries(activity.map((row) => [row.board.slug, row.threadCount])),
  };
};

const answerAt = async (at: number) => (await request({ db, cacheName, at }, look)).answer;

describe('a shared count', () => {
  it('counts a moved thread on its new board at once, but for the thread counts, which follow within a minute', async () => {
    expect(await answerAt(NOW)).toEqual({
      ranking: [
        ['moved', SLUG],
        ['stays', SLUG],
      ],
      onBoard: ['moved', 'stays'],
      posts: { [SLUG]: 2, [OTHER]: 0 },
      threads: { [SLUG]: 2, [OTHER]: 0 },
    });
    expect((await createModerationRepository(db).moveThread({ threadID: THREAD, from: SLUG, to: OTHER, reason: 'r' }, ALICE, NOW))._unsafeUnwrap()).not.toBeNull();

    const moved = {
      ranking: [
        ['moved', OTHER],
        ['stays', SLUG],
      ],
      onBoard: ['stays'],
      posts: { [SLUG]: 1, [OTHER]: 1 },
    };
    expect(await answerAt(NOW + MINUTE - 1)).toEqual({ ...moved, threads: { [SLUG]: 2, [OTHER]: 0 } });
    expect(await answerAt(NOW + MINUTE)).toEqual({ ...moved, threads: { [SLUG]: 1, [OTHER]: 1 } });
  });

  it('drops a deleted thread from the ranking and the posts at once', async () => {
    await answerAt(NOW);
    await env.DB.prepare('UPDATE threads SET deleted_at = 1 WHERE id = ?').bind(THREAD).run();

    expect(await answerAt(NOW + 1)).toMatchObject({ ranking: [['stays', SLUG]], onBoard: ['stays'], posts: { [SLUG]: 1 } });
  });

  it('drops a deleted post within a minute', async () => {
    await answerAt(NOW);
    await env.DB.prepare('UPDATE posts SET deleted_at = 1 WHERE thread_id = ?').bind(THREAD).run();

    expect(await answerAt(NOW + MINUTE - 1)).toMatchObject({ posts: { [SLUG]: 2 } });
    expect(await answerAt(NOW + MINUTE)).toMatchObject({ ranking: [['stays', SLUG]], posts: { [SLUG]: 1 } });
  });
});
