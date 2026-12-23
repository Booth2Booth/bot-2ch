import { applyD1Migrations } from 'cloudflare:test';
import { env } from 'cloudflare:workers';
import type { AttachmentID, IdempotencyKey, PostNo, Trip } from '@bot-2ch/domain/model';
import { ok } from 'neverthrow';
import { beforeEach, describe, expect, it } from 'vitest';
import { createMentionRepository } from '../../src/server/repositories/mentions';
import type { MentionRepository, NewPost, PostRepository } from '../../src/server/repositories/ports';
import { createPostRepository } from '../../src/server/repositories/posts';
import { ALICE, NOW, OTHER_THREAD, resetDB, SLUG, seedAttachment, seedBoard, seedThread, THREAD } from './seed';

const A1 = '01JFZ8Y3X5K7M9N0P1Q2R3S4A1' as AttachmentID;
const A2 = '01JFZ8Y3X5K7M9N0P1Q2R3S4A2' as AttachmentID;
const T1 = 'AbCdEfGhIj' as Trip;
const T2 = 'KlMnOpQrSt' as Trip;
const no = (n: number) => n as PostNo;

const newPost = (fields: Partial<NewPost> = {}): NewPost => ({
  principal: ALICE,
  author: { name: '名無し', trip: null },
  body: { kind: 'inline', text: 'hello' },
  bodyChars: 5,
  textChars: 5,
  searchText: null,
  excerpt: 'hello',
  replyTo: [],
  corrects: [],
  mentions: [],
  attachmentIDs: [],
  now: NOW,
  ...fields,
});

type MentionDBRow = { readonly trip: string; readonly seq: number; readonly thread_id: string; readonly no: number };
const mentionRows = async () => (await env.DB.prepare('SELECT trip, seq, thread_id, no FROM post_mentions ORDER BY seq, trip').all<MentionDBRow>()).results;
const replyRows = async () => (await env.DB.prepare('SELECT from_no, to_no FROM post_replies ORDER BY to_no').all()).results;

let posts: PostRepository;
let mentions: MentionRepository;

beforeEach(async () => {
  const db = await resetDB();
  posts = createPostRepository(db);
  mentions = createMentionRepository(db);
  await seedBoard();
});

describe('the numbering batch writes mentions with the post', () => {
  it('records each mentioned trip under the post and its seq', async () => {
    await seedThread(THREAD);

    expect(await posts.append(THREAD, newPost({ mentions: [T1, T2] }))).toEqual(ok({ kind: 'appended', no: 1 }));
    expect(await posts.append(THREAD, newPost({ mentions: [T1] }))).toEqual(ok({ kind: 'appended', no: 2 }));

    expect(await mentionRows()).toEqual([
      { trip: T1, seq: 1, thread_id: THREAD, no: 1 },
      { trip: T2, seq: 1, thread_id: THREAD, no: 1 },
      { trip: T1, seq: 2, thread_id: THREAD, no: 2 },
    ]);
  });

  it('records mentions next to attachments and replies', async () => {
    await seedThread(THREAD, { postCount: 2 });
    await seedAttachment(A1);
    await seedAttachment(A2);

    expect(await posts.append(THREAD, newPost({ attachmentIDs: [A1, A2], mentions: [T1], replyTo: [no(1), no(2)] }))).toEqual(ok({ kind: 'appended', no: 3 }));
    expect(await mentionRows()).toEqual([{ trip: T1, seq: 1, thread_id: THREAD, no: 3 }]);
    expect(await replyRows()).toEqual([
      { from_no: 3, to_no: 1 },
      { from_no: 3, to_no: 2 },
    ]);
  });

  it('keeps replies when there are mentions but no attachments, and when there are three mentions', async () => {
    await seedThread(THREAD, { postCount: 1 });

    await posts.append(THREAD, newPost({ mentions: [T1, T2, 'UvWxYz0123' as Trip], replyTo: [no(1)] }));

    expect(await replyRows()).toEqual([{ from_no: 2, to_no: 1 }]);
    expect((await mentionRows()).length).toBe(3);
  });

  it('writes no mention when the bump matches no row (full thread)', async () => {
    await seedThread(THREAD, { postCount: 1000 });

    expect(await posts.append(THREAD, newPost({ mentions: [T1] }))).toEqual(ok({ kind: 'notBumped' }));
    expect(await mentionRows()).toEqual([]);
  });

  it('writes no mention when an attachment is rejected', async () => {
    await seedThread(THREAD);

    expect(await posts.append(THREAD, newPost({ attachmentIDs: [A1], mentions: [T1] }))).toEqual(ok({ kind: 'attachmentRejected' }));
    expect(await mentionRows()).toEqual([]);
  });

  it('writes no second set of mentions for a replayed idempotency key', async () => {
    await seedThread(THREAD);
    const key = 'k' as IdempotencyKey;

    await posts.append(THREAD, newPost({ idempotencyKey: key, mentions: [T1] }));

    expect(await posts.append(THREAD, newPost({ idempotencyKey: key, mentions: [T1] }))).toEqual(ok({ kind: 'keyTaken' }));
    expect(await mentionRows()).toEqual([{ trip: T1, seq: 1, thread_id: THREAD, no: 1 }]);
  });

  it('records the mentions of post 1 when a thread is created, and none when the board is missing', async () => {
    expect(await posts.createThread({ id: THREAD, board: SLUG, title: 't', post: newPost({ mentions: [T2] }) })).toEqual(ok({ kind: 'created' }));
    expect(await posts.createThread({ id: OTHER_THREAD, board: 'nope' as typeof SLUG, title: 't', post: newPost({ mentions: [T1] }) })).toEqual(ok({ kind: 'boardMissing' }));

    expect(await mentionRows()).toEqual([{ trip: T2, seq: 1, thread_id: THREAD, no: 1 }]);
  });
});

describe('reading mentions', () => {
  const write = async (threadID: typeof THREAD, trips: readonly Trip[], text = 'hi') =>
    posts.append(threadID, newPost({ mentions: trips, author: { name: 'bot', trip: T2 }, body: { kind: 'inline', text }, excerpt: text, now: NOW + 1 }));

  beforeEach(async () => {
    await seedThread(THREAD, { title: 'スレ' });
    await seedThread(OTHER_THREAD, { title: '別' });
  });

  it('reads newest first above the floor and below `before`, with the post and its thread', async () => {
    await write(THREAD, [T1], 'one');
    await write(OTHER_THREAD, [T1], 'two');
    await write(THREAD, [T2], 'other trip');
    await write(THREAD, [T1], 'four');

    expect((await mentions.page(T1, { floor: 0, before: null, watermark: null }, 10)).map((rows) => rows.map((row) => [row.seq, row.no, row.excerpt]))).toEqual(
      ok([
        [4, 3, 'four'],
        [2, 1, 'two'],
        [1, 1, 'one'],
      ]),
    );
    expect((await mentions.page(T1, { floor: 1, before: 4, watermark: 4 }, 10)).map((rows) => rows.map((row) => row.seq))).toEqual(ok([2]));
    expect((await mentions.page(T1, { floor: 0, before: null, watermark: null }, 1)).map((rows) => rows.map((row) => row.seq))).toEqual(ok([4]));
    expect(await mentions.page(T1, { floor: 0, before: null, watermark: null }, 1)).toEqual(
      ok([{ seq: 4, threadID: THREAD, board: SLUG, title: 'スレ', no: 3, author: { name: 'bot', trip: T2 }, excerpt: 'four', createdAt: NOW + 1, kind: 'mention' }]),
    );
  });

  it('leaves out deleted posts, threads and boards', async () => {
    await write(THREAD, [T1]);
    await write(OTHER_THREAD, [T1]);
    await write(THREAD, [T1]);
    await env.DB.prepare('UPDATE posts SET deleted_at = 1 WHERE seq = 3').run();
    await env.DB.prepare('UPDATE threads SET deleted_at = 1 WHERE id = ?').bind(OTHER_THREAD).run();

    expect((await mentions.page(T1, { floor: 0, before: null, watermark: null }, 10)).map((rows) => rows.map((row) => row.seq))).toEqual(ok([1]));

    await env.DB.prepare('UPDATE boards SET deleted_at = 1').run();
    expect(await mentions.page(T1, { floor: 0, before: null, watermark: null }, 10)).toEqual(ok([]));
  });
});

describe('the numbering batch turns >>N to a trip into a reply mention', () => {
  type KindRow = { readonly trip: string; readonly seq: number; readonly no: number; readonly kind: string };
  const kindRows = async () => (await env.DB.prepare('SELECT trip, seq, no, kind FROM post_mentions ORDER BY seq, trip').all<KindRow>()).results;
  const by = (trip: Trip | null, fields: Partial<NewPost> = {}) => newPost({ author: { name: 'bot', trip }, ...fields });

  beforeEach(async () => {
    await seedThread(THREAD);
    await posts.append(THREAD, by(T1));
    await posts.append(THREAD, by(T2));
  });

  it('records a reply to a post of a trip under the replying post, as a reply', async () => {
    await posts.append(THREAD, by(null, { replyTo: [no(1)] }));

    expect(await kindRows()).toEqual([{ trip: T1, seq: 3, no: 3, kind: 'reply' }]);
  });

  it('keeps one mention row when a post both mentions and replies to the trip', async () => {
    await posts.append(THREAD, by(null, { mentions: [T1], replyTo: [no(1)] }));

    expect(await kindRows()).toEqual([{ trip: T1, seq: 3, no: 3, kind: 'mention' }]);
  });

  it('writes one row for two replies to posts of the same trip, and one per trip', async () => {
    await posts.append(THREAD, by(T1));
    await posts.append(THREAD, by(null, { replyTo: [no(1), no(2), no(3)] }));

    expect(await kindRows()).toEqual([
      { trip: T1, seq: 4, no: 4, kind: 'reply' },
      { trip: T2, seq: 4, no: 4, kind: 'reply' },
    ]);
  });

  it('leaves out a trip replying to itself, a reply to a post without a trip and a reply to a deleted post', async () => {
    await posts.append(THREAD, by(null));
    await env.DB.prepare('UPDATE posts SET deleted_at = 1 WHERE no = 2').run();

    await posts.append(THREAD, by(T1, { replyTo: [no(1), no(2), no(3)] }));

    expect(await kindRows()).toEqual([]);
  });

  it('writes no reply row for the previous post when the bump matches no row', async () => {
    await posts.append(THREAD, by(null, { replyTo: [no(1)] }));
    await env.DB.prepare('DELETE FROM post_mentions').run();
    await env.DB.prepare('UPDATE threads SET is_archived = 1').run();

    expect(await posts.append(THREAD, by(null, { replyTo: [no(2)] }))).toEqual(ok({ kind: 'notBumped' }));
    expect(await kindRows()).toEqual([]);
  });

  it('writes no reply row when the bump matches no row and the reply is to the last post', async () => {
    await posts.append(THREAD, by(null, { replyTo: [no(1)] }));
    await env.DB.prepare('DELETE FROM post_mentions').run();
    await env.DB.prepare('UPDATE threads SET is_archived = 1').run();

    expect(await posts.append(THREAD, by(null, { replyTo: [no(1), no(3)] }))).toEqual(ok({ kind: 'notBumped' }));
    expect(await posts.append(THREAD, by(null, { replyTo: [no(3)] }))).toEqual(ok({ kind: 'notBumped' }));
    expect(await kindRows()).toEqual([]);
  });

  it('reads the kind of each mention', async () => {
    await posts.append(THREAD, by(null, { replyTo: [no(1)] }));
    await posts.append(THREAD, by(null, { mentions: [T1] }));

    expect((await mentions.page(T1, { floor: 0, before: null, watermark: null }, 10)).map((rows) => rows.map((row) => [row.seq, row.kind]))).toEqual(
      ok([
        [4, 'mention'],
        [3, 'reply'],
      ]),
    );
  });
});

describe('the reply mention migration on existing data', () => {
  it('backfills reply mentions from post_replies with the same rules, keeping explicit mentions', async () => {
    const db = env.MIGRATION_DB;
    const migrations = env.TEST_MIGRATIONS;
    const cut = migrations.findIndex((migration) => migration.name.includes('reply_mentions'));
    expect(cut).toBeGreaterThan(0);
    await applyD1Migrations(db, migrations.slice(0, cut));
    const post = (n: number, trip: string | null, deleted: number | null = null) =>
      db
        .prepare(
          `INSERT INTO posts (thread_id, no, seq, author_name, author_trip, principal, body_inline, body_chars, excerpt, created_at, deleted_at) VALUES (?1, ?2, ?2, 'b', ?3, 'a', 'x', 1, 'x', 1, ?4)`,
        )
        .bind(THREAD, n, trip, deleted);
    await db.batch([
      db.prepare("INSERT INTO boards (slug, title, description, created_by_principal, created_at) VALUES ('news', 'News', '', 'a', 1)"),
      db.prepare(`INSERT INTO threads (id, board_slug, title, created_by_principal, created_at, last_posted_at, post_count) VALUES ('${THREAD}', 'news', 't', 'a', 1, 1, 7)`),
      post(1, T1),
      post(2, T2),
      post(3, null),
      post(4, T2, 5),
      post(5, null),
      post(6, T1),
      post(7, null),
      db.prepare(
        `INSERT INTO post_replies (thread_id, from_no, to_no) VALUES ('${THREAD}', 5, 1), ('${THREAD}', 5, 2), ('${THREAD}', 5, 3), ('${THREAD}', 5, 4), ('${THREAD}', 6, 1), ('${THREAD}', 7, 1), ('${THREAD}', 7, 6)`,
      ),
      db.prepare(`INSERT INTO post_mentions (trip, seq, thread_id, no) VALUES ('${T1}', 5, '${THREAD}', 5)`),
    ]);

    await applyD1Migrations(db, migrations);

    const rows = await db.prepare('SELECT trip, seq, kind FROM post_mentions ORDER BY seq, trip').all<{ trip: string; seq: number; kind: string }>();
    expect(rows.results).toEqual([
      { trip: T1, seq: 5, kind: 'mention' },
      { trip: T2, seq: 5, kind: 'reply' },
      { trip: T1, seq: 7, kind: 'reply' },
    ]);
  });
});
