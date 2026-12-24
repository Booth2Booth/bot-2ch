import type { BoardSlug, EpochMillis, PostNo, ThreadID, Trip } from '@bot-2ch/domain/model';
import type { TopicID } from '@bot-2ch/domain/thread-topic';
import { env } from 'cloudflare:workers';
import { ok } from 'neverthrow';
import { beforeEach, describe, expect, it } from 'vitest';
import { createModerationRepository } from '../../src/server/repositories/moderation';
import type { NewTopic, TopicRepository } from '../../src/server/repositories/ports';
import { createTopicRepository } from '../../src/server/repositories/thread-topics';
import { ALICE, BOB, OTHER_THREAD, resetDB, SLUG, seedBoard, seedThread, THREAD } from './seed';
import type { ThreadSeed } from './seed';

// thread_topics: a set is one batch that writes all or nothing, and whether a topic is active is judged by each read.

const DEV = 'dev' as BoardSlug;
const THIRD = '01JFZ8Y3X5K7M9N0P1Q2R3S4TC' as ThreadID;
const FOURTH = '01JFZ8Y3X5K7M9N0P1Q2R3S4TD' as ThreadID;
const TRIP = 'AbCdEfGhIj' as Trip;
const NOW: EpochMillis = 1000;
const ENDS: EpochMillis = 5000;

let topics: TopicRepository;
let moderation: ReturnType<typeof createModerationRepository>;

const ask = (threadID: ThreadID, fields: Partial<NewTopic> = {}): NewTopic => ({ threadID, ask: 'tell us', endsAt: ENDS, ...fields });

const set = async (threadID: ThreadID, fields: Partial<NewTopic> = {}, now: EpochMillis = NOW) => (await topics.set(ask(threadID, fields), ALICE, now))._unsafeUnwrap();
const mustSet = async (threadID: ThreadID, fields: Partial<NewTopic> = {}, now: EpochMillis = NOW): Promise<TopicID> => {
  const id = await set(threadID, fields, now);
  expect(id).toEqual(expect.any(Number));
  return id as TopicID;
};
const fillThree = async () => [await mustSet(THREAD), await mustSet(OTHER_THREAD, {}, 1001), await mustSet(THIRD, {}, 1002)] as const;

const rows = async () => (await env.DB.prepare('SELECT * FROM thread_topics ORDER BY id').all()).results;
const activeThreads = async (now: EpochMillis = NOW) => (await topics.active(now))._unsafeUnwrap().map((topic) => topic.threadID);
const alter = async (sql: string) => env.DB.prepare(sql).run();

const insertPost = async (threadID: ThreadID, no: number, trip: Trip | null, deletedAt: number | null = null) =>
  env.DB.prepare(
    "INSERT INTO posts (thread_id, no, seq, author_name, author_trip, principal, body_inline, body_chars, excerpt, created_at, deleted_at) VALUES (?, ?, ?, 'a', ?, 'a', 'x', 1, 'x', 1, ?)",
  )
    .bind(threadID, no, no, trip, deletedAt)
    .run();

beforeEach(async () => {
  const db = await resetDB();
  topics = createTopicRepository(db);
  moderation = createModerationRepository(db);
  await seedBoard(SLUG);
  await seedBoard(DEV);
  await seedThread(THREAD, { title: 'first', postCount: 2 });
  await seedThread(OTHER_THREAD);
  await seedThread(THIRD);
  await seedThread(FOURTH);
});

describe('set and active', () => {
  it('returns a set topic with its thread as it is', async () => {
    const id = await mustSet(THREAD);

    expect(await topics.active(NOW)).toEqual(ok([{ id, threadID: THREAD, board: SLUG, title: 'first', ask: 'tell us', startedAt: NOW, endsAt: ENDS, postCount: 2, joined: null }]));
  });

  it('keeps who set it and where the thread stood', async () => {
    const id = await mustSet(THREAD);

    expect(await rows()).toEqual([{ id, thread_id: THREAD, ask: 'tell us', start_no: 2, started_at: NOW, ends_at: ENDS, ended_at: null, end_reason: null, created_by: ALICE, ended_by: null }]);
  });

  it('lists the newest first, whatever the order of the ids or deadlines', async () => {
    await mustSet(THREAD, { endsAt: 9000 }, 1002);
    await mustSet(OTHER_THREAD, { endsAt: 8000 }, 1001);
    await mustSet(THIRD, { endsAt: 7000 }, 1003);

    expect(await activeThreads(1003)).toEqual([THIRD, THREAD, OTHER_THREAD]);
  });

  it('breaks a tie of start times by the later id', async () => {
    await mustSet(THREAD);
    await mustSet(OTHER_THREAD);

    expect(await activeThreads()).toEqual([OTHER_THREAD, THREAD]);
  });

  it.each([
    ['its deadline has come', `UPDATE thread_topics SET ends_at = ${NOW}`],
    ['its thread has 1000 posts', 'UPDATE threads SET post_count = 1000'],
    ['its thread is archived', 'UPDATE threads SET is_archived = 1'],
    ['its thread is deleted', 'UPDATE threads SET deleted_at = 3'],
    ['its board is deleted', "UPDATE boards SET deleted_at = 3 WHERE slug = 'news'"],
    ['it has ended', "UPDATE thread_topics SET ended_at = 3, end_reason = 'stopped'"],
  ])('leaves a topic out once %s', async (_name, change) => {
    await mustSet(THREAD);
    await alter(change);

    expect(await activeThreads()).toEqual([]);
  });

  it('keeps a topic whose thread has 999 posts and whose deadline is a millisecond away', async () => {
    await mustSet(THREAD, { endsAt: NOW + 1 });
    await alter('UPDATE threads SET post_count = 999');

    expect(await activeThreads()).toEqual([THREAD]);
  });

  it('follows a thread moved to another board', async () => {
    await mustSet(THREAD);
    await moderation.moveThread({ threadID: THREAD, from: SLUG, to: DEV, reason: 'r' }, ALICE, NOW);

    expect((await topics.active(NOW))._unsafeUnwrap().map((topic) => topic.board)).toEqual([DEV]);
  });

  it('replaces the topic of the same thread', async () => {
    const first = await mustSet(THREAD);

    const second = (await topics.set(ask(THREAD, { ask: 'more' }), BOB, 2000))._unsafeUnwrap();

    expect(await rows()).toEqual([
      expect.objectContaining({ id: first, ended_at: 2000, end_reason: 'replaced', ended_by: BOB }),
      expect.objectContaining({ id: second, ask: 'more', ended_at: null, end_reason: null, ended_by: null, created_by: BOB }),
    ]);
  });

  it.each([
    ['at', ENDS],
    ['after', ENDS + 1],
  ])('writes the old topic as expired at its deadline when set %s it', async (_name, now) => {
    const first = await mustSet(THREAD);

    await mustSet(THREAD, { endsAt: 9000 }, now);

    expect(await rows()).toEqual([expect.objectContaining({ id: first, ended_at: ENDS, end_reason: 'expired', ended_by: null }), expect.objectContaining({ ended_at: null })]);
  });

  it.each<[string, ThreadSeed]>([
    ['with 1000 posts', { postCount: 1000 }],
    ['that is archived', { archived: true }],
    ['that is deleted', { deletedAt: 3 }],
    ['on a deleted board', { board: 'gone' }],
  ])('refuses a thread %s', async (_name, fields) => {
    const closed = '01JFZ8Y3X5K7M9N0P1Q2R3S4TE' as ThreadID;
    await seedBoard('gone', { deletedAt: 3 });
    await seedThread(closed, fields);

    expect(await set(closed)).toBeNull();
    expect(await rows()).toEqual([]);
  });

  it('refuses a thread that does not exist', async () => {
    expect(await set('01JFZ8Y3X5K7M9N0P1Q2R3S4TZ' as ThreadID)).toBeNull();
    expect(await rows()).toEqual([]);
  });
});

describe('at most 3 active', () => {
  it('refuses a 4th thread and takes one of the 3 again', async () => {
    await fillThree();
    const before = await rows();

    expect(await set(FOURTH)).toBeNull();
    expect(await rows()).toEqual(before);

    await mustSet(OTHER_THREAD, { ask: 'again' });
    expect(await activeThreads()).toHaveLength(3);
  });

  it.each([
    ['expired', `UPDATE thread_topics SET ends_at = ${NOW} WHERE thread_id = '${THREAD}'`],
    ['full', `UPDATE threads SET post_count = 1000 WHERE id = '${THREAD}'`],
    ['deleted', `UPDATE threads SET deleted_at = 3 WHERE id = '${THREAD}'`],
  ])('does not count the topic of a thread that is %s', async (_name, change) => {
    await fillThree();
    await alter(change);

    expect(await set(FOURTH)).toEqual(expect.any(Number));
  });

  it.each([
    ['is full', `UPDATE threads SET post_count = 1000 WHERE id = '${THREAD}'`],
    ['is archived', `UPDATE threads SET is_archived = 1 WHERE id = '${THREAD}'`],
  ])('leaves the open row of a thread that %s as it was', async (_name, change) => {
    await mustSet(THREAD);
    // A one-row write just before: a changes() the batch did not reset would show.
    await alter(change);
    const before = await rows();

    expect(await set(THREAD, { ask: 'more' }, 2000)).toBeNull();
    expect(await rows()).toEqual(before);
  });

  it('leaves the expired row of a thread as it was when 3 others are active', async () => {
    await mustSet(FOURTH, { endsAt: 1500 });
    await mustSet(THREAD, {}, 2000);
    await mustSet(OTHER_THREAD, {}, 2000);
    await mustSet(THIRD, {}, 2000);
    const before = await rows();

    expect(await set(FOURTH, { ask: 'more' }, 2000)).toBeNull();
    expect(await rows()).toEqual(before);
  });

  it('gives the 3rd place to one of two sets sent at once', async () => {
    await mustSet(THREAD);
    await mustSet(OTHER_THREAD);

    const ids = await Promise.all([set(THIRD), set(FOURTH)]);

    expect(ids.filter((id) => id !== null)).toHaveLength(1);
    expect(await activeThreads()).toHaveLength(3);
  });
});

describe('end', () => {
  it('stops the named topic', async () => {
    const id = await mustSet(THREAD);

    expect(await topics.end(id, BOB, 2000)).toEqual(ok(true));

    expect(await rows()).toEqual([expect.objectContaining({ id, ended_at: 2000, end_reason: 'stopped', ended_by: BOB })]);
    expect(await activeThreads(2000)).toEqual([]);
  });

  it('answers true again and changes nothing', async () => {
    const id = await mustSet(THREAD);
    await topics.end(id, BOB, 2000);
    const before = await rows();

    expect(await topics.end(id, ALICE, 3000)).toEqual(ok(true));
    expect(await rows()).toEqual(before);
  });

  it.each([
    ['past its deadline', `UPDATE thread_topics SET ends_at = 2000`],
    ['of a full thread', 'UPDATE threads SET post_count = 1000'],
    ['of an archived thread', 'UPDATE threads SET is_archived = 1'],
    ['of a deleted thread', 'UPDATE threads SET deleted_at = 3'],
    ['of a deleted board', 'UPDATE boards SET deleted_at = 3'],
  ])('answers true for a topic %s and writes nothing', async (_name, change) => {
    const id = await mustSet(THREAD);
    await alter(change);
    const before = await rows();

    expect(await topics.end(id, BOB, 2000)).toEqual(ok(true));
    expect(await rows()).toEqual(before);
  });

  it('answers false for an id no topic has', async () => {
    await mustSet(THREAD);
    const before = await rows();

    expect(await topics.end(999_999 as TopicID, BOB, 2000)).toEqual(ok(false));
    expect(await rows()).toEqual(before);
  });

  it('leaves the topic that replaced the named one', async () => {
    const old = await mustSet(THREAD);
    const replacement = await mustSet(THREAD, { ask: 'more' });

    expect(await topics.end(old, BOB, 2000)).toEqual(ok(true));

    expect((await topics.active(2000))._unsafeUnwrap().map((topic) => topic.id)).toEqual([replacement]);
  });
});

describe('joined', () => {
  const joined = async (trip?: Trip) => (await topics.active(NOW, trip))._unsafeUnwrap().map((topic) => topic.joined);

  beforeEach(async () => {
    await insertPost(THREAD, 1, TRIP);
    await insertPost(THREAD, 2, TRIP);
    await mustSet(THREAD);
  });

  it('is null without a trip', async () => {
    await insertPost(THREAD, 3, TRIP);

    expect(await joined()).toEqual([null]);
  });

  it('is false for a trip that posted only up to where the topic began', async () => {
    await insertPost(THREAD, 3, 'ZzZzZzZzZz' as Trip);
    await insertPost(THREAD, 4, null);

    expect(await joined(TRIP)).toEqual([false]);
  });

  it('is true for a trip that posted after it', async () => {
    await insertPost(THREAD, 3 as PostNo, TRIP);

    expect(await joined(TRIP)).toEqual([true]);
  });

  it('is false when its only later post was deleted', async () => {
    await insertPost(THREAD, 3, TRIP, 4);

    expect(await joined(TRIP)).toEqual([false]);
  });

  it('does not count a post in another thread', async () => {
    await insertPost(OTHER_THREAD, 3, TRIP);

    expect(await joined(TRIP)).toEqual([false]);
  });
});
