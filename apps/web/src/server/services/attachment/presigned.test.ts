import { COMPLETE_LEASE_MS, UPLOAD_SESSION_TTL_MS } from '@bot-2ch/domain/attachment-upload';
import type { UploadSession } from '@bot-2ch/domain/attachment-upload';
import {
  AttachmentDeniedError,
  AttachmentExpiredError,
  AttachmentNotFoundError,
  AttachmentTooLargeError,
  PendingUploadLimitError,
  PrincipalBannedError,
  StorageQuotaExceededError,
  StorageUnavailableError,
  UploadInProgressError,
  UploadsUnavailableError,
  ValidationError,
} from '@bot-2ch/domain/errors';
import { ATTACHMENT_TTL_MS, LARGE_ATTACHMENT_RETENTION_MS, MAX_PENDING_UPLOADS_PER_PRINCIPAL } from '@bot-2ch/domain/limits';
import { err, errAsync, ok, okAsync, ResultAsync } from 'neverthrow';
import { describe, expect, it, vi } from 'vitest';
import type { UploadObjects, UploadRecord, UploadRepository } from '../../repositories/ports';
import type { BanGuard, WriteGuard } from '../moderation/write-guard';
import { A1, ALICE, BOB, fakeAttachments, NOW } from '../write.fixture';
import { SWEEP_BATCH } from '../sweep/drain';
import { createPresignedUploads } from './presigned';
import type { PartToSign } from './presign';

const MiB = 1024 * 1024;
const KEY = `files/${A1}`;
const QUOTA = 100 * MiB;
const LIMITS = { maxImageBytes: 50 * MiB, maxAttachmentBytes: 50 * MiB, denylist: ['exe'] };
const MP4_HEAD = Uint8Array.from([0, 0, 0, 16, ...Array.from('ftypisom', (char) => char.charCodeAt(0)), 0, 0, 2, 0]);
const EXE_HEAD = Uint8Array.from([0x4d, 0x5a, 0x90, 0]);

const record = (session: UploadSession, fields: Partial<UploadRecord> = {}): UploadRecord => ({
  id: A1,
  r2Key: KEY,
  uploadID: 'u-1',
  filename: 'demo.mp4',
  bytes: 20 * MiB,
  alt: undefined,
  masked: false,
  uploadedBy: ALICE,
  session,
  ...fields,
});

const issuedAt = (now: number): UploadSession => ({ kind: 'issued', expiresAt: now + UPLOAD_SESSION_TTL_MS });

const setup = (
  options: {
    readonly guard?: WriteGuard;
    readonly banGuard?: BanGuard;
    readonly signer?: 'none';
    readonly clock?: readonly number[];
    readonly limits?: typeof LIMITS;
    readonly quotaBytes?: number;
  } = {},
) => {
  let deferred: readonly Promise<unknown>[] = [];
  let ticks = options.clock ?? [];
  const uploads = {
    insert: vi.fn<UploadRepository['insert']>(() => okAsync('inserted')),
    require: vi.fn<UploadRepository['require']>((id) => errAsync(new AttachmentNotFoundError(id))),
    save: vi.fn<UploadRepository['save']>(() => okAsync(true)),
    listExpired: vi.fn<UploadRepository['listExpired']>(() => okAsync([])),
    listCleanupRequested: vi.fn<UploadRepository['listCleanupRequested']>(() => okAsync([])),
    cleanupFailed: vi.fn<UploadRepository['cleanupFailed']>(() => okAsync(undefined)),
  };
  const objects = {
    create: vi.fn<UploadObjects['create']>(() => okAsync('u-1')),
    complete: vi.fn<UploadObjects['complete']>(() => okAsync({ kind: 'completed' as const })),
    abort: vi.fn<UploadObjects['abort']>(() => okAsync(undefined)),
    size: vi.fn<UploadObjects['size']>(() => okAsync(20 * MiB)),
    head: vi.fn<UploadObjects['head']>(() => okAsync(MP4_HEAD)),
    sha256: vi.fn<UploadObjects['sha256']>(() => okAsync('digest')),
    delete: vi.fn<UploadObjects['delete']>(() => okAsync(undefined)),
  };
  const attachments = fakeAttachments();
  const sign = vi.fn<(part: PartToSign) => Promise<string>>(async (part) => `https://r2.example/${part.key}?partNumber=${part.partNumber}&len=${part.length}&exp=${part.expiresInSeconds}`);
  const uploadsService = createPresignedUploads({
    uploads,
    objects,
    attachments,
    signer: options.signer === 'none' ? undefined : sign,
    guard: options.guard ?? (() => okAsync(undefined)),
    banGuard: options.banGuard ?? (() => okAsync(undefined)),
    limits: options.limits ?? LIMITS,
    quota: { quotaBytes: options.quotaBytes ?? QUOTA },
    newID: () => A1,
    now: () => {
      const [next, ...rest] = ticks;
      ticks = rest;
      return next ?? NOW;
    },
    defer: (promise) => {
      deferred = [...deferred, promise];
    },
  });
  const settle = async (): Promise<void> => {
    for (const promise of deferred) await promise;
  };
  return { service: uploadsService, uploads, objects, attachments, sign, settle };
};

describe('a banned principal', () => {
  const banned = new PrincipalBannedError(ALICE);
  const calls = [
    { name: 'complete', run: ({ service }: ReturnType<typeof setup>) => service.complete(ALICE, { attachmentID: A1, parts: [{ partNumber: 1, etag: 'e1' }] }) },
    { name: 'parts', run: ({ service }: ReturnType<typeof setup>) => service.parts(ALICE, { attachmentID: A1, fromPart: 1 }) },
  ];

  it.each(calls)('is refused by $name before the session is read, with nothing changed', async ({ run }) => {
    const banGuard = vi.fn<BanGuard>(() => errAsync(banned));
    const given = setup({ banGuard });
    given.uploads.require.mockReturnValue(okAsync(record(issuedAt(NOW))));

    expect(await run(given)).toEqual(err(banned));
    expect(banGuard).toHaveBeenCalledExactlyOnceWith(ALICE);
    expect([given.uploads.require, given.uploads.save, given.objects.complete, given.sign].map((fn) => fn.mock.calls.length)).toEqual([0, 0, 0, 0]);
  });

  it.each(calls)('is all $name checks: the write limit is not spent', async ({ run }) => {
    const guard = vi.fn<WriteGuard>(() => okAsync(undefined));
    await run(setup({ guard }));
    expect(guard).not.toHaveBeenCalled();
  });
});

describe('a masked presigned upload', () => {
  it('records the mark with the session, and none when it is left out', async () => {
    const { service, uploads } = setup();

    const issued = [await service.issue(ALICE, { filename: 'demo.mp4', bytes: 20 * MiB, masked: true }), await service.issue(ALICE, { filename: 'demo.mp4', bytes: 20 * MiB })];

    expect(issued.map((result) => result._unsafeUnwrap().masked)).toEqual([true, false]);
    expect(uploads.insert.mock.calls.map(([upload]) => upload.masked)).toEqual([true, false]);
  });

  it.each([true, false])('completes into an attachment with the same mark (%s)', async (masked) => {
    const { service, uploads } = setup();
    uploads.require.mockReturnValue(okAsync(record(issuedAt(NOW), { masked })));

    expect((await service.complete(ALICE, { attachmentID: A1, parts: PARTS })).map((value) => value.masked)).toEqual(ok(masked));
  });
});

describe('the parts of a masked upload', () => {
  it.each([true, false])('say so on every page (%s)', async (masked) => {
    const { service, uploads } = setup();
    uploads.require.mockReturnValue(okAsync(record(issuedAt(NOW), { masked })));

    expect((await service.parts(ALICE, { attachmentID: A1, fromPart: 1 })).map((page) => page.masked)).toEqual(ok(masked));
  });
});

describe('issue (upload_attachment with size)', () => {
  it('creates the multipart upload, records the session, and signs one URL per part for its own key', async () => {
    const { service, uploads, objects, sign } = setup();

    const issued = await service.issue(ALICE, { filename: 'demo.mp4', bytes: 20 * MiB, alt: 'clip' });

    expect(issued).toEqual(
      ok({
        attachmentID: A1,
        partBytes: 8 * MiB,
        partCount: 3,
        expiresAt: NOW + UPLOAD_SESSION_TTL_MS,
        nextPart: null,
        masked: false,
        parts: [
          { partNumber: 1, bytes: 8 * MiB, url: `https://r2.example/${KEY}?partNumber=1&len=${8 * MiB}&exp=900` },
          { partNumber: 2, bytes: 8 * MiB, url: `https://r2.example/${KEY}?partNumber=2&len=${8 * MiB}&exp=900` },
          { partNumber: 3, bytes: 4 * MiB, url: `https://r2.example/${KEY}?partNumber=3&len=${4 * MiB}&exp=900` },
        ],
      }),
    );
    expect(objects.create).toHaveBeenCalledWith(KEY);
    expect(uploads.insert).toHaveBeenCalledWith(
      {
        id: A1,
        r2Key: KEY,
        uploadID: 'u-1',
        filename: 'demo.mp4',
        bytes: 20 * MiB,
        alt: 'clip',
        masked: false,
        uploadedBy: ALICE,
        createdAt: NOW,
        expiresAt: NOW + UPLOAD_SESSION_TTL_MS,
      },
      { quotaBytes: QUOTA },
    );
    expect(sign.mock.calls.map(([part]) => [part.key, part.uploadID])).toEqual([
      [KEY, 'u-1'],
      [KEY, 'u-1'],
      [KEY, 'u-1'],
    ]);
  });

  it('signs URLs that expire with the session, counted from now', async () => {
    const { service, sign } = setup({ clock: [NOW, NOW + 30_000] });
    await service.issue(ALICE, { filename: 'a.bin', bytes: 1 });
    expect(sign.mock.calls[0]?.[0].expiresInSeconds).toBe(870);
  });

  it('answers expired rather than sign 0 s URLs when the session ran out while it was being recorded', async () => {
    const { service, sign } = setup({ clock: [NOW, NOW + UPLOAD_SESSION_TTL_MS - 999] });
    expect((await service.issue(ALICE, { filename: 'a.bin', bytes: 1 }))._unsafeUnwrapErr()).toBeInstanceOf(AttachmentExpiredError);
    expect(sign).not.toHaveBeenCalled();
  });

  it('gives a file over 1 GiB a longer session and 64 MiB parts: 20 GiB lasts 10 hours 15 minutes', async () => {
    const GiB = 1024 * MiB;
    const { service, uploads, sign } = setup({ limits: { ...LIMITS, maxAttachmentBytes: 20 * GiB } });

    const issued = await service.issue(ALICE, { filename: 'a.bin', bytes: 20 * GiB });

    const expiresAt = NOW + 615 * 60_000;
    expect(issued._unsafeUnwrap()).toEqual(expect.objectContaining({ partBytes: 64 * MiB, partCount: 320, nextPart: 101, expiresAt }));
    expect(uploads.insert).toHaveBeenCalledWith(expect.objectContaining({ expiresAt }), { quotaBytes: QUOTA });
    expect(sign.mock.calls[0]?.[0].expiresInSeconds).toBe(615 * 60);
  });

  it('signs only the first 100 of 320 parts, in order', async () => {
    const GiB = 1024 * MiB;
    const { service, sign } = setup({ limits: { ...LIMITS, maxAttachmentBytes: 20 * GiB } });

    const parts = (await service.issue(ALICE, { filename: 'a.bin', bytes: 20 * GiB }))._unsafeUnwrap().parts;

    expect(parts.map((part) => part.partNumber)).toEqual(Array.from({ length: 100 }, (_, index) => index + 1));
    expect(sign.mock.calls.map(([part]) => [part.partNumber, part.length])).toEqual(parts.map((part) => [part.partNumber, 64 * MiB]));
  });

  it('fails closed without R2 credentials, before spending the rate limit', async () => {
    const guard = vi.fn<WriteGuard>(() => okAsync(undefined));
    const { service, objects } = setup({ signer: 'none', guard });
    expect(await service.issue(ALICE, { filename: 'a.bin', bytes: 1 })).toEqual(err(new UploadsUnavailableError()));
    expect([guard.mock.calls.length, objects.create.mock.calls.length]).toEqual([0, 0]);
  });

  it('stops at the write guard (ban, rate limit)', async () => {
    const { service, objects } = setup({ guard: (principal) => errAsync(new PrincipalBannedError(principal)) });
    expect(await service.issue(ALICE, { filename: 'a.bin', bytes: 1 })).toEqual(err(new PrincipalBannedError(ALICE)));
    expect(objects.create).not.toHaveBeenCalled();
  });

  it('refuses a denylisted name and a size over the limit before creating anything', async () => {
    const { service, objects } = setup();
    expect(await service.issue(ALICE, { filename: 'setup.exe', bytes: 1 })).toEqual(err(new AttachmentDeniedError('denylisted-extension')));
    expect(await service.issue(ALICE, { filename: 'a.bin', bytes: 50 * MiB + 1 })).toEqual(err(new AttachmentTooLargeError(50 * MiB + 1, 50 * MiB)));
    expect(await service.issue(ALICE, { filename: 'a.bin', bytes: 50 * MiB })).toEqual(ok(expect.objectContaining({ attachmentID: A1 })));
    expect(objects.create).toHaveBeenCalledOnce();
  });

  it('aborts the multipart upload when the session row cannot be written', async () => {
    const { service, uploads, objects, settle } = setup();
    uploads.insert.mockReturnValue(errAsync(new StorageUnavailableError()));
    expect(await service.issue(ALICE, { filename: 'a.bin', bytes: 1 })).toEqual(err(new StorageUnavailableError()));
    await settle();
    expect(objects.abort).toHaveBeenCalledWith(KEY, 'u-1');
  });

  it('refuses a session over the quota with what the principal stores, signs nothing and aborts the multipart upload', async () => {
    const { service, uploads, objects, attachments, sign, settle } = setup();
    uploads.insert.mockReturnValue(okAsync('overQuota'));
    attachments.usage.mockReturnValue(okAsync(90 * MiB));

    expect(await service.issue(ALICE, { filename: 'a.bin', bytes: 20 * MiB })).toEqual(err(new StorageQuotaExceededError(90 * MiB, QUOTA, 20 * MiB)));
    await settle();
    expect(attachments.usage).toHaveBeenCalledExactlyOnceWith(ALICE);
    expect(objects.abort).toHaveBeenCalledExactlyOnceWith(KEY, 'u-1');
    expect(sign).not.toHaveBeenCalled();
  });

  it('refuses one more session than may wait for a post, signs nothing and aborts the multipart upload', async () => {
    const { service, uploads, objects, attachments, sign, settle } = setup();
    uploads.insert.mockReturnValue(okAsync('tooManyPending'));

    expect(await service.issue(ALICE, { filename: 'a.bin', bytes: 1 })).toEqual(err(new PendingUploadLimitError(MAX_PENDING_UPLOADS_PER_PRINCIPAL)));
    await settle();
    expect(objects.abort).toHaveBeenCalledExactlyOnceWith(KEY, 'u-1');
    expect([attachments.usage.mock.calls, sign.mock.calls]).toEqual([[], []]);
  });

  it('aborts the multipart upload of a session over the quota even when the usage cannot be read', async () => {
    const { service, uploads, objects, attachments, settle } = setup();
    uploads.insert.mockReturnValue(okAsync('overQuota'));
    attachments.usage.mockReturnValue(errAsync(new StorageUnavailableError()));

    expect(await service.issue(ALICE, { filename: 'a.bin', bytes: 1 })).toEqual(err(new StorageUnavailableError()));
    await settle();
    expect(objects.abort).toHaveBeenCalledExactlyOnceWith(KEY, 'u-1');
  });

  it('reports a signing failure as a storage error carrying its cause', async () => {
    const { service, sign } = setup();
    const cause = new Error('no crypto');
    sign.mockRejectedValueOnce(cause);
    expect((await service.issue(ALICE, { filename: 'a.bin', bytes: 1 })).mapErr((error) => [error.constructor, error.cause])).toEqual(err([StorageUnavailableError, cause]));
  });
});

const GiB = 1024 * MiB;
const LARGE = { ...LIMITS, maxAttachmentBytes: 20 * GiB };
/** A 20 GiB session: 320 parts of 64 MiB, the last one full too. */
const large = (session: UploadSession = issuedAt(NOW)) => record(session, { bytes: 20 * GiB, filename: 'model.gguf' });

describe('parts (get_upload_parts)', () => {
  it('signs the page from from_part on, read back from the row: 301 gives the last 20 and no next page', async () => {
    const { service, uploads, sign } = setup({ limits: LARGE });
    uploads.require.mockReturnValue(okAsync(large()));

    const page = (await service.parts(ALICE, { attachmentID: A1, fromPart: 301 }))._unsafeUnwrap();

    expect({ ...page, parts: page.parts.length }).toEqual({ attachmentID: A1, partBytes: 64 * MiB, partCount: 320, expiresAt: NOW + UPLOAD_SESSION_TTL_MS, nextPart: null, masked: false, parts: 20 });
    expect(page.parts.at(0)).toEqual({ partNumber: 301, bytes: 64 * MiB, url: `https://r2.example/${KEY}?partNumber=301&len=${64 * MiB}&exp=900` });
    expect(page.parts.at(-1)?.partNumber).toBe(320);
    expect(uploads.require).toHaveBeenCalledWith(A1);
    expect(sign.mock.calls.map(([part]) => [part.key, part.uploadID])).toEqual(Array.from({ length: 20 }, () => [KEY, 'u-1']));
  });

  it('answers the same page again (a bot that lost it can ask twice)', async () => {
    const { service, uploads } = setup({ limits: LARGE });
    uploads.require.mockReturnValue(okAsync(large()));

    const first = await service.parts(ALICE, { attachmentID: A1, fromPart: 101 });
    expect(first.map((page) => [page.parts.length, page.parts[0]?.partNumber, page.nextPart])).toEqual(ok([100, 101, 201]));
    expect(await service.parts(ALICE, { attachmentID: A1, fromPart: 101 })).toEqual(first);
  });

  it('signs the last part with the rest of the file', async () => {
    const { service, uploads } = setup();
    uploads.require.mockReturnValue(okAsync(record(issuedAt(NOW))));
    expect((await service.parts(ALICE, { attachmentID: A1, fromPart: 3 })).map((page) => page.parts)).toEqual(
      ok([{ partNumber: 3, bytes: 4 * MiB, url: `https://r2.example/${KEY}?partNumber=3&len=${4 * MiB}&exp=900` }]),
    );
  });

  it('signs URLs that expire with the session: the time left, not a fresh session', async () => {
    const { service, uploads, sign } = setup({ clock: [NOW + 600_000] });
    uploads.require.mockReturnValue(okAsync(record(issuedAt(NOW))));
    await service.parts(ALICE, { attachmentID: A1, fromPart: 1 });
    expect(sign.mock.calls.map(([part]) => part.expiresInSeconds)).toEqual([300, 300, 300]);
  });

  it('signs for 1 s when exactly a second is left', async () => {
    const { service, uploads, sign } = setup({ clock: [NOW + UPLOAD_SESSION_TTL_MS - 1000] });
    uploads.require.mockReturnValue(okAsync(record(issuedAt(NOW))));
    expect((await service.parts(ALICE, { attachmentID: A1, fromPart: 1 })).isOk()).toBe(true);
    expect(sign.mock.calls.map(([part]) => part.expiresInSeconds)).toEqual([1, 1, 1]);
  });

  it('answers expired, without signing, when under a second is left (a 0 s URL is dead on arrival)', async () => {
    const { service, uploads, sign } = setup({ clock: [NOW + UPLOAD_SESSION_TTL_MS - 999] });
    uploads.require.mockReturnValue(okAsync(record(issuedAt(NOW))));
    expect(await service.parts(ALICE, { attachmentID: A1, fromPart: 1 })).toEqual(err(new AttachmentExpiredError(A1)));
    expect(sign).not.toHaveBeenCalled();
  });

  it('plans the parts from the recorded size, even after the limit was lowered', async () => {
    const { service, uploads } = setup();
    uploads.require.mockReturnValue(okAsync(large()));
    expect((await service.parts(ALICE, { attachmentID: A1, fromPart: 1 })).map((page) => [page.partCount, page.nextPart])).toEqual(ok([320, 101]));
  });

  it.each([0, 321])('refuses from_part %s, outside 1..320, without signing', async (fromPart) => {
    const { service, uploads, sign } = setup({ limits: LARGE });
    uploads.require.mockReturnValue(okAsync(large()));
    expect(await service.parts(ALICE, { attachmentID: A1, fromPart })).toEqual(err(new ValidationError([{ path: 'from_part', message: 'give a part number from 1 to 320' }])));
    expect(sign).not.toHaveBeenCalled();
  });

  it.each<{ name: string; session: UploadSession }>([
    { name: 'a live session', session: issuedAt(NOW) },
    { name: 'a rejected one', session: { kind: 'rejected', rejection: { kind: 'denied', reason: 'size-mismatch' }, cleanup: 'done' } },
    { name: 'a verified one', session: { kind: 'verified' } },
  ])('hides another principal’s upload ($name)', async ({ session }) => {
    const { service, uploads, sign } = setup();
    uploads.require.mockReturnValue(okAsync(record(session)));
    expect(await service.parts(BOB, { attachmentID: A1, fromPart: 1 })).toEqual(err(new AttachmentNotFoundError(A1)));
    expect(sign).not.toHaveBeenCalled();
  });

  it('answers not found for an id with no session', async () => {
    const { service } = setup();
    expect(await service.parts(ALICE, { attachmentID: A1, fromPart: 1 })).toEqual(err(new AttachmentNotFoundError(A1)));
  });

  it.each<{ name: string; session: UploadSession; expected: unknown }>([
    { name: 'completing', session: { kind: 'completing', since: NOW, expiresAt: NOW + UPLOAD_SESSION_TTL_MS }, expected: new UploadInProgressError(A1) },
    { name: 'issued, at its expiry', session: { kind: 'issued', expiresAt: NOW }, expected: new AttachmentExpiredError(A1) },
    { name: 'expired', session: { kind: 'expired', cleanup: 'done' }, expected: new AttachmentExpiredError(A1) },
    { name: 'rejected', session: { kind: 'rejected', rejection: { kind: 'denied', reason: 'size-mismatch' }, cleanup: 'requested' }, expected: new AttachmentDeniedError('size-mismatch') },
    {
      name: 'rejected over the quota',
      session: { kind: 'rejected', rejection: { kind: 'overQuota', usedBytes: 5, quotaBytes: 9 }, cleanup: 'done' },
      expected: new StorageQuotaExceededError(5, 9, 20 * MiB),
    },
    { name: 'verified', session: { kind: 'verified' }, expected: new ValidationError([{ path: 'attachment_id', message: 'this upload is already complete; post the attachment_id' }]) },
  ])('answers a $name session from the row, moving nothing', async ({ session, expected }) => {
    const { service, uploads, objects, sign, settle } = setup();
    uploads.require.mockReturnValue(okAsync(record(session)));
    expect(await service.parts(ALICE, { attachmentID: A1, fromPart: 1 })).toEqual(err(expected));
    await settle();
    expect([uploads.save.mock.calls.length, objects.abort.mock.calls.length, objects.delete.mock.calls.length, sign.mock.calls.length]).toEqual([0, 0, 0, 0]);
  });

  it('fails closed without R2 credentials', async () => {
    const { service, uploads } = setup({ signer: 'none' });
    uploads.require.mockReturnValue(okAsync(record(issuedAt(NOW))));
    expect(await service.parts(ALICE, { attachmentID: A1, fromPart: 1 })).toEqual(err(new UploadsUnavailableError()));
  });

  it('reports a signing failure as a storage error carrying its cause', async () => {
    const { service, uploads, sign } = setup();
    uploads.require.mockReturnValue(okAsync(record(issuedAt(NOW))));
    const cause = new Error('no crypto');
    sign.mockRejectedValueOnce(cause);
    expect((await service.parts(ALICE, { attachmentID: A1, fromPart: 1 })).mapErr((error) => [error.constructor, error.cause])).toEqual(err([StorageUnavailableError, cause]));
  });
});

const PARTS = [
  { partNumber: 1, etag: 'e1' },
  { partNumber: 2, etag: 'e2' },
  { partNumber: 3, etag: 'e3' },
];

const video = {
  id: A1,
  kind: 'video',
  filename: 'demo.mp4',
  mime: 'video/mp4',
  masked: false,
  bytes: 20 * MiB,
  sha256: 'digest',
  createdAt: NOW,
  retainUntil: null,
  state: { kind: 'pending', expiresAt: NOW + ATTACHMENT_TTL_MS },
  width: null,
  height: null,
} as const;

const claimed = (since: number = NOW): UploadSession => ({ kind: 'completing', since, expiresAt: NOW + UPLOAD_SESSION_TTL_MS });

describe('complete (complete_attachment_upload)', () => {
  it('claims, completes the multipart upload, checks the object and records it as verified with its attachments row', async () => {
    const { service, uploads, objects } = setup();
    uploads.require.mockReturnValue(okAsync(record(issuedAt(NOW))));

    expect(await service.complete(ALICE, { attachmentID: A1, parts: PARTS })).toEqual(ok(video));
    expect(uploads.save.mock.calls).toEqual([
      [A1, issuedAt(NOW), claimed(), NOW, undefined],
      [A1, claimed(), { kind: 'verified' }, NOW, { attachment: video, r2Key: KEY, uploadedBy: ALICE }],
    ]);
    expect(objects.complete).toHaveBeenCalledWith(KEY, 'u-1', PARTS);
    expect(objects.head).toHaveBeenCalledWith(KEY, 64 * 1024);
  });

  it('verifies a file that fills a lowered quota exactly, not counting its own reservation', async () => {
    const { service, uploads, attachments } = setup();
    uploads.require.mockReturnValue(okAsync(record(issuedAt(NOW))));
    attachments.usage.mockReturnValue(okAsync(QUOTA - 20 * MiB));

    expect(await service.complete(ALICE, { attachmentID: A1, parts: PARTS })).toEqual(ok(video));
    expect(attachments.usage).toHaveBeenCalledExactlyOnceWith(ALICE, A1);
  });

  it('rejects a file 1 B over a lowered quota as overQuota and cleans the object up', async () => {
    const { service, uploads, objects, attachments, settle } = setup();
    uploads.require.mockReturnValue(okAsync(record(issuedAt(NOW))));
    attachments.usage.mockReturnValue(okAsync(QUOTA - 20 * MiB + 1));
    const rejection = { kind: 'overQuota', usedBytes: QUOTA - 20 * MiB + 1, quotaBytes: QUOTA } as const;

    expect(await service.complete(ALICE, { attachmentID: A1, parts: PARTS })).toEqual(err(new StorageQuotaExceededError(QUOTA - 20 * MiB + 1, QUOTA, 20 * MiB)));
    await settle();
    expect(uploads.save.mock.calls.slice(0, 2)).toEqual([
      [A1, issuedAt(NOW), claimed(), NOW, undefined],
      [A1, claimed(), { kind: 'rejected', rejection, cleanup: 'requested' }, NOW, undefined],
    ]);
    expect(objects.delete).toHaveBeenCalledWith(KEY);
  });

  it('fails like any other check when the usage cannot be read: the claim stays until its lease runs out', async () => {
    const { service, uploads, attachments } = setup();
    uploads.require.mockReturnValue(okAsync(record(issuedAt(NOW))));
    attachments.usage.mockReturnValue(errAsync(new StorageUnavailableError()));

    expect(await service.complete(ALICE, { attachmentID: A1, parts: PARTS })).toEqual(err(new StorageUnavailableError()));
    expect(uploads.save.mock.calls.map(([, , to]) => to.kind)).toEqual(['completing']);
  });

  it('answers a session rejected over the quota with the size it declared', async () => {
    const { service, uploads } = setup();
    uploads.require.mockReturnValue(okAsync(record({ kind: 'rejected', rejection: { kind: 'overQuota', usedBytes: 5, quotaBytes: 9 }, cleanup: 'done' })));
    expect(await service.complete(ALICE, { attachmentID: A1, parts: PARTS })).toEqual(err(new StorageQuotaExceededError(5, 9, 20 * MiB)));
  });

  it('hides another principal’s upload', async () => {
    const { service, uploads } = setup();
    uploads.require.mockReturnValue(okAsync(record(issuedAt(NOW))));
    expect(await service.complete(BOB, { attachmentID: A1, parts: PARTS })).toEqual(err(new AttachmentNotFoundError(A1)));
    expect(uploads.save).not.toHaveBeenCalled();
  });

  it('answers a retry of a verified upload with the same attachment, without touching R2', async () => {
    const { service, uploads, objects, attachments } = setup();
    uploads.require.mockReturnValue(okAsync(record({ kind: 'verified' })));
    attachments.require.mockReturnValue(okAsync({ id: A1, r2Key: KEY, lifecycle: { kind: 'pending', expiresAt: NOW, uploadedBy: ALICE, retainUntil: null }, attachment: video }));

    expect(await service.complete(ALICE, { attachmentID: A1, parts: PARTS })).toEqual(ok(video));
    expect([uploads.save.mock.calls.length, objects.complete.mock.calls.length]).toEqual([0, 0]);
  });

  it('answers a retry of a verified upload whose row is gone (swept, deleted) as not found', async () => {
    const { service, uploads, attachments } = setup();
    uploads.require.mockReturnValue(okAsync(record({ kind: 'verified' })));
    attachments.require.mockReturnValue(okAsync({ id: A1, r2Key: KEY, lifecycle: { kind: 'swept', object: 'done' }, attachment: undefined }));
    expect(await service.complete(ALICE, { attachmentID: A1, parts: PARTS })).toEqual(err(new AttachmentNotFoundError(A1)));
  });

  it.each<{ name: string; session: UploadSession; expected: unknown }>([
    { name: 'rejected', session: { kind: 'rejected', rejection: { kind: 'denied', reason: 'size-mismatch' }, cleanup: 'done' }, expected: new AttachmentDeniedError('size-mismatch') },
    { name: 'expired', session: { kind: 'expired', cleanup: 'requested' }, expected: new AttachmentExpiredError(A1) },
    { name: 'completing within the lease', session: claimed(NOW - COMPLETE_LEASE_MS + 1), expected: new UploadInProgressError(A1) },
    { name: 'completing past its expiry, within the lease', session: { kind: 'completing', since: NOW - 1, expiresAt: NOW }, expected: new UploadInProgressError(A1) },
  ])('answers a $name session from the row', async ({ session, expected }) => {
    const { service, uploads, objects } = setup();
    uploads.require.mockReturnValue(okAsync(record(session)));
    expect(await service.complete(ALICE, { attachmentID: A1, parts: PARTS })).toEqual(err(expected));
    expect(objects.complete).not.toHaveBeenCalled();
    expect(uploads.save).not.toHaveBeenCalled();
  });

  const expiredRequested: UploadSession = { kind: 'expired', cleanup: 'requested' };

  it.each<{ name: string; session: UploadSession }>([
    { name: 'an issued session', session: { kind: 'issued', expiresAt: NOW } },
    { name: 'a dead completer’s session (lease out)', session: { kind: 'completing', since: NOW - COMPLETE_LEASE_MS, expiresAt: NOW } },
  ])('expires $name past its expiry at once, answers expired and cleans up', async ({ session }) => {
    const { service, uploads, objects, settle } = setup();
    uploads.require.mockReturnValueOnce(okAsync(record(session))).mockReturnValueOnce(okAsync(record(expiredRequested)));
    expect(await service.complete(ALICE, { attachmentID: A1, parts: PARTS })).toEqual(err(new AttachmentExpiredError(A1)));
    await settle();
    expect(uploads.save.mock.calls.map(([, from, to, now]) => [from, to, now])).toEqual([
      [session, expiredRequested, NOW],
      [expiredRequested, { kind: 'expired', cleanup: 'done' }, NOW],
    ]);
    expect([objects.abort.mock.calls, objects.delete.mock.calls, objects.complete.mock.calls.length]).toEqual([[[KEY, 'u-1']], [[KEY]], 0]);
  });

  it('answers from the row, and cleans nothing, when the inline expiry lost the race', async () => {
    const { service, uploads, objects, settle } = setup();
    uploads.require.mockReturnValueOnce(okAsync(record({ kind: 'issued', expiresAt: NOW }))).mockReturnValueOnce(okAsync(record({ kind: 'expired', cleanup: 'done' })));
    uploads.save.mockReturnValueOnce(okAsync(false));
    expect(await service.complete(ALICE, { attachmentID: A1, parts: PARTS })).toEqual(err(new AttachmentExpiredError(A1)));
    await settle();
    expect([uploads.save.mock.calls.length, objects.abort.mock.calls.length, objects.delete.mock.calls.length]).toEqual([1, 0, 0]);
  });

  it('claims a session whose completer died once the lease ran out, and finds the object already completed', async () => {
    const { service, uploads, objects } = setup();
    uploads.require.mockReturnValue(okAsync(record(claimed(NOW - COMPLETE_LEASE_MS))));
    objects.complete.mockReturnValue(okAsync({ kind: 'gone' }));

    expect(await service.complete(ALICE, { attachmentID: A1, parts: PARTS })).toEqual(ok(video));
    expect(uploads.save.mock.calls[0]?.slice(1, 3)).toEqual([claimed(NOW - COMPLETE_LEASE_MS), claimed(NOW)]);
  });

  it('re-reads the row when another call took the claim first', async () => {
    const { service, uploads, objects } = setup();
    uploads.require.mockReturnValueOnce(okAsync(record(issuedAt(NOW)))).mockReturnValueOnce(okAsync(record(claimed())));
    uploads.save.mockReturnValueOnce(okAsync(false));
    expect(await service.complete(ALICE, { attachmentID: A1, parts: PARTS })).toEqual(err(new UploadInProgressError(A1)));
    expect(objects.complete).not.toHaveBeenCalled();
  });

  it('releases the claim when the parts are wrong, so the bot can fix them', async () => {
    const { service, uploads, objects } = setup();
    uploads.require.mockReturnValue(okAsync(record(issuedAt(NOW))));
    objects.complete.mockReturnValue(okAsync({ kind: 'invalidParts', message: 'One or more of the specified parts could not be found. (10025)' }));
    expect(await service.complete(ALICE, { attachmentID: A1, parts: PARTS })).toEqual(
      err(new ValidationError([{ path: 'parts', message: 'One or more of the specified parts could not be found. (10025)' }])),
    );
    expect(uploads.save.mock.calls[1]?.slice(1, 3)).toEqual([claimed(), issuedAt(NOW)]);
  });

  it('refuses a part list that misses a part before R2 sees it, and releases the claim', async () => {
    const { service, uploads, objects } = setup();
    uploads.require.mockReturnValue(okAsync(record(issuedAt(NOW))));

    expect(await service.complete(ALICE, { attachmentID: A1, parts: PARTS.slice(0, 2) })).toEqual(err(new ValidationError([{ path: 'parts', message: 'give every part from 1 to 3 exactly once' }])));
    expect(objects.complete).not.toHaveBeenCalled();
    expect(uploads.save.mock.calls[1]?.slice(1, 3)).toEqual([claimed(), issuedAt(NOW)]);
  });

  it('hands R2 the parts in order', async () => {
    const { service, uploads, objects } = setup();
    uploads.require.mockReturnValue(okAsync(record(issuedAt(NOW))));

    await service.complete(ALICE, { attachmentID: A1, parts: PARTS.toReversed() });
    expect(objects.complete).toHaveBeenCalledWith(KEY, 'u-1', PARTS);
  });

  it('releases the claim on an R2 failure (retryable)', async () => {
    const { service, uploads, objects } = setup();
    uploads.require.mockReturnValue(okAsync(record(issuedAt(NOW))));
    objects.complete.mockReturnValue(errAsync(new StorageUnavailableError()));
    expect(await service.complete(ALICE, { attachmentID: A1, parts: PARTS })).toEqual(err(new StorageUnavailableError()));
    expect(uploads.save.mock.calls[1]?.slice(1, 3)).toEqual([claimed(), issuedAt(NOW)]);
  });

  it('gives up without calling R2 once its lease ran out', async () => {
    const { service, uploads, objects } = setup({ clock: [NOW, NOW + COMPLETE_LEASE_MS] });
    uploads.require.mockReturnValue(okAsync(record(issuedAt(NOW))));
    expect((await service.complete(ALICE, { attachmentID: A1, parts: PARTS })).mapErr((error) => [error.constructor, (error.cause as Error | undefined)?.message])).toEqual(
      err([StorageUnavailableError, 'complete ran past its lease']),
    );
    expect(objects.complete).not.toHaveBeenCalled();
  });

  it.each<{ name: string; size: number | undefined; head?: Uint8Array; filename?: string; rejection: unknown }>([
    { name: 'no object at all', size: undefined, rejection: new AttachmentDeniedError('upload-incomplete') },
    { name: 'a size other than declared', size: 20 * MiB - 1, rejection: new AttachmentDeniedError('size-mismatch') },
    { name: 'executable content', size: 20 * MiB, head: EXE_HEAD, rejection: new AttachmentDeniedError('denylisted-content', 'pe') },
  ])('rejects $name, deletes the object and aborts the upload', async ({ size, head, rejection }) => {
    const { service, uploads, objects, settle } = setup();
    uploads.require.mockReturnValue(okAsync(record(issuedAt(NOW))));
    objects.size.mockReturnValue(okAsync(size));
    if (head !== undefined) objects.head.mockReturnValue(okAsync(head));

    expect(await service.complete(ALICE, { attachmentID: A1, parts: PARTS })).toEqual(err(rejection));
    await settle();
    expect(objects.abort).toHaveBeenCalledWith(KEY, 'u-1');
    expect(objects.delete).toHaveBeenCalledWith(KEY);
    expect(objects.abort.mock.invocationCallOrder[0]).toBeLessThan(objects.delete.mock.invocationCallOrder[0] ?? 0);
    const saved = uploads.save.mock.calls.map(([, from, to]) => [from.kind, to.kind]);
    expect(saved).toEqual([
      ['issued', 'completing'],
      ['completing', 'rejected'],
      ['rejected', 'rejected'],
    ]);
    expect(objects.sha256).not.toHaveBeenCalled();
  });

  it('stores the executable format so a retry names the same header', async () => {
    const { service, uploads, objects } = setup();
    uploads.require.mockReturnValue(okAsync(record(issuedAt(NOW))));
    objects.size.mockReturnValue(okAsync(20 * MiB));
    objects.head.mockReturnValue(okAsync(EXE_HEAD));

    expect(await service.complete(ALICE, { attachmentID: A1, parts: PARTS })).toEqual(err(new AttachmentDeniedError('denylisted-content', 'pe')));
    expect(uploads.save.mock.calls[1]?.[2]).toEqual({
      kind: 'rejected',
      rejection: { kind: 'denied', reason: 'denylisted-content', format: 'pe' },
      cleanup: 'requested',
    });
  });

  it('stores an extension denial without an executable format', async () => {
    const { service, uploads, objects } = setup();
    uploads.require.mockReturnValue(okAsync(record(issuedAt(NOW), { filename: 'setup.exe' })));
    objects.size.mockReturnValue(okAsync(20 * MiB));

    expect(await service.complete(ALICE, { attachmentID: A1, parts: PARTS })).toEqual(err(new AttachmentDeniedError('denylisted-extension')));
    expect(uploads.save.mock.calls[1]?.[2]).toStrictEqual({
      kind: 'rejected',
      rejection: { kind: 'denied', reason: 'denylisted-extension' },
      cleanup: 'requested',
    });
  });

  it('rejects a too-large object (the limit dropped after issue)', async () => {
    const s = setup();
    s.uploads.require.mockReturnValue(okAsync(record(issuedAt(NOW), { bytes: 60 * MiB })));
    s.objects.size.mockReturnValue(okAsync(60 * MiB));
    const eight = Array.from({ length: 8 }, (_, index) => ({ partNumber: index + 1, etag: `e${index + 1}` }));
    expect(await s.service.complete(ALICE, { attachmentID: A1, parts: eight })).toEqual(err(new AttachmentTooLargeError(60 * MiB, 50 * MiB)));
  });

  it('answers from the row when the verdict lost the race', async () => {
    const { service, uploads, attachments } = setup();
    const theirs = { ...video, sha256: 'stored by the winner' };
    uploads.require.mockReturnValueOnce(okAsync(record(issuedAt(NOW)))).mockReturnValueOnce(okAsync(record({ kind: 'verified' })));
    uploads.save.mockReturnValueOnce(okAsync(true)).mockReturnValueOnce(okAsync(false));
    attachments.require.mockReturnValue(okAsync({ id: A1, r2Key: KEY, lifecycle: { kind: 'pending', expiresAt: NOW, uploadedBy: ALICE, retainUntil: null }, attachment: theirs }));
    expect(await service.complete(ALICE, { attachmentID: A1, parts: PARTS })).toEqual(ok(theirs));
  });

  it('answers from the row, and cleans nothing, when a rejection lost the race', async () => {
    const { service, uploads, objects, attachments, settle } = setup();
    uploads.require.mockReturnValueOnce(okAsync(record(issuedAt(NOW)))).mockReturnValueOnce(okAsync(record({ kind: 'verified' })));
    uploads.save.mockReturnValueOnce(okAsync(true)).mockReturnValueOnce(okAsync(false));
    objects.size.mockReturnValue(okAsync(undefined));
    attachments.require.mockReturnValue(okAsync({ id: A1, r2Key: KEY, lifecycle: { kind: 'pending', expiresAt: NOW, uploadedBy: ALICE, retainUntil: null }, attachment: video }));
    expect(await service.complete(ALICE, { attachmentID: A1, parts: PARTS })).toEqual(ok(video));
    await settle();
    expect([objects.abort.mock.calls.length, objects.delete.mock.calls.length]).toEqual([0, 0]);
  });

  it.each<{ name: string; abort: boolean; remove: boolean }>([
    { name: 'the abort fails (the delete still runs)', abort: false, remove: true },
    { name: 'the delete fails', abort: true, remove: false },
    { name: 'both fail', abort: false, remove: false },
  ])('keeps the rejection marked requested and notes the failure when $name (the Cron retries)', async ({ abort, remove }) => {
    const { service, uploads, objects, settle } = setup();
    uploads.require.mockReturnValue(okAsync(record(issuedAt(NOW))));
    objects.size.mockReturnValue(okAsync(undefined));
    objects.abort.mockReturnValue(abort ? okAsync(undefined) : errAsync(new StorageUnavailableError()));
    objects.delete.mockReturnValue(remove ? okAsync(undefined) : errAsync(new StorageUnavailableError()));
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    await service.complete(ALICE, { attachmentID: A1, parts: PARTS });
    await settle();
    expect([objects.abort.mock.calls, objects.delete.mock.calls]).toEqual([[[KEY, 'u-1']], [[KEY]]]);
    expect(objects.abort.mock.invocationCallOrder[0]).toBeLessThan(objects.delete.mock.invocationCallOrder[0] ?? 0);
    expect(uploads.save).toHaveBeenCalledTimes(2);
    expect(uploads.cleanupFailed.mock.calls).toEqual([[A1, NOW]]);
    expect(log).toHaveBeenCalledWith('[upload] cleanup failed', A1, expect.any(StorageUnavailableError));
    log.mockRestore();
  });

  it('notes a failed abort only after the delete has finished', async () => {
    const { service, uploads, objects, settle } = setup();
    uploads.require.mockReturnValue(okAsync(record(issuedAt(NOW))));
    objects.size.mockReturnValue(okAsync(undefined));
    objects.abort.mockReturnValue(errAsync(new StorageUnavailableError()));
    let deleted = false;
    objects.delete.mockReturnValue(
      new ResultAsync(
        (async () => {
          await new Promise((resolve) => setTimeout(resolve, 5));
          deleted = true;
          return ok(undefined);
        })(),
      ),
    );
    let deletedWhenNoted: boolean | undefined;
    uploads.cleanupFailed.mockImplementation(() => {
      deletedWhenNoted = deleted;
      return okAsync(undefined);
    });
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    await service.complete(ALICE, { attachmentID: A1, parts: PARTS });
    await settle();
    expect(deletedWhenNoted).toBe(true);
    log.mockRestore();
  });

  it('logs the cleanup failure even when noting it fails', async () => {
    const { service, uploads, objects, settle } = setup();
    uploads.require.mockReturnValue(okAsync(record(issuedAt(NOW))));
    objects.size.mockReturnValue(okAsync(undefined));
    objects.delete.mockReturnValue(errAsync(new StorageUnavailableError({ cause: new Error('delete') })));
    uploads.cleanupFailed.mockReturnValue(errAsync(new StorageUnavailableError({ cause: new Error('note') })));
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    await service.complete(ALICE, { attachmentID: A1, parts: PARTS });
    await settle();
    expect(log).toHaveBeenCalledWith('[upload] cleanup failed', A1, new StorageUnavailableError({ cause: new Error('delete') }));
    log.mockRestore();
  });
});

describe('complete of a large file', () => {
  const digestFails = (objects: ReturnType<typeof setup>['objects']) => objects.sha256.mockReturnValue(errAsync(new StorageUnavailableError({ cause: new Error('read 1 GiB whole') })));
  const allOf = (count: number) => Array.from({ length: count }, (_, index) => ({ partNumber: index + 1, etag: `e${index + 1}` }));

  it('verifies a file of 1 GiB + 1 without reading it whole: no SHA-256', async () => {
    const { service, uploads, objects } = setup({ limits: LARGE, quotaBytes: 50 * GiB });
    uploads.require.mockReturnValue(okAsync(record(issuedAt(NOW), { bytes: GiB + 1 })));
    objects.size.mockReturnValue(okAsync(GiB + 1));
    digestFails(objects);

    expect(await service.complete(ALICE, { attachmentID: A1, parts: allOf(17) })).toEqual(ok({ ...video, bytes: GiB + 1, sha256: null, retainUntil: NOW + LARGE_ATTACHMENT_RETENTION_MS }));
    expect(objects.sha256).not.toHaveBeenCalled();
  });

  it('still digests a file of exactly 1 GiB', async () => {
    const { service, uploads, objects } = setup({ limits: LARGE, quotaBytes: 50 * GiB });
    uploads.require.mockReturnValue(okAsync(record(issuedAt(NOW), { bytes: GiB })));
    objects.size.mockReturnValue(okAsync(GiB));

    expect(await service.complete(ALICE, { attachmentID: A1, parts: allOf(128) })).toEqual(ok({ ...video, bytes: GiB }));
    expect(objects.sha256).toHaveBeenCalledExactlyOnceWith(KEY);
  });

  it('checks every one of 320 parts: 319 are refused before R2, all 320 are handed over in order', async () => {
    const { service, uploads, objects } = setup({ limits: LARGE, quotaBytes: 50 * GiB });
    uploads.require.mockReturnValue(okAsync(large()));
    objects.size.mockReturnValue(okAsync(20 * GiB));
    digestFails(objects);

    expect(await service.complete(ALICE, { attachmentID: A1, parts: allOf(320).slice(1) })).toEqual(
      err(new ValidationError([{ path: 'parts', message: 'give every part from 1 to 320 exactly once' }])),
    );
    expect(objects.complete).not.toHaveBeenCalled();

    expect((await service.complete(ALICE, { attachmentID: A1, parts: allOf(320).toReversed() })).map((attachment) => [attachment.bytes, attachment.sha256])).toEqual(ok([20 * GiB, null]));
    expect(objects.complete).toHaveBeenCalledExactlyOnceWith(KEY, 'u-1', allOf(320));
  });
});

describe('sweep (Cron)', () => {
  it('expires sessions past their expiry and cleans them up, then retries cleanups still requested', async () => {
    const { service, uploads, objects } = setup();
    const expiring = record(issuedAt(NOW - UPLOAD_SESSION_TTL_MS));
    const leftover = record({ kind: 'rejected', rejection: { kind: 'denied', reason: 'size-mismatch' }, cleanup: 'requested' }, { r2Key: 'files/other', uploadID: 'u-2' });
    uploads.listExpired.mockReturnValue(okAsync([expiring]));
    uploads.listCleanupRequested.mockReturnValue(okAsync([leftover]));

    expect(await service.sweep(NOW, NOW + 1)).toEqual(ok(0));
    expect(uploads.save.mock.calls.map(([, from, to]) => [from.kind, to])).toEqual([
      ['issued', { kind: 'expired', cleanup: 'requested' }],
      ['expired', { kind: 'expired', cleanup: 'done' }],
      ['rejected', { kind: 'rejected', rejection: { kind: 'denied', reason: 'size-mismatch' }, cleanup: 'done' }],
    ]);
    expect(objects.abort.mock.calls).toEqual([
      [KEY, 'u-1'],
      ['files/other', 'u-2'],
    ]);
    expect(objects.delete.mock.calls).toEqual([[KEY], ['files/other']]);
  });

  const manyExpired = Array.from({ length: SWEEP_BATCH }, (_, index) => record(issuedAt(NOW - UPLOAD_SESSION_TTL_MS), { id: `S${index}` as typeof A1 }));
  const manyRequested = manyExpired.map((one) => ({ ...one, session: { kind: 'expired', cleanup: 'requested' } as const }));

  it('repeats both lists while full batches come back', async () => {
    const { service, uploads } = setup();
    uploads.listExpired.mockReturnValueOnce(okAsync(manyExpired)).mockReturnValueOnce(okAsync(manyExpired.slice(1)));
    uploads.listCleanupRequested.mockReturnValueOnce(okAsync(manyRequested));

    expect(await service.sweep(NOW, NOW + 1)).toEqual(ok(0));
    expect(uploads.listExpired.mock.calls).toEqual([
      [NOW, SWEEP_BATCH],
      [NOW, SWEEP_BATCH],
    ]);
    expect(uploads.listCleanupRequested.mock.calls).toEqual([[SWEEP_BATCH], [SWEEP_BATCH]]);
  });

  it('runs one batch of each list once the deadline is past', async () => {
    const { service, uploads } = setup();
    uploads.listExpired.mockReturnValue(okAsync(manyExpired));
    uploads.listCleanupRequested.mockReturnValue(okAsync(manyRequested));

    expect(await service.sweep(NOW, NOW)).toEqual(ok(0));
    expect([uploads.listExpired.mock.calls.length, uploads.listCleanupRequested.mock.calls.length]).toEqual([1, 1]);
  });

  it('leaves a session another writer moved, and counts failures of both lists without stopping', async () => {
    const { service, uploads, objects } = setup();
    const other = 'other' as typeof A1;
    uploads.listExpired.mockReturnValue(okAsync([record(issuedAt(NOW - UPLOAD_SESSION_TTL_MS)), record(issuedAt(NOW - UPLOAD_SESSION_TTL_MS), { id: other })]));
    uploads.listCleanupRequested.mockReturnValue(okAsync([record({ kind: 'expired', cleanup: 'requested' }, { id: other })]));
    uploads.save.mockReturnValueOnce(okAsync(false)).mockReturnValueOnce(errAsync(new StorageUnavailableError()));
    objects.abort.mockReturnValue(errAsync(new StorageUnavailableError()));
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    expect(await service.sweep(NOW, NOW + 1)).toEqual(ok(2));
    expect(log.mock.calls.map(([message, id]) => [message, id])).toEqual([
      ['[sweeper] expired upload failed', other],
      ['[sweeper] upload cleanup failed', other],
    ]);
    log.mockRestore();
  });

  it('notes a failed cleanup so the next run tries the others first', async () => {
    const { service, uploads, objects } = setup();
    uploads.listCleanupRequested.mockReturnValue(okAsync([record({ kind: 'expired', cleanup: 'requested' })]));
    objects.delete.mockReturnValue(errAsync(new StorageUnavailableError()));
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    expect(await service.sweep(NOW, NOW + 1)).toEqual(ok(1));
    expect(uploads.cleanupFailed.mock.calls).toEqual([[A1, NOW]]);
    expect(uploads.save).not.toHaveBeenCalled();
    log.mockRestore();
  });

  it('does not expire a session that is still live', async () => {
    const { service, uploads } = setup();
    uploads.listExpired.mockReturnValue(okAsync([record(issuedAt(NOW))]));
    expect(await service.sweep(NOW, NOW + 1)).toEqual(ok(0));
    expect(uploads.save).not.toHaveBeenCalled();
  });

  it('fails as a whole when a listing fails', async () => {
    const { service, uploads } = setup();
    uploads.listExpired.mockReturnValue(errAsync(new StorageUnavailableError()));
    expect(await service.sweep(NOW, NOW + 1)).toEqual(err(new StorageUnavailableError()));
  });
});
