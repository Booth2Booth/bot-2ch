import type { EpochMillis, PostNo } from '@bot-2ch/domain/model';
import { env } from 'cloudflare:workers';
import { ok } from 'neverthrow';
import { beforeEach, describe, expect, it } from 'vitest';
import { createBodyStore } from '../../src/server/repositories/bodies';
import type { DB } from '../../src/server/repositories/d1';
import { createModerationRepository } from '../../src/server/repositories/moderation';
import { createPostRepository } from '../../src/server/repositories/posts';
import { createTextErasureRepository } from '../../src/server/repositories/text-erasure';
import { createTopicRepository } from '../../src/server/repositories/thread-topics';
import { ALICE, OTHER_THREAD, resetDB, SLUG, seedBoard, seedThread, THREAD } from './seed';

const AT: EpochMillis = 1000;
const NOW: EpochMillis = 9000;
const KEY = 'bodies/long';

let db: DB;

const insert = (thread: string, no: number, seq: number, body: string | null) =>
  env.DB.prepare(
    "INSERT INTO posts (thread_id, no, seq, author_name, principal, body_inline, body_r2_key, body_r2_bytes, body_chars, excerpt, created_at) VALUES (?, ?, ?, 'a', 'alice', ?, ?, ?, 4, 'text', 1)",
  ).bind(thread, no, seq, body, body === null ? KEY : null, body === null ? 70_000 : null);

const posts = async () => (await env.DB.prepare('SELECT seq, no, body_inline, body_r2_key, body_r2_bytes, excerpt, text_erased_at FROM posts ORDER BY seq').all<{ readonly seq: number }>()).results;
const ERASED = { body_inline: '', body_r2_key: null, body_r2_bytes: null, excerpt: '', text_erased_at: NOW };
const KEPT = { body_inline: 'text', body_r2_key: null, body_r2_bytes: null, excerpt: 'text', text_erased_at: null };

beforeEach(async () => {
  db = await resetDB();
  await seedBoard();
  await seedThread(THREAD);
  await seedThread(OTHER_THREAD);
  await env.DB.batch([insert(THREAD, 1, 1, 'text'), insert(THREAD, 2, 2, null), insert(OTHER_THREAD, 1, 3, 'text'), insert(OTHER_THREAD, 2, 4, 'text')]);
});

describe('text erasure on D1', () => {
  it('erases a deleted thread, whose long body is then an orphan for the sweep of bodies/', async () => {
    const erasures = createTextErasureRepository(db);
    await createModerationRepository(db).deleteThread(THREAD, 'spam', ALICE, AT);
    const target = { kind: 'thread', threadID: THREAD } as const;

    expect(await erasures.listThreads(AT, 10)).toEqual(ok([{ target, state: { kind: 'waiting', deletedAt: AT } }]));
    expect(await erasures.erase(target, AT, NOW)).toEqual(ok(undefined));

    expect(await posts()).toEqual([
      { seq: 1, no: 1, ...ERASED },
      { seq: 2, no: 2, ...ERASED },
      { seq: 3, no: 1, ...KEPT },
      { seq: 4, no: 2, ...KEPT },
    ]);
    expect(await env.DB.prepare('SELECT title, deleted_reason, text_erased_at FROM threads WHERE id = ?').bind(THREAD).first()).toEqual({ title: '', deleted_reason: 'spam', text_erased_at: NOW });
    expect(await createBodyStore(env.BODIES, db).referenced([KEY])).toEqual(ok(new Set()));
    expect(await erasures.listThreads(AT, 10)).toEqual(ok([]));
  });

  it('erases the ask of a topic with its deleted thread', async () => {
    const erasures = createTextErasureRepository(db);
    const topics = createTopicRepository(db);
    await topics.set({ threadID: THREAD, ask: 'gone with it', endsAt: AT + 1 }, ALICE, AT);
    await topics.set({ threadID: OTHER_THREAD, ask: 'stays', endsAt: AT + 1 }, ALICE, AT);
    await createModerationRepository(db).deleteThread(THREAD, 'spam', ALICE, AT);

    expect(await erasures.erase({ kind: 'thread', threadID: THREAD }, AT, NOW)).toEqual(ok(undefined));

    expect((await env.DB.prepare('SELECT thread_id, ask FROM thread_topics ORDER BY thread_id').all()).results).toEqual([
      { thread_id: THREAD, ask: '' },
      { thread_id: OTHER_THREAD, ask: 'stays' },
    ]);
  });

  it('erases a deleted post alone', async () => {
    const erasures = createTextErasureRepository(db);
    await createModerationRepository(db).deletePost(OTHER_THREAD, 2 as PostNo, 'spam', ALICE, AT);
    const target = { kind: 'post', seq: 4 } as const;

    expect(await erasures.listPosts(AT, 10)).toEqual(ok([{ target, state: { kind: 'waiting', deletedAt: AT } }]));
    expect(await erasures.erase(target, AT, NOW)).toEqual(ok(undefined));

    expect((await posts()).slice(2)).toEqual([
      { seq: 3, no: 1, ...KEPT },
      { seq: 4, no: 2, ...ERASED },
    ]);
    expect(await erasures.listPosts(AT, 10)).toEqual(ok([]));
  });

  it('leaves the numbers, the order and the post after it as they were', async () => {
    const erasures = createTextErasureRepository(db);
    const read = async () =>
      (await createPostRepository(db).range(OTHER_THREAD, { from: 1, to: 9, limit: 10, fromEnd: false, order: 'asc' })).map((records) => records.map(({ no, state }) => [no, state.kind]));
    await createModerationRepository(db).deletePost(OTHER_THREAD, 1 as PostNo, 'spam', ALICE, AT);
    const before = await read();

    await erasures.erase({ kind: 'post', seq: 3 }, AT, NOW);

    expect(before).toEqual(
      ok([
        [1, 'deleted'],
        [2, 'visible'],
      ]),
    );
    expect(await read()).toEqual(before);
  });

  it('erases a removed digest version of a live thread', async () => {
    const erasures = createTextErasureRepository(db);
    const digest = (version: number, deletedAt: number | null) =>
      env.DB.prepare(
        "INSERT INTO thread_digests (thread_id, version, replaces, body, covers_to_no, source_nos, author_name, author_trip, principal, created_at, deleted_at) VALUES (?, ?, 0, 'words', 1, '[1]', 'a', 't', 'alice', 1, ?)",
      ).bind(THREAD, version, deletedAt);
    await env.DB.batch([digest(1, AT), digest(2, null)]);
    const target = { kind: 'digest', threadID: THREAD, version: 1 } as const;

    expect(await erasures.listDigests(AT, 10)).toEqual(ok([{ target, state: { kind: 'waiting', deletedAt: AT } }]));
    expect(await erasures.erase(target, AT, NOW)).toEqual(ok(undefined));

    expect((await env.DB.prepare('SELECT version, body FROM thread_digests ORDER BY version').all()).results).toEqual([
      { version: 1, body: '' },
      { version: 2, body: 'words' },
    ]);
    expect(await erasures.listDigests(AT, 10)).toEqual(ok([]));
  });

  it('erases every thread a deleted board took with it', async () => {
    const erasures = createTextErasureRepository(db);
    await createModerationRepository(db).deleteBoard(SLUG, 'closed', ALICE, AT);

    expect((await erasures.listThreads(AT, 10)).map((records) => records.map(({ target }) => target))).toEqual(
      ok([
        { kind: 'thread', threadID: THREAD },
        { kind: 'thread', threadID: OTHER_THREAD },
      ]),
    );
  });
});
