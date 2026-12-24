import { StorageUnavailableError } from '@bot-2ch/domain/errors';
import { env } from 'cloudflare:workers';
import type { BoardSlug, EpochMillis, PostNo, Principal, ThreadID, Trip } from '@bot-2ch/domain/model';
import type { ShareToken } from '@bot-2ch/domain/share-token';
import { ok } from 'neverthrow';
import { beforeEach, describe, expect, it } from 'vitest';
import { createDB } from '../../src/server/repositories/d1';
import { createFileStore } from '../../src/server/repositories/files';
import { createModerationRepository } from '../../src/server/repositories/moderation';
import type { ModerationRepository, NewPost, PostRepository, SearchRepository, UpdatesRepository } from '../../src/server/repositories/ports';
import { createPostRepository } from '../../src/server/repositories/posts';
import { createPushSubscriptionRepository } from '../../src/server/repositories/push';
import { createRateLimit } from '../../src/server/repositories/rate-limit';
import { createSearchRepository, createUpdatesRepository } from '../../src/server/repositories/search';
import { createShareRepository } from '../../src/server/repositories/shares';
import { ALICE, BOB, NOW, OTHER_THREAD, resetDB, SLUG, seedAttachment, seedBoard, seedThread, THREAD } from './seed';

const no = (n: number) => n as PostNo;
const THIRD_THREAD = '01JFZ8Y3X5K7M9N0P1Q2R3S4TC' as ThreadID;
let moderation: ModerationRepository;
let posts: PostRepository;
let search: SearchRepository;
let updates: UpdatesRepository;

const post = (text: string, now = NOW): NewPost => ({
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
  now,
});

beforeEach(async () => {
  const db = await resetDB();
  moderation = createModerationRepository(db);
  posts = createPostRepository(db);
  search = createSearchRepository(db);
  updates = createUpdatesRepository(db);
  await seedBoard();
  await seedThread(THREAD, { title: '雑談' });
});

describe('moderation repository', () => {
  it('bans a principal (again without error) and reads the ban', async () => {
    expect(await moderation.isBanned(BOB)).toEqual(ok(false));
    expect(await moderation.ban(BOB, 'spam', ALICE, NOW)).toEqual(ok(undefined));
    expect(await moderation.ban(BOB, 'more spam', ALICE, NOW)).toEqual(ok(undefined));
    expect(await moderation.isBanned(BOB)).toEqual(ok(true));
    expect(await moderation.isBanned('carol' as Principal)).toEqual(ok(false));
  });

  it('ends every live public link and push subscription of the banned principal, also when banned again', async () => {
    const db = createDB(env.DB);
    const shares = createShareRepository(db);
    const subscriptions = createPushSubscriptionRepository(db);
    const share = (fill: string, threadID: ThreadID, createdByPrincipal: Principal) => ({ token: fill.repeat(43) as ShareToken, threadID, createdByPrincipal, createdAt: NOW as EpochMillis });
    const subscribe = async (endpoint: string, principal: Principal) => subscriptions.upsert({ endpoint, principal, p256dh: 'p', auth: 'a' }, NOW, 10);
    await seedThread(OTHER_THREAD);
    await seedThread(THIRD_THREAD);
    await shares.insert(share('a', THREAD, BOB));
    await shares.revoke(THREAD, 'a'.repeat(43) as ShareToken, NOW + 1);
    await shares.insert(share('b', THREAD, BOB));
    await shares.insert(share('c', OTHER_THREAD, BOB));
    await shares.insert(share('d', THIRD_THREAD, ALICE));
    await subscribe('https://push.example.test/bob', BOB);
    await subscribe('https://push.example.test/alice', ALICE);

    await moderation.ban(BOB, 'spam', ALICE, NOW + 5);
    const revokedAt = async () => (await env.DB.prepare('SELECT revoked_at FROM thread_shares ORDER BY token').all<{ revoked_at: number | null }>()).results.map((row) => row.revoked_at);
    expect(await revokedAt()).toEqual([NOW + 1, NOW + 5, NOW + 5, null]);
    expect((await subscriptions.recipients(10, 0)).map(({ recipients }) => recipients.map((row) => row.principal))).toEqual(ok([ALICE]));

    // A link from before bans ended them.
    await env.DB.prepare("UPDATE thread_shares SET revoked_at = NULL WHERE thread_id = ? AND token LIKE 'b%'").bind(THREAD).run();
    await moderation.ban(BOB, 'more spam', ALICE, NOW + 9);
    expect(await revokedAt()).toEqual([NOW + 1, NOW + 9, NOW + 5, null]);
  });

  it('soft-deletes a post once, marking only its live attachments deleted in the same batch', async () => {
    const ids = ['01JFZ8Y3X5K7M9N0P1Q2R3S4A1', '01JFZ8Y3X5K7M9N0P1Q2R3S4A2', '01JFZ8Y3X5K7M9N0P1Q2R3S4A3'] as const;
    for (const id of ids) await seedAttachment(id);
    await posts.append(THREAD, { ...post('x'), attachmentIDs: [ids[0], ids[1]] as unknown as NewPost['attachmentIDs'] });
    await posts.append(THREAD, { ...post('y'), attachmentIDs: [ids[2]] as unknown as NewPost['attachmentIDs'] });
    await env.DB.prepare('UPDATE attachments SET swept_at = 1 WHERE id = ?').bind(ids[1]).run();

    expect(await moderation.deletePost(THREAD, no(1), 'spam', ALICE, 9)).toEqual(ok(true));
    const marks = (await env.DB.prepare('SELECT id, deleted_at FROM attachments ORDER BY id').all<{ id: string; deleted_at: number | null }>()).results;
    expect(marks).toEqual([
      { id: ids[0], deleted_at: 9 },
      { id: ids[1], deleted_at: null },
      { id: ids[2], deleted_at: null },
    ]);
    expect(await moderation.deletePost(THREAD, no(1), 'spam', ALICE, 10)).toEqual(ok(false));
    expect(await moderation.deletePost(THREAD, no(3), 'spam', ALICE, 9)).toEqual(ok(false));
    expect((await env.DB.prepare('SELECT deleted_at FROM attachments WHERE id = ?').bind(ids[0]).first<{ deleted_at: number }>())?.deleted_at).toBe(9);
  });

  it('soft-deletes a thread once and lists it until purged', async () => {
    expect(await moderation.deleteThread(THREAD, 'spam', ALICE, 9)).toEqual(ok(SLUG));
    expect(await moderation.deleteThread(THREAD, 'spam', ALICE, 9)).toEqual(ok(null));
    expect((await moderation.listUnpurged(10)).map((records) => records.map((record) => [record.thread.id, record.purge]))).toEqual(ok([[THREAD, 'requested']]));

    await moderation.markPurged(THREAD, 10);

    expect(await moderation.listUnpurged(10)).toEqual(ok([]));
  });

  it('soft-deletes a board with its live threads in one batch, once', async () => {
    await seedThread(OTHER_THREAD, { deletedAt: 3 });

    expect(await moderation.deleteBoard(SLUG, 'closed', ALICE, 9)).toEqual(ok([THREAD]));
    expect(await moderation.deleteBoard(SLUG, 'closed', ALICE, 9)).toEqual(ok([]));
    expect((await env.DB.prepare('SELECT deleted_at FROM boards').first<{ deleted_at: number }>())?.deleted_at).toBe(9);
  });
});

describe('moderation repository: attachments of deleted threads stop being served at once', () => {
  const ids = ['01JFZ8Y3X5K7M9N0P1Q2R3S4B1', '01JFZ8Y3X5K7M9N0P1Q2R3S4B2', '01JFZ8Y3X5K7M9N0P1Q2R3S4B3'] as const;
  const marks = async () => (await env.DB.prepare('SELECT id, deleted_at FROM attachments ORDER BY id').all<{ id: string; deleted_at: number | null }>()).results;

  beforeEach(async () => {
    for (const id of ids) await seedAttachment(id);
    await seedThread(OTHER_THREAD);
    await posts.append(THREAD, { ...post('x'), attachmentIDs: [ids[0]] as unknown as NewPost['attachmentIDs'] });
    await posts.append(THREAD, { ...post('y'), attachmentIDs: [ids[1]] as unknown as NewPost['attachmentIDs'] });
    await posts.append(OTHER_THREAD, { ...post('z'), attachmentIDs: [ids[2]] as unknown as NewPost['attachmentIDs'] });
  });

  it('deleteThread marks every live attachment of the thread deleted in the same batch, once', async () => {
    await env.DB.prepare('UPDATE attachments SET swept_at = 1 WHERE id = ?').bind(ids[1]).run();

    expect(await moderation.deleteThread(THREAD, 'spam', ALICE, 9)).toEqual(ok(SLUG));
    expect(await marks()).toEqual([
      { id: ids[0], deleted_at: 9 },
      { id: ids[1], deleted_at: null },
      { id: ids[2], deleted_at: null },
    ]);
    expect(await moderation.deleteThread(THREAD, 'spam', ALICE, 10)).toEqual(ok(null));
    expect((await marks())[0]).toEqual({ id: ids[0], deleted_at: 9 });
  });

  it('deleteBoard marks the attachments of every thread it deletes, and leaves earlier deletions alone', async () => {
    await env.DB.prepare('UPDATE threads SET deleted_at = 3 WHERE id = ?').bind(OTHER_THREAD).run();

    expect(await moderation.deleteBoard(SLUG, 'closed', ALICE, 9)).toEqual(ok([THREAD]));
    expect(await marks()).toEqual([
      { id: ids[0], deleted_at: 9 },
      { id: ids[1], deleted_at: 9 },
      { id: ids[2], deleted_at: null },
    ]);
  });
});

describe('search repository', () => {
  beforeEach(async () => {
    await seedBoard('misc');
    await seedThread(OTHER_THREAD, { board: 'misc', title: '別' });
    await posts.append(THREAD, post('今日の雑談スレです'));
    await posts.append(THREAD, post('100%_割引'));
    await posts.append(OTHER_THREAD, post('別の雑談スレです'));
  });

  const relevance = { sort: 'relevance', limit: 10, window: 1000, checked: 2000 } as const;
  const newest = { sort: 'new', limit: 10, window: 1000, checked: 2000 } as const;
  const NOTHING = { rows: [], unchecked: null, stopped: null };
  const fts = { words: ['雑談ス'] };
  const like = (pattern: string, since = 0) => ({ patterns: [pattern], words: ['雑談'], since });

  it('matches a phrase with FTS5 across boards or in one board, best first', async () => {
    const hits = (await search.fullText(fts, {}, relevance)).map(({ rows }) => rows);
    expect(hits.map((rows) => rows.map((row) => [row.threadID, row.no, row.board, row.title]).toSorted((a, b) => String(a).localeCompare(String(b))))).toEqual(
      ok(
        [
          [OTHER_THREAD, 1, 'misc', '別'],
          [THREAD, 1, SLUG, '雑談'],
        ].toSorted((a, b) => String(a).localeCompare(String(b))),
      ),
    );
    expect(hits.map((rows) => rows.every((row) => row.score > 0))).toEqual(ok(true));
    expect((await search.fullText(fts, { board: 'misc' as BoardSlug }, relevance)).map(({ rows }) => rows.map((row) => row.threadID))).toEqual(ok([OTHER_THREAD]));
  });

  it('matches a substring of excerpts with LIKE, scoped by board and time, newest first', async () => {
    expect((await search.substring(like('%雑談%'), {}, newest)).map(({ rows }) => rows.map((row) => row.threadID))).toEqual(ok([OTHER_THREAD, THREAD]));
    expect((await search.substring(like('%雑談%'), { board: SLUG }, newest)).map(({ rows }) => rows.map((row) => row.no))).toEqual(ok([1]));
    expect(await search.substring(like('%雑談%', NOW + 1), {}, newest)).toEqual(ok(NOTHING));
  });

  it('honours the LIKE escape character', async () => {
    expect((await search.substring({ patterns: ['%0\\%\\_%'], words: ['0%_'], since: 0 }, {}, newest)).map(({ rows }) => rows.map((row) => row.no))).toEqual(ok([2]));
    expect(await search.substring({ patterns: ['%0\\_\\%%'], words: ['0_%'], since: 0 }, {}, newest)).toEqual(ok(NOTHING));
  });

  it('leaves out deleted posts, threads and boards on both paths', async () => {
    await moderation.deletePost(THREAD, no(1), 'x', ALICE, 1);
    await moderation.deleteBoard('misc' as BoardSlug, 'x', ALICE, 1);

    expect(await search.fullText(fts, {}, relevance)).toEqual(ok(NOTHING));
    expect(await search.substring(like('%雑談%'), {}, newest)).toEqual(ok(NOTHING));
  });
});

describe('updates repository', () => {
  const at = (seq: number, postsLimit: number) => ({ from: { kind: 'at', u: seq, c: seq } as const, postsLimit, callsLimit: 10 });

  it('reads posts after a seq with their thread, and the highest seq', async () => {
    await seedBoard('misc');
    await seedThread(OTHER_THREAD, { board: 'misc', title: '別' });
    await posts.append(THREAD, post('a'));
    await posts.append(OTHER_THREAD, post('b'));
    await posts.append(THREAD, { ...post('c'), author: { name: 'a', trip: 'AbCdEfGhIj' as Trip } });

    expect(await updates.whatsNew(at(1, 10))).toEqual(
      ok({
        rows: [
          { seq: 2, threadID: OTHER_THREAD, board: 'misc', title: '別', no: 1, trip: null, live: true },
          { seq: 3, threadID: THREAD, board: SLUG, title: '雑談', no: 2, trip: 'AbCdEfGhIj', live: true },
        ],
        calls: [],
        maxSeq: 3,
      }),
    );
    expect((await updates.whatsNew({ ...at(0, 1), board: SLUG })).map((changes) => [changes.rows.map((row) => row.seq), changes.maxSeq])).toEqual(ok([[1], 3]));
  });

  it('says whether each post is still live', async () => {
    await posts.append(THREAD, post('a'));
    await posts.append(THREAD, post('b'));
    await moderation.deletePost(THREAD, no(1), 'x', ALICE, 1);

    expect((await updates.whatsNew(at(0, 10))).map((changes) => changes.rows.map((row) => [row.no, row.live]))).toEqual(
      ok([
        [1, false],
        [2, true],
      ]),
    );
  });

  it('skips deleted threads and starts from 0 on an empty table', async () => {
    expect(await updates.whatsNew(at(0, 10))).toEqual(ok({ rows: [], calls: [], maxSeq: 0 }));
    await posts.append(THREAD, post('a'));
    await moderation.deleteThread(THREAD, 'x', ALICE, 1);

    expect(await updates.whatsNew(at(0, 10))).toEqual(ok({ rows: [], calls: [], maxSeq: 1 }));
  });
});

describe('file store', () => {
  const streamOf = (...chunks: readonly number[][]) =>
    new ReadableStream<Uint8Array>({
      start(controller) {
        for (const chunk of chunks) controller.enqueue(new Uint8Array(chunk));
        controller.close();
      },
    });

  it('stores a body of unknown length part by part (8 MiB parts), with its size, sha256 and head', async () => {
    const files = createFileStore(env.FILES);
    const MiB = 1024 * 1024;
    const chunk = new Uint8Array(MiB).fill(7);
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        for (let n = 0; n < 9; n = n + 1) controller.enqueue(chunk);
        controller.enqueue(new Uint8Array([1, 2, 3]));
        controller.close();
      },
    });

    const put = (await files.putCapped('files/big', body, 10 * MiB, 'application/octet-stream'))._unsafeUnwrap();

    expect(put.kind === 'stored' ? [put.bytes, put.stored.head.length, put.stored.sha256.length] : put).toEqual([9 * MiB + 3, 64 * 1024, 64]);
    const object = await env.FILES.head('files/big');
    expect(object?.size).toBe(9 * MiB + 3);
    expect(object?.etag.endsWith('-2')).toBe(true);
  });

  it('refuses a body of unknown length past the cap and keeps nothing', async () => {
    const files = createFileStore(env.FILES);

    expect(await files.putCapped('files/over', streamOf([1, 2], [3, 4]), 3, 'application/octet-stream')).toEqual(ok({ kind: 'tooLarge', bytes: 4 }));
    expect(await env.FILES.head('files/over')).toBeNull();
    expect(await files.putCapped('files/exact', streamOf([1, 2], [3]), 3, 'application/octet-stream')).toEqual(
      ok({ kind: 'stored', stored: { sha256: '039058c6f2c0cb492c533b0a4d14ef77cc0f78abccced5287d84a1a2011cfb81', head: new Uint8Array([1, 2, 3]) }, bytes: 3 }),
    );
    expect(await files.putCapped('files/empty', streamOf(), 3, 'application/octet-stream')).toEqual(ok(expect.objectContaining({ kind: 'stored', bytes: 0 })));
  });

  it('streams bytes into R2 with their sha256 and head', async () => {
    const files = createFileStore(env.FILES);

    const stored = await files.put('files/a', streamOf([0x61, 0x62], [0x63]), 3, 'text/plain');

    expect(stored).toEqual(ok({ sha256: 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad', head: new Uint8Array([0x61, 0x62, 0x63]) }));
    const object = await env.FILES.get('files/a');
    expect(await object?.text()).toBe('abc');
    expect(object?.httpMetadata?.contentType).toBe('text/plain');
    expect((await files.get('files/a', undefined)).isOk()).toBe(true);
    const part = await files.get('files/a', { offset: 1, length: 2 });
    expect(await part.asyncMap(async (body) => new Response(body).text())).toEqual(ok('bc'));
    const last = await files.get('files/a', { offset: 2, length: 1 });
    expect(await last.asyncMap(async (body) => new Response(body).text())).toEqual(ok('c'));
    expect(await files.delete('files/a')).toEqual(ok(undefined));
    expect((await files.get('files/a', undefined)).isErr()).toBe(true);
  });

  it('fails when the stream holds more bytes than declared', async () => {
    const files = createFileStore(env.FILES);

    expect((await files.put('files/b', streamOf([1, 2, 3, 4]), 3, 'application/octet-stream')).isErr()).toBe(true);
  });
});

describe('rate limit', () => {
  it('reads the binding outcome', async () => {
    const limit = createRateLimit({ limit: async () => ({ success: false }) });

    expect(await limit('k')).toEqual(ok(false));
  });

  it('turns a missing or synchronously throwing binding into a storage error, not a crash', async () => {
    expect((await createRateLimit(undefined)('k'))._unsafeUnwrapErr()).toBeInstanceOf(StorageUnavailableError);
    const throwing = {
      limit: () => {
        throw new TypeError('not a binding');
      },
    } as unknown as RateLimit;
    expect((await createRateLimit(throwing)('k'))._unsafeUnwrapErr()).toBeInstanceOf(StorageUnavailableError);
  });
});
