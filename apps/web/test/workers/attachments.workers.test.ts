import { env } from 'cloudflare:workers';
import { AttachmentNotFoundError, StorageUnavailableError } from '@bot-2ch/domain/errors';
import { ATTACHMENT_TTL_MS, LARGE_ATTACHMENT_BYTES, LARGE_ATTACHMENT_RETENTION_MS, MAX_PENDING_UPLOADS_PER_PRINCIPAL } from '@bot-2ch/domain/limits';
import type { AttachmentID, PostNo } from '@bot-2ch/domain/model';
import { err, ok } from 'neverthrow';
import { beforeEach, describe, expect, it } from 'vitest';
import { createAttachmentRepository, EXPIRED_SQL, OBJECT_REQUESTED_SQL, pendingUploads, RETIRABLE_SQL, usedBytes } from '../../src/server/repositories/attachments';
import { createBodyStore } from '../../src/server/repositories/bodies';
import type { AttachmentRepository, BodyStore, NewPost, NewUpload, UploadRepository } from '../../src/server/repositories/ports';
import { createModerationRepository } from '../../src/server/repositories/moderation';
import { createPostRepository } from '../../src/server/repositories/posts';
import { createUploadRepository } from '../../src/server/repositories/uploads';
import { ALICE, BOB, NOW, resetDB, seedAttachment, seedBoard, seedThread, SLUG, THREAD } from './seed';

const A1 = '01JFZ8Y3X5K7M9N0P1Q2R3S4A1' as AttachmentID;
const A2 = '01JFZ8Y3X5K7M9N0P1Q2R3S4A2' as AttachmentID;
const A3 = '01JFZ8Y3X5K7M9N0P1Q2R3S4A3' as AttachmentID;

let attachments: AttachmentRepository;
let bodies: BodyStore;
let uploads: UploadRepository;
let db: Awaited<ReturnType<typeof resetDB>>;

beforeEach(async () => {
  db = await resetDB();
  attachments = createAttachmentRepository(db);
  bodies = createBodyStore(env.BODIES, db);
  uploads = createUploadRepository(db);
});

const kinds = async (ids: readonly AttachmentID[]) => (await attachments.lookup(ids)).map((records) => records.map((record) => [record.id, record.lifecycle.kind]));

describe('attachment repository', () => {
  it('inserts an image and reads it back as a pending upload', async () => {
    const image = {
      id: A1,
      kind: 'image' as const,
      filename: 'cat.png',
      mime: 'image/png',
      masked: false,
      bytes: 10,
      sha256: 'abc',
      createdAt: NOW,
      retainUntil: null,
      width: 4,
      height: 3,
      alt: 'a cat',
      state: { kind: 'pending' as const, expiresAt: NOW + ATTACHMENT_TTL_MS },
    };

    expect(await attachments.insert({ attachment: image, r2Key: 'files/x', uploadedBy: ALICE }, { quotaBytes: 10 })).toEqual(ok('inserted'));
    expect(await attachments.require(A1)).toEqual(
      ok({ id: A1, r2Key: 'files/x', lifecycle: { kind: 'pending', expiresAt: NOW + ATTACHMENT_TTL_MS, uploadedBy: ALICE, retainUntil: null }, attachment: image }),
    );
  });

  it.each([true, false])('keeps the mark for human readers (%s)', async (masked) => {
    const file = {
      id: A1,
      kind: 'file' as const,
      filename: 'a.zip',
      mime: 'application/zip',
      bytes: 1,
      sha256: 'x',
      createdAt: NOW,
      retainUntil: null,
      masked,
      state: { kind: 'pending' as const, expiresAt: NOW + ATTACHMENT_TTL_MS },
    };
    await attachments.insert({ attachment: file, r2Key: 'files/x', uploadedBy: ALICE }, { quotaBytes: 10 });

    expect((await attachments.require(A1)).map((record) => record.attachment)).toEqual(ok(file));
  });

  it('reads the lifecycle from the marks', async () => {
    await seedAttachment(A1, { attachedAt: 5 });
    await seedAttachment(A2, { sweptAt: 5, objectDeletedAt: 6 });
    await seedAttachment(A3, { attachedAt: 5, deletedAt: 7 });

    expect((await attachments.require(A1)).map((record) => [record.lifecycle, record.attachment?.state])).toEqual(
      ok([
        { kind: 'attached', attachedAt: 5, retainUntil: null },
        { kind: 'attached', attachedAt: 5 },
      ]),
    );
    expect((await attachments.require(A2)).map((record) => [record.lifecycle, record.attachment])).toEqual(ok([{ kind: 'swept', object: 'done' }, undefined]));
    expect((await attachments.require(A3)).map((record) => record.lifecycle)).toEqual(ok({ kind: 'deleted', deletedAt: 7, object: 'requested' }));
  });

  it('reports a missing id and looks up only the ids that exist', async () => {
    await seedAttachment(A1);

    expect(await attachments.require(A2)).toEqual(err(new AttachmentNotFoundError(A2)));
    expect(await kinds([A1, A2])).toEqual(ok([[A1, 'pending']]));
  });

  it('sweeps only a pending row, and marks its object once', async () => {
    await seedAttachment(A1);
    await seedAttachment(A2, { attachedAt: 3 });

    expect(await attachments.save(A1, { kind: 'swept', object: 'requested' }, NOW)).toEqual(ok(true));
    expect(await attachments.save(A1, { kind: 'swept', object: 'requested' }, NOW)).toEqual(ok(false));
    expect(await attachments.save(A2, { kind: 'swept', object: 'requested' }, NOW)).toEqual(ok(false));
    expect(await attachments.save(A1, { kind: 'swept', object: 'done' }, NOW + 1)).toEqual(ok(true));
    expect(await attachments.save(A1, { kind: 'swept', object: 'done' }, NOW + 2)).toEqual(ok(false));
    expect((await attachments.require(A1)).map((record) => record.lifecycle)).toEqual(ok({ kind: 'swept', object: 'done' }));
  });

  it('deletes a live row once, and marks its object once', async () => {
    await seedAttachment(A1, { attachedAt: 3 });
    await seedAttachment(A2, { sweptAt: 3 });

    expect(await attachments.save(A1, { kind: 'deleted', deletedAt: 9, object: 'requested' }, NOW)).toEqual(ok(true));
    expect(await attachments.save(A1, { kind: 'deleted', deletedAt: 9, object: 'requested' }, NOW)).toEqual(ok(false));
    expect(await attachments.save(A2, { kind: 'deleted', deletedAt: 9, object: 'requested' }, NOW)).toEqual(ok(false));
    expect(await attachments.save(A2, { kind: 'deleted', deletedAt: 9, object: 'done' }, NOW)).toEqual(ok(false));
    expect(await attachments.save(A1, { kind: 'deleted', deletedAt: 9, object: 'done' }, NOW)).toEqual(ok(true));
    expect((await attachments.require(A1)).map((record) => record.lifecycle)).toEqual(ok({ kind: 'deleted', deletedAt: 9, object: 'done' }));
  });

  it('never saves a live state', async () => {
    await seedAttachment(A1);

    expect(await attachments.save(A1, { kind: 'attached', attachedAt: 1, retainUntil: null }, NOW)).toEqual(ok(false));
    expect(await attachments.save(A1, { kind: 'pending', expiresAt: 1, uploadedBy: ALICE, retainUntil: null }, NOW)).toEqual(ok(false));
  });

  it('lists expired pending uploads and rows whose object is still requested', async () => {
    await seedAttachment(A1, { createdAt: NOW - ATTACHMENT_TTL_MS });
    await seedAttachment(A2, { createdAt: NOW - ATTACHMENT_TTL_MS + 1 });
    await seedAttachment(A3, { createdAt: 0, deletedAt: 4 });
    await seedAttachment('01JFZ8Y3X5K7M9N0P1Q2R3S4A4', { createdAt: 0, sweptAt: 4, objectDeletedAt: 5 });

    expect((await attachments.listExpired(NOW, 10)).map((records) => records.map((record) => record.id))).toEqual(ok([A1]));
    expect((await attachments.listObjectRequested(10)).map((records) => records.map((record) => record.id))).toEqual(ok([A3]));
  });

  it('finds the attachments of a post and of a thread in order', async () => {
    await seedBoard();
    await seedThread(THREAD);
    for (const id of [A1, A2, A3]) await seedAttachment(id);
    const posts = createPostRepository(db);
    const post = {
      principal: ALICE,
      author: { name: 'a', trip: null },
      body: { kind: 'inline' as const, text: 'x' },
      bodyChars: 1,
      textChars: 1,
      searchText: null,
      excerpt: 'x',
      replyTo: [],
      corrects: [],
      mentions: [],
      now: NOW,
    };
    await posts.append(THREAD, { ...post, attachmentIDs: [A2, A1] });
    await posts.append(THREAD, { ...post, attachmentIDs: [A3] });

    expect((await attachments.ofPost(THREAD, 1 as PostNo)).map((records) => records.map((record) => record.id))).toEqual(ok([A2, A1]));
    expect((await attachments.ofThread(THREAD)).map((records) => records.map((record) => record.id))).toEqual(ok([A2, A1, A3]));
  });
});

describe('body store', () => {
  it('puts, reads and deletes a body', async () => {
    expect(await bodies.put('bodies/a', 'ながい本文')).toEqual(ok(undefined));
    expect(await bodies.get('bodies/a')).toEqual(ok('ながい本文'));
    expect(await bodies.delete('bodies/a')).toEqual(ok(undefined));
    expect((await bodies.get('bodies/a')).isErr()).toBe(true);
  });

  it('tells a missing body from an R2 that does not answer, which get does not', async () => {
    const outage = new Error('R2 is down');
    const broken = createBodyStore({ get: async () => Promise.reject(outage) } as unknown as R2Bucket, db);
    await bodies.put('bodies/a', 'ながい本文');

    expect(await bodies.find('bodies/a')).toEqual(ok('ながい本文'));
    expect(await bodies.find('bodies/gone')).toEqual(ok(undefined));
    expect((await broken.find('bodies/a'))._unsafeUnwrapErr()).toMatchObject({ code: 'STORAGE_UNAVAILABLE', cause: outage });

    const missing = (await bodies.get('bodies/gone'))._unsafeUnwrapErr();
    expect(missing).toBeInstanceOf(StorageUnavailableError);
    expect(missing.cause).toEqual(new Error('body object bodies/gone is missing'));
    expect((await broken.get('bodies/a'))._unsafeUnwrapErr()).toMatchObject({ code: 'STORAGE_UNAVAILABLE', cause: outage });
  });

  it('lists bodies/ page by page with their upload time', async () => {
    await env.BODIES.put('other/x', 'no');
    for (const key of ['bodies/a', 'bodies/b', 'bodies/c']) await bodies.put(key, key);

    const first = (await bodies.list(undefined, 2))._unsafeUnwrap();
    expect(first.objects.map((object) => object.key)).toEqual(['bodies/a', 'bodies/b']);
    expect(first.objects[0]?.uploadedAt).toBeGreaterThan(0);
    expect(first.more).toBe(true);
    const second = (await bodies.list('bodies/b', 2))._unsafeUnwrap();
    expect(second).toEqual({ objects: [expect.objectContaining({ key: 'bodies/c' })], more: false });
  });

  it('keeps the walk mark in D1: read, overwrite and clear', async () => {
    expect(await bodies.readMark()).toEqual(ok(undefined));
    await bodies.writeMark('bodies/b');
    await bodies.writeMark('bodies/c');
    expect(await bodies.readMark()).toEqual(ok('bodies/c'));
    await bodies.writeMark(undefined);
    expect(await bodies.readMark()).toEqual(ok(undefined));
  });

  it('tells which keys a post references', async () => {
    await seedBoard();
    await seedThread(THREAD);
    const posts = createPostRepository(db);
    await posts.append(THREAD, {
      principal: ALICE,
      author: { name: 'a', trip: null },
      body: { kind: 'r2', key: 'bodies/used', bytes: 1, quota: { quotaBytes: 1 } },
      bodyChars: 1,
      textChars: 1,
      searchText: null,
      excerpt: 'x',
      replyTo: [],
      corrects: [],
      mentions: [],
      attachmentIDs: [],
      now: NOW,
    });

    expect(await bodies.referenced(['bodies/used', 'bodies/orphan'])).toEqual(ok(new Set(['bodies/used'])));
    expect(await bodies.referenced([])).toEqual(ok(new Set()));
  });
});

/** An attachment_uploads row of `bytes` and the given marks (a rejected one carries a rejection). */
const seedUpload = async (
  id: string,
  bytes: number,
  marks: { readonly by?: string; readonly verifiedAt?: number; readonly rejectedAt?: number; readonly expiredAt?: number; readonly cleanedAt?: number } = {},
) => {
  await env.DB.prepare(
    `INSERT INTO attachment_uploads (id, r2_key, upload_id, filename, bytes, alt, uploaded_by_principal, created_at, expires_at, verified_at, rejected_at, rejection, expired_at, cleaned_at)
     VALUES (?, ?, 'u', 'f.bin', ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?)`,
  )
    .bind(
      id,
      `files/${id}`,
      bytes,
      marks.by ?? ALICE,
      NOW,
      NOW + 1,
      marks.verifiedAt ?? null,
      marks.rejectedAt ?? null,
      marks.rejectedAt === undefined ? null : JSON.stringify({ kind: 'denied', reason: 'size-mismatch' }),
      marks.expiredAt ?? null,
      marks.cleanedAt ?? null,
    )
    .run();
};

const file = (id: AttachmentID, bytes: number) => ({
  id,
  kind: 'file' as const,
  filename: 'model.gguf',
  mime: 'application/octet-stream',
  masked: false,
  bytes,
  sha256: '',
  createdAt: NOW,
  retainUntil: null,
  state: { kind: 'pending' as const, expiresAt: NOW + ATTACHMENT_TTL_MS },
});

/** `count` uploads of ALICE waiting for a post. */
const seedPending = async (count: number) =>
  env.DB.prepare(
    `INSERT INTO attachments (id, kind, r2_key, filename, mime, bytes, sha256, uploaded_by_principal, created_at)
     SELECT 'P' || value, 'file', 'files/P' || value, 'f', 'application/octet-stream', 1, '', ?1, ?2 FROM json_each(?3)`,
  )
    .bind(ALICE, NOW, JSON.stringify(Array.from({ length: count }, (_, index) => index)))
    .run();

const session = (id: AttachmentID, bytes: number): NewUpload => ({
  id,
  r2Key: `files/${id}`,
  uploadID: 'u',
  filename: 'f.bin',
  bytes,
  alt: undefined,
  masked: false,
  uploadedBy: ALICE,
  createdAt: NOW,
  expiresAt: NOW + 1,
});

const bodyPost = (body: NewPost['body'], principal = ALICE): NewPost => ({
  principal,
  author: { name: 'a', trip: null },
  body,
  bodyChars: 1,
  textChars: 1,
  searchText: null,
  excerpt: 'x',
  replyTo: [],
  corrects: [],
  mentions: [],
  attachmentIDs: [],
  now: NOW,
});

const ID = (n: number) => `01JFZ8Y3X5K7M9N0P1Q2R3S${String(n).padStart(3, '0')}` as AttachmentID;

describe('storage quota: used bytes per principal (design §7.5)', () => {
  it('counts stored objects and open reservations, not dropped objects, verified sessions or cleaned ones', async () => {
    await seedAttachment(ID(1), { bytes: 1 });
    await seedAttachment(ID(2), { bytes: 2, attachedAt: NOW });
    // swept, its object not deleted yet: R2 still holds it
    await seedAttachment(ID(3), { bytes: 4, sweptAt: NOW });
    await seedAttachment(ID(4), { bytes: 1000, sweptAt: NOW, objectDeletedAt: NOW });
    await seedAttachment(ID(5), { bytes: 2000, by: BOB });
    await seedUpload(ID(10), 8);
    // a rejected / expired session still waiting for its cleanup may hold an object
    await seedUpload(ID(11), 16, { rejectedAt: NOW });
    await seedUpload(ID(12), 32, { expiredAt: NOW });
    await seedUpload(ID(13), 3000, { verifiedAt: NOW });
    await seedUpload(ID(14), 4000, { expiredAt: NOW, cleanedAt: NOW });
    await seedUpload(ID(15), 5000, { by: BOB });

    expect(await attachments.usage(ALICE)).toEqual(ok(1 + 2 + 4 + 8 + 16 + 32));
    expect(await attachments.usage(ALICE, ID(10))).toEqual(ok(1 + 2 + 4 + 16 + 32));
    expect(await attachments.usage(BOB)).toEqual(ok(2000 + 5000));
    expect(await attachments.usage('nobody' as typeof ALICE)).toEqual(ok(0));
  });

  it('inserts an attachment that fills the quota exactly, and nothing 1 B over it', async () => {
    await seedAttachment(ID(1), { bytes: 40 });
    await seedUpload(ID(10), 5);

    expect(await attachments.insert({ attachment: file(ID(2), 5), r2Key: 'files/2', uploadedBy: ALICE }, { quotaBytes: 50 })).toEqual(ok('inserted'));
    expect(await attachments.insert({ attachment: file(ID(3), 1), r2Key: 'files/3', uploadedBy: ALICE }, { quotaBytes: 50 })).toEqual(ok('overQuota'));
    expect(await attachments.require(ID(3))).toEqual(err(new AttachmentNotFoundError(ID(3))));
    // another principal's quota is its own
    expect(await attachments.insert({ attachment: file(ID(4), 50), r2Key: 'files/4', uploadedBy: BOB }, { quotaBytes: 50 })).toEqual(ok('inserted'));
    expect(await attachments.usage(ALICE)).toEqual(ok(50));
  });

  it('counts the long bodies of a principal’s posts, deleted ones too, and not the ones stored without a size', async () => {
    await seedBoard();
    await seedThread(THREAD);
    const posts = createPostRepository(db);
    const long = (key: string, bytes: number, principal = ALICE) => posts.append(THREAD, bodyPost({ kind: 'r2', key, bytes, quota: { quotaBytes: 1000 } }, principal));
    await long('bodies/1', 30);
    await long('bodies/2', 12);
    await long('bodies/3', 500, BOB);
    await long('bodies/4', 700);
    await posts.append(THREAD, bodyPost({ kind: 'inline', text: 'short' }));
    await env.DB.prepare('UPDATE posts SET deleted_at = 1 WHERE no = 2').run();
    await env.DB.prepare('UPDATE posts SET body_r2_bytes = NULL WHERE no = 4').run();
    await seedAttachment(ID(1), { bytes: 5 });
    await seedUpload(ID(10), 2);

    expect(await attachments.usage(ALICE)).toEqual(ok(30 + 12 + 5 + 2));
    expect(await attachments.usage(ALICE, ID(10))).toEqual(ok(30 + 12 + 5));
    // An upload has only the room the bodies leave.
    expect(await attachments.insert({ attachment: file(ID(2), 2), r2Key: 'files/2', uploadedBy: ALICE }, { quotaBytes: 50 })).toEqual(ok('overQuota'));
    expect(await attachments.insert({ attachment: file(ID(3), 1), r2Key: 'files/3', uploadedBy: ALICE }, { quotaBytes: 50 })).toEqual(ok('inserted'));
  });

  it('sums the used bytes from three covering indexes, never from the tables', async () => {
    const used = usedBytes(ALICE);
    const plan = await env.DB.prepare(`EXPLAIN QUERY PLAN SELECT ${used.sql}`)
      .bind(...used.params)
      .all<{ detail: string }>();
    const steps = plan.results.map((row) => row.detail).filter((detail) => /^(SEARCH|SCAN) (posts|attach)/.test(detail));
    expect(steps.map((detail) => /COVERING INDEX (\w+)/.exec(detail)?.[1])).toEqual(expect.arrayContaining(['posts_body_bytes_idx', 'attachments_principal_idx', 'attachment_uploads_principal_idx']));
    expect(steps).toHaveLength(3);
  });

  it('keeps at most the pending cap of uploads without a post, open sessions included, and says so', async () => {
    const quota = { quotaBytes: 1000 };
    const insert = (n: number, by = ALICE) => attachments.insert({ attachment: file(ID(n), 1), r2Key: `files/${n}`, uploadedBy: by }, quota);
    // None of these waits for a post: attached, swept, deleted, cleaned, verified.
    await seedAttachment(ID(1), { bytes: 1, attachedAt: NOW });
    await seedAttachment(ID(2), { bytes: 1, sweptAt: NOW });
    await seedAttachment(ID(3), { bytes: 1, deletedAt: NOW });
    await seedUpload(ID(4), 1, { expiredAt: NOW, cleanedAt: NOW });
    await seedUpload(ID(5), 1, { verifiedAt: NOW });
    await seedUpload(ID(6), 1);
    await seedPending(MAX_PENDING_UPLOADS_PER_PRINCIPAL - 2);

    expect(await insert(10)).toEqual(ok('inserted'));
    expect(await insert(11)).toEqual(ok('tooManyPending'));
    expect(await uploads.insert(session(ID(12), 1), quota)).toEqual(ok('tooManyPending'));
    expect(await attachments.require(ID(11))).toEqual(err(new AttachmentNotFoundError(ID(11))));
    // Another principal has its own count, and a full quota is still told apart.
    expect(await insert(13, BOB)).toEqual(ok('inserted'));
    expect(await attachments.insert({ attachment: file(ID(14), 1000), r2Key: 'files/14', uploadedBy: BOB }, quota)).toEqual(ok('overQuota'));

    // Posting one makes room for one.
    await env.DB.prepare('UPDATE attachments SET attached_at = 1 WHERE id = ?').bind(ID(10)).run();
    expect(await uploads.insert(session(ID(15), 1), quota)).toEqual(ok('inserted'));
    expect(await insert(16)).toEqual(ok('tooManyPending'));
  });

  it('gives the last place to only one of two uploads made at once', async () => {
    const quota = { quotaBytes: 1000 };
    await seedPending(MAX_PENDING_UPLOADS_PER_PRINCIPAL - 1);

    const [direct, presigned] = await Promise.all([attachments.insert({ attachment: file(ID(1), 1), r2Key: 'files/1', uploadedBy: ALICE }, quota), uploads.insert(session(ID(2), 1), quota)]);
    expect([direct.unwrapOr('inserted'), presigned.unwrapOr('inserted')].toSorted()).toEqual(['inserted', 'tooManyPending']);
  });

  it('turns a verified session into its attachment at the cap: the count does not move', async () => {
    const quota = { quotaBytes: 1000 };
    await uploads.insert(session(ID(1), 1), quota);
    await seedPending(MAX_PENDING_UPLOADS_PER_PRINCIPAL - 1);
    const from = { kind: 'issued', expiresAt: NOW + 1 } as const;

    expect(await uploads.save(ID(1), from, { kind: 'verified' }, NOW, { attachment: file(ID(1), 1), r2Key: 'files/1', uploadedBy: ALICE })).toEqual(ok(true));
    expect((await attachments.require(ID(1))).map((record) => record.lifecycle.kind)).toEqual(ok('pending'));
    expect(await uploads.insert(session(ID(2), 1), quota)).toEqual(ok('tooManyPending'));
  });

  it('counts the pending uploads and lists the expired ones from partial indexes of unattached rows alone', async () => {
    const pending = pendingUploads(ALICE);
    const planOf = async (sql: string, params: readonly (string | number)[]) =>
      (
        await env.DB.prepare(`EXPLAIN QUERY PLAN ${sql}`)
          .bind(...params)
          .all<{ detail: string }>()
      ).results.map((row) => row.detail);
    const count = (await planOf(`SELECT ${pending.sql}`, pending.params)).filter((detail) => /^(SEARCH|SCAN) attach/.test(detail));
    expect(count.map((detail) => /INDEX (\w+)/.exec(detail)?.[1])).toEqual(expect.arrayContaining(['attachments_waiting_idx', 'attachment_uploads_principal_idx']));
    expect(count).toHaveLength(2);
    expect((await planOf(EXPIRED_SQL, [NOW, 10])).join()).toContain('SEARCH attachments USING INDEX attachments_expiry_idx (created_at<?)');
  });

  it('writes retain_until only for a file over 1 GiB (created_at + 30 days)', async () => {
    const quota = { quotaBytes: 4 * LARGE_ATTACHMENT_BYTES };
    await attachments.insert({ attachment: file(ID(1), LARGE_ATTACHMENT_BYTES), r2Key: 'files/1', uploadedBy: ALICE }, quota);
    await attachments.insert({ attachment: file(ID(2), LARGE_ATTACHMENT_BYTES + 1), r2Key: 'files/2', uploadedBy: ALICE }, quota);

    const rows = await env.DB.prepare('SELECT id, retain_until, retired_at FROM attachments ORDER BY id').all();
    expect(rows.results).toEqual([
      { id: ID(1), retain_until: null, retired_at: null },
      { id: ID(2), retain_until: NOW + LARGE_ATTACHMENT_RETENTION_MS, retired_at: null },
    ]);
  });
});

describe('retention: retiring files over 1 GiB (design §7.6)', () => {
  const ids = async (listed: ReturnType<AttachmentRepository['listRetirable']>) => (await listed).map((records) => records.map((record) => record.id));
  const RETIRED = { kind: 'retired' as const, retiredAt: NOW, object: 'requested' as const };

  it('lists only attached, live, unretired rows whose retain_until has come, oldest retention first and up to the limit', async () => {
    await seedAttachment(ID(1), { attachedAt: 1, retainUntil: NOW });
    await seedAttachment(ID(2), { attachedAt: 1, retainUntil: NOW + 1 });
    await seedAttachment(ID(3), { retainUntil: NOW - 10 });
    await seedAttachment(ID(4), { attachedAt: 1, retainUntil: NOW - 5, deletedAt: 2 });
    await seedAttachment(ID(5), { attachedAt: 1, retainUntil: NOW - 1, retiredAt: NOW - 1 });
    await seedAttachment(ID(6), { attachedAt: 1 });
    await seedAttachment(ID(7), { attachedAt: 1, retainUntil: NOW - 3 });

    expect(await ids(attachments.listRetirable(NOW, 10))).toEqual(ok([ID(7), ID(1)]));
    expect(await ids(attachments.listRetirable(NOW, 1))).toEqual(ok([ID(7)]));
    expect(await ids(attachments.listRetirable(NOW - 4, 10))).toEqual(ok([]));
  });

  it('reads the rows through attachments_retain_idx, and the object retries still through attachments_object_idx', async () => {
    const plan = await env.DB.prepare(`EXPLAIN QUERY PLAN ${RETIRABLE_SQL}`).bind(NOW, 10).all<{ detail: string }>();
    expect(plan.results.map((row) => row.detail).join('\n')).toContain('attachments_retain_idx');
    // Deleted and swept large rows leave the index, so a run never walks past them.
    expect(await env.DB.prepare("SELECT sql FROM sqlite_master WHERE name = 'attachments_retain_idx'").first('sql')).toMatch(
      /"retain_until" IS NOT NULL AND "attachments"\."retired_at" IS NULL AND "attachments"\."deleted_at" IS NULL AND "attachments"\."swept_at" IS NULL/,
    );
    const objects = await env.DB.prepare(`EXPLAIN QUERY PLAN ${OBJECT_REQUESTED_SQL}`).bind(10).all<{ detail: string }>();
    expect(objects.results.map((row) => row.detail).join('\n')).toContain('attachments_object_idx');
    await seedAttachment(ID(1), { attachedAt: 1, retainUntil: NOW });
    expect(await ids(attachments.listRetirable(NOW, 10))).toEqual(ok([ID(1)]));
  });

  it('retires a due attached row once, guarded by its state and retain_until', async () => {
    await seedAttachment(ID(1), { attachedAt: 1, retainUntil: NOW });
    await seedAttachment(ID(2), { attachedAt: 1, retainUntil: NOW + 1 });
    await seedAttachment(ID(3), { retainUntil: NOW });
    await seedAttachment(ID(4), { attachedAt: 1, retainUntil: NOW, deletedAt: 2 });
    await seedAttachment(ID(5), { attachedAt: 1 });

    expect(await attachments.save(ID(1), RETIRED, NOW)).toEqual(ok(true));
    expect(await attachments.save(ID(1), { ...RETIRED, retiredAt: NOW + 5 }, NOW + 5)).toEqual(ok(false));
    for (const id of [ID(2), ID(3), ID(4), ID(5)]) expect(await attachments.save(id, RETIRED, NOW)).toEqual(ok(false));
    expect((await env.DB.prepare('SELECT id FROM attachments WHERE retired_at IS NOT NULL').all()).results).toEqual([{ id: ID(1) }]);
    expect(await env.DB.prepare('SELECT retired_at FROM attachments WHERE id = ?').bind(ID(1)).first('retired_at')).toBe(NOW);
  });

  it('reads a retired row back as gone: its metadata stays, with when', async () => {
    await seedAttachment(ID(1), { attachedAt: 1, retainUntil: NOW - 7, retiredAt: NOW });

    expect((await attachments.require(ID(1))).map((record) => [record.lifecycle, record.attachment?.state, record.attachment?.retainUntil, record.attachment?.filename])).toEqual(
      ok([{ kind: 'retired', retiredAt: NOW, object: 'requested' }, { kind: 'gone', goneAt: NOW }, NOW - 7, 'f.bin']),
    );
    expect((await attachments.lookup([ID(1)])).map((records) => records.map((record) => record.attachment?.state.kind))).toEqual(ok(['gone']));
  });

  it('lets moderation win over retention: a retired row moves to deleted, keeping its object mark', async () => {
    await seedAttachment(ID(1), { attachedAt: 1, retainUntil: NOW, retiredAt: NOW });
    await seedAttachment(ID(2), { attachedAt: 1, retainUntil: NOW, retiredAt: NOW, objectDeletedAt: NOW });

    expect(await attachments.save(ID(1), { kind: 'deleted', deletedAt: NOW + 1, object: 'requested' }, NOW + 1)).toEqual(ok(true));
    expect(await attachments.save(ID(2), { kind: 'deleted', deletedAt: NOW + 1, object: 'done' }, NOW + 1)).toEqual(ok(true));
    expect(await attachments.save(ID(2), { kind: 'deleted', deletedAt: NOW + 2, object: 'done' }, NOW + 2)).toEqual(ok(false));
    expect((await env.DB.prepare('SELECT id, deleted_at, object_deleted_at FROM attachments ORDER BY id').all()).results).toEqual([
      { id: ID(1), deleted_at: NOW + 1, object_deleted_at: null },
      { id: ID(2), deleted_at: NOW + 1, object_deleted_at: NOW },
    ]);
    expect((await attachments.lookup([ID(1), ID(2)])).map((records) => records.map((record) => [record.lifecycle, record.attachment]))).toEqual(
      ok([
        [{ kind: 'deleted', deletedAt: NOW + 1, object: 'requested' }, undefined],
        [{ kind: 'deleted', deletedAt: NOW + 1, object: 'done' }, undefined],
      ]),
    );
    expect(await ids(attachments.listObjectRequested(10))).toEqual(ok([ID(1)]));
  });

  it('never marks a live row deleted-and-done without its delete', async () => {
    await seedAttachment(ID(1), { attachedAt: 1 });
    await seedAttachment(ID(2), { attachedAt: 1, retainUntil: NOW, retiredAt: NOW });

    expect(await attachments.save(ID(1), { kind: 'deleted', deletedAt: NOW, object: 'done' }, NOW)).toEqual(ok(false));
    expect(await attachments.save(ID(2), { kind: 'deleted', deletedAt: NOW, object: 'done' }, NOW)).toEqual(ok(false));
    expect(await env.DB.prepare('SELECT COUNT(*) AS n FROM attachments WHERE deleted_at IS NOT NULL OR object_deleted_at IS NOT NULL').first('n')).toBe(0);
  });

  it.each([
    { name: 'delete_post', remove: () => createModerationRepository(db).deletePost(THREAD, 1 as PostNo, 'x', ALICE, NOW + 1) },
    { name: 'delete_thread', remove: () => createModerationRepository(db).deleteThread(THREAD, 'x', ALICE, NOW + 1) },
    { name: 'delete_board', remove: () => createModerationRepository(db).deleteBoard(SLUG, 'x', ALICE, NOW + 1) },
  ])('$name marks the attachments of what it deletes, a retired one included (moderation wins)', async ({ remove }) => {
    await seedBoard();
    await seedThread(THREAD);
    await seedAttachment(ID(1));
    await seedAttachment(ID(2));
    const post = {
      principal: ALICE,
      author: { name: 'a', trip: null },
      body: { kind: 'inline' as const, text: 'x' },
      bodyChars: 1,
      textChars: 1,
      searchText: null,
      excerpt: 'x',
      replyTo: [],
      corrects: [],
      mentions: [],
      now: NOW,
    };
    await createPostRepository(db).append(THREAD, { ...post, attachmentIDs: [ID(1), ID(2)] });
    await env.DB.prepare('UPDATE attachments SET retain_until = ?1, retired_at = ?1 WHERE id = ?2').bind(NOW, ID(2)).run();

    expect((await remove()).isOk()).toBe(true);
    expect((await env.DB.prepare('SELECT id, deleted_at FROM attachments ORDER BY id').all()).results).toEqual([
      { id: ID(1), deleted_at: NOW + 1 },
      { id: ID(2), deleted_at: NOW + 1 },
    ]);
  });

  it('retries the object of a retired row until it is marked done, and then stops counting it in the quota', async () => {
    await seedAttachment(ID(1), { attachedAt: 1, retainUntil: NOW, retiredAt: NOW, bytes: 40 });

    expect(await ids(attachments.listObjectRequested(10))).toEqual(ok([ID(1)]));
    expect(await attachments.usage(ALICE)).toEqual(ok(40));
    expect(await attachments.save(ID(1), { ...RETIRED, object: 'done' }, NOW + 9)).toEqual(ok(true));
    expect(await attachments.save(ID(1), { ...RETIRED, object: 'done' }, NOW + 10)).toEqual(ok(false));
    expect(await env.DB.prepare('SELECT object_deleted_at FROM attachments WHERE id = ?').bind(ID(1)).first('object_deleted_at')).toBe(NOW + 9);
    expect(await ids(attachments.listObjectRequested(10))).toEqual(ok([]));
    expect(await attachments.usage(ALICE)).toEqual(ok(0));
  });
});
