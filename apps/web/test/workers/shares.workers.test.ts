import { env } from 'cloudflare:workers';
import type { AttachmentID, ThreadID } from '@bot-2ch/domain/model';
import type { ShareToken } from '@bot-2ch/domain/share-token';
import { ok } from 'neverthrow';
import { beforeEach, describe, expect, it } from 'vitest';
import type { NewShare, ShareRepository } from '../../src/server/repositories/ports';
import { createShareRepository } from '../../src/server/repositories/shares';
import { ALICE, BOB, NOW, OTHER_THREAD, resetDB, seedAttachment, seedBoard, seedThread, SLUG, THREAD } from './seed';

const token = (char: string) => char.repeat(43) as ShareToken;
const FIRST = token('a');
const SECOND = token('b');
const THIRD = token('c');
const OTHER_SLUG = 'other';
const THIRD_THREAD = '01JFZ8Y3X5K7M9N0P1Q2R3S4TC' as ThreadID;

const share = (fields: Partial<NewShare> = {}): NewShare => ({ token: FIRST, threadID: THREAD, createdByPrincipal: ALICE, createdAt: NOW, ...fields });

const FILE = '01JFZ8Y3X5K7M9N0P1Q2R3S4F1' as AttachmentID;

const seedPostWith = async (threadID: string, no: number, attachmentID: string, deletedAt: number | null = null) => {
  await seedAttachment(attachmentID, { attachedAt: NOW });
  await env.DB.batch([
    env.DB.prepare(
      "INSERT INTO posts (thread_id, no, seq, author_name, principal, body_inline, body_chars, text_chars, excerpt, created_at, deleted_at) VALUES (?1, ?2, ?3, 'a', 'a', 'x', 1, 1, 'x', ?4, ?5)",
    ).bind(threadID, no, no + (threadID === THREAD ? 0 : 100), NOW, deletedAt),
    env.DB.prepare('INSERT INTO post_attachments (thread_id, no, idx, attachment_id) VALUES (?1, ?2, 0, ?3)').bind(threadID, no, attachmentID),
  ]);
};

let shares: ShareRepository;

const listedTokens = (limit = 10) => shares.list(limit).map((rows) => rows.map((row) => row.token));

beforeEach(async () => {
  shares = createShareRepository(await resetDB());
  await seedBoard();
  await seedThread(THREAD);
  await seedThread(OTHER_THREAD);
});

describe('share repository', () => {
  it('has no live share for a thread never published', async () => {
    expect(await shares.liveOf(THREAD)).toEqual(ok(null));
  });

  it('inserts a share and answers its token', async () => {
    expect(await shares.insert(share())).toEqual(ok(FIRST));
    expect(await shares.liveOf(THREAD)).toEqual(ok(FIRST));
  });

  it('keeps one live share when a second publish races the first (the partial unique index)', async () => {
    await shares.insert(share());

    expect(await shares.insert(share({ token: SECOND, createdByPrincipal: BOB, createdAt: NOW + 1 }))).toEqual(ok(FIRST));
    expect(await env.DB.prepare('SELECT token FROM thread_shares WHERE thread_id = ?1').bind(THREAD).all()).toMatchObject({ results: [{ token: FIRST }] });
  });

  it('inserts nothing for a principal banned since the guard let it through', async () => {
    await env.DB.prepare("INSERT INTO banned_principals (principal, reason, banned_by, created_at) VALUES (?1, 'spam', 'admin', ?2)").bind(BOB, NOW).run();

    expect(await shares.insert(share({ createdByPrincipal: BOB }))).toEqual(ok(null));
    expect(await shares.liveOf(THREAD)).toEqual(ok(null));
    expect(await shares.insert(share({ createdByPrincipal: ALICE }))).toEqual(ok(FIRST));
  });

  it('keeps the shares of different threads apart', async () => {
    await shares.insert(share());

    expect(await shares.insert(share({ token: SECOND, threadID: OTHER_THREAD }))).toEqual(ok(SECOND));
    expect(await shares.liveOf(THREAD)).toEqual(ok(FIRST));
    expect(await shares.liveOf(OTHER_THREAD)).toEqual(ok(SECOND));
  });

  it('revokes for good: the token stops resolving, and publishing again issues another one', async () => {
    await shares.insert(share());

    expect(await shares.revoke(THREAD, FIRST, NOW + 5)).toEqual(ok(undefined));
    expect(await shares.liveOf(THREAD)).toEqual(ok(null));
    expect(await shares.resolve(FIRST)).toEqual(ok(null));
    expect(await shares.insert(share({ token: SECOND }))).toEqual(ok(SECOND));
    expect(await shares.resolve(FIRST)).toEqual(ok(null));
    expect(await shares.resolve(SECOND)).toEqual(ok(THREAD));
  });

  it('keeps the first revocation time on a second revoke, and leaves other threads alone', async () => {
    await shares.insert(share());
    await shares.insert(share({ token: SECOND, threadID: OTHER_THREAD }));
    await shares.revoke(THREAD, FIRST, NOW + 5);

    expect(await shares.revoke(THREAD, FIRST, NOW + 9)).toEqual(ok(undefined));
    expect(await env.DB.prepare('SELECT token, revoked_at FROM thread_shares ORDER BY token').all()).toMatchObject({
      results: [
        { token: FIRST, revoked_at: NOW + 5 },
        { token: SECOND, revoked_at: null },
      ],
    });
  });

  it('leaves the newer link alive when a page revokes the older one it still shows (issue #87)', async () => {
    await shares.insert(share());
    await shares.revoke(THREAD, FIRST, NOW + 5);
    await shares.insert(share({ token: SECOND, createdByPrincipal: BOB, createdAt: NOW + 6 }));

    expect(await shares.revoke(THREAD, FIRST, NOW + 9)).toEqual(ok(undefined));
    expect(await shares.resolve(SECOND)).toEqual(ok(THREAD));
    expect(await env.DB.prepare('SELECT token, revoked_at FROM thread_shares ORDER BY token').all()).toMatchObject({
      results: [
        { token: FIRST, revoked_at: NOW + 5 },
        { token: SECOND, revoked_at: null },
      ],
    });
  });

  it('revokes nothing for a link of another thread, or one never issued', async () => {
    await shares.insert(share());
    await shares.insert(share({ token: SECOND, threadID: OTHER_THREAD }));

    expect(await shares.revoke(THREAD, SECOND, NOW + 5)).toEqual(ok(undefined));
    expect(await shares.revoke(THREAD, THIRD, NOW + 5)).toEqual(ok(undefined));
    expect(await shares.liveOf(THREAD)).toEqual(ok(FIRST));
    expect(await shares.liveOf(OTHER_THREAD)).toEqual(ok(SECOND));
  });

  it('resolves a live token to its thread, and an unknown one to nothing', async () => {
    await shares.insert(share());

    expect(await shares.resolve(FIRST)).toEqual(ok(THREAD));
    expect(await shares.resolve(SECOND)).toEqual(ok(null));
  });

  it('resolves nothing once the thread is deleted', async () => {
    await shares.insert(share());
    await env.DB.prepare('UPDATE threads SET deleted_at = ?2 WHERE id = ?1')
      .bind(THREAD, NOW + 1)
      .run();

    expect(await shares.resolve(FIRST)).toEqual(ok(null));
  });

  it('resolves nothing once the board is deleted, even while the thread row is not', async () => {
    await shares.insert(share());
    await env.DB.prepare('UPDATE boards SET deleted_at = ?2 WHERE slug = ?1')
      .bind(SLUG, NOW + 1)
      .run();

    expect(await shares.resolve(FIRST)).toEqual(ok(null));
  });

  it('lists nothing when nothing is published', async () => {
    expect(await shares.list(10)).toEqual(ok([]));
  });

  it('lists each live share with its thread, the newest publication first, and nothing of who published it', async () => {
    await seedBoard(OTHER_SLUG);
    await seedThread(THIRD_THREAD, { board: OTHER_SLUG, title: 'third' });
    await shares.insert(share({ createdAt: NOW + 2 }));
    await shares.insert(share({ token: SECOND, threadID: OTHER_THREAD, createdAt: NOW + 1 }));
    await shares.insert(share({ token: THIRD, threadID: THIRD_THREAD, createdByPrincipal: BOB, createdAt: NOW + 3 }));

    expect(await shares.list(10)).toEqual(
      ok([
        { token: THIRD, threadID: THIRD_THREAD, board: OTHER_SLUG, title: 'third', publishedAt: NOW + 3 },
        { token: FIRST, threadID: THREAD, board: SLUG, title: 't', publishedAt: NOW + 2 },
        { token: SECOND, threadID: OTHER_THREAD, board: SLUG, title: 't', publishedAt: NOW + 1 },
      ]),
    );
  });

  it('lists shares published in the same millisecond by thread id, the highest first', async () => {
    await shares.insert(share());
    await shares.insert(share({ token: SECOND, threadID: OTHER_THREAD }));

    expect(await listedTokens()).toEqual(ok([SECOND, FIRST]));
  });

  it('lists the newest shares up to the limit', async () => {
    await shares.insert(share({ createdAt: NOW + 1 }));
    await shares.insert(share({ token: SECOND, threadID: OTHER_THREAD }));

    expect(await listedTokens(1)).toEqual(ok([FIRST]));
    expect(await listedTokens(2)).toEqual(ok([FIRST, SECOND]));
  });

  it('does not list a revoked share, and lists a republished thread once with its new token', async () => {
    await shares.insert(share());
    await shares.insert(share({ token: SECOND, threadID: OTHER_THREAD }));
    await shares.revoke(THREAD, FIRST, NOW + 5);

    expect(await listedTokens()).toEqual(ok([SECOND]));
    await shares.insert(share({ token: THIRD, createdAt: NOW + 6 }));
    expect(await listedTokens()).toEqual(ok([THIRD, SECOND]));
  });

  it('does not list the share of a deleted thread', async () => {
    await shares.insert(share());
    await shares.insert(share({ token: SECOND, threadID: OTHER_THREAD }));
    await env.DB.prepare('UPDATE threads SET deleted_at = ?2 WHERE id = ?1')
      .bind(THREAD, NOW + 1)
      .run();

    expect(await listedTokens()).toEqual(ok([SECOND]));
  });

  it('does not list the share of a thread on a deleted board, even while the thread row is not deleted', async () => {
    await seedBoard(OTHER_SLUG);
    await seedThread(THIRD_THREAD, { board: OTHER_SLUG });
    await shares.insert(share());
    await shares.insert(share({ token: THIRD, threadID: THIRD_THREAD }));
    await env.DB.prepare('UPDATE boards SET deleted_at = ?2 WHERE slug = ?1')
      .bind(SLUG, NOW + 1)
      .run();

    expect(await listedTokens()).toEqual(ok([THIRD]));
  });

  it('owns an attachment of a live post of the thread only', async () => {
    await seedPostWith(THREAD, 1, FILE);
    await seedPostWith(OTHER_THREAD, 1, '01JFZ8Y3X5K7M9N0P1Q2R3S4F2');
    await seedPostWith(THREAD, 2, '01JFZ8Y3X5K7M9N0P1Q2R3S4F3', NOW + 1);

    expect(await shares.ownsAttachment(THREAD, FILE)).toEqual(ok(true));
    expect(await shares.ownsAttachment(OTHER_THREAD, FILE)).toEqual(ok(false));
    expect(await shares.ownsAttachment(THREAD, '01JFZ8Y3X5K7M9N0P1Q2R3S4F2' as AttachmentID)).toEqual(ok(false));
    expect(await shares.ownsAttachment(THREAD, '01JFZ8Y3X5K7M9N0P1Q2R3S4F3' as AttachmentID)).toEqual(ok(false));
    expect(await shares.ownsAttachment(THREAD, '01JFZ8Y3X5K7M9N0P1Q2R3S4F9' as AttachmentID)).toEqual(ok(false));
  });
});
