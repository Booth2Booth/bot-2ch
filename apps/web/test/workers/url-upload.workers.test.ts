import { env } from 'cloudflare:workers';
import { AttachmentDeniedError, AttachmentTooLargeError, StorageQuotaExceededError, StorageUnavailableError, UploadsUnavailableError } from '@bot-2ch/domain/errors';
import type { Principal } from '@bot-2ch/domain/model';
import { err, errAsync, ok, okAsync } from 'neverthrow';
import { describe, expect, it } from 'vitest';
import { createAttachmentRepository } from '../../src/server/repositories/attachments';
import { createFileStore } from '../../src/server/repositories/files';
import { createAttachmentService, fileKey } from '../../src/server/services/attachment/index';
import type { FetchPorts } from '../../src/server/services/attachment/fetcher';
import { resetDB, seedAttachment } from './seed';

// url uploads through the real FILES bucket (FixedLengthStream + DigestStream) with a scripted origin: the
// declared-length body is piped through watchSource, an encoded body is read up front, a body that does not
// match its declared length is refused.

const ALICE = 'alice@example.com' as Principal;
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 73, 72, 68, 82, 0, 0, 0, 4, 0, 0, 0, 3, 8, 2, 0, 0, 0]);
let ids = 0;
let deferred: readonly Promise<unknown>[] = [];

const settleDeferred = async (): Promise<void> => {
  const pending = deferred;
  deferred = [];
  for (const promise of pending) await promise;
};

const GiB = 1024 ** 3;

const service = async (request: FetchPorts['request'], maxAttachmentBytes: number = 2000, quotaBytes: number = 50 * GiB) => {
  const db = await resetDB();
  return createAttachmentService({
    attachments: createAttachmentRepository(db),
    files: createFileStore(env.FILES),
    fetch: { resolve: async () => ['93.184.216.34'], request, timeoutMs: 5000 },
    guard: () => okAsync(undefined),
    limits: { maxImageBytes: 1000, maxAttachmentBytes, denylist: [] },
    quota: { quotaBytes },
    newID: () => {
      ids = ids + 1;
      return `01JFZ8Y3X5K7M9N0P1Q2R3S${String(ids).padStart(3, '0')}`;
    },
    now: () => Date.now(),
    defer: (promise) => {
      deferred = [...deferred, promise];
    },
    sweep: () => okAsync(undefined),
    presigned: { issue: () => errAsync(new UploadsUnavailableError()), complete: () => errAsync(new StorageUnavailableError()), parts: () => errAsync(new StorageUnavailableError()) },
    deliver: () => errAsync(new UploadsUnavailableError()),
  });
};

const upload = async (request: FetchPorts['request'], maxAttachmentBytes?: number) =>
  (await service(request, maxAttachmentBytes)).upload(ALICE, { source: { kind: 'url', url: 'https://example.com/cat.png' }, filename: 'cat.png' });

/** The id the next upload gets. */
const nextID = () => `01JFZ8Y3X5K7M9N0P1Q2R3S${String(ids + 1).padStart(3, '0')}`;

const stored = async (id: string) => new Uint8Array(await ((await env.FILES.get(fileKey(id)))?.arrayBuffer() ?? new ArrayBuffer(0)));

describe('url upload into R2', () => {
  it('streams a declared-length body into the bucket', async () => {
    const result = await upload(async () => new Response(PNG, { headers: { 'content-length': String(PNG.length) } }));

    const attachment = result._unsafeUnwrap();
    expect([attachment.kind, attachment.bytes]).toEqual(['image', PNG.length]);
    expect(await stored(attachment.id)).toEqual(PNG);
  });

  it('reads an encoded body up front instead of trusting its content-length', async () => {
    const result = await upload(async () => new Response(PNG, { headers: { 'content-length': '7', 'content-encoding': 'gzip' } }));

    const attachment = result._unsafeUnwrap();
    expect(attachment.bytes).toBe(PNG.length);
    expect(await stored(attachment.id)).toEqual(PNG);
  });

  // A source that errors mid-body is covered by fetcher.test.ts (watchSource): an errored test-made stream is
  // reported by workerd as an unhandled rejection of the test isolate.
  it('refuses a body shorter than it declared as fetch-failed, and stores nothing', async () => {
    const id = nextID();
    expect(await upload(async () => new Response(PNG.subarray(0, 10), { headers: { 'content-length': String(PNG.length) } }))).toEqual(err(new AttachmentDeniedError('fetch-failed')));
    expect(await env.FILES.head(fileKey(id))).toBeNull();
  });

  it('stops a url source at 1 GiB however high the attachment limit is, names the per-file limit, and stores nothing', async () => {
    const id = nextID();
    const result = await upload(async () => new Response(PNG, { headers: { 'content-length': String(GiB + 1) } }), 20 * GiB);
    expect(result).toEqual(err(new AttachmentTooLargeError(GiB + 1, GiB, 20 * GiB)));
    expect(await env.FILES.head(fileKey(id))).toBeNull();
  });

  it('refuses a body longer than it declared as fetch-failed', async () => {
    expect(await upload(async () => new Response(PNG, { headers: { 'content-length': '10' } }))).toEqual(err(new AttachmentDeniedError('fetch-failed')));
  });
});

describe('storage quota on a direct upload', () => {
  const noFetch: FetchPorts['request'] = async () => new Response(null, { status: 500 });
  const base64 = btoa(String.fromCharCode(...PNG));

  it('stores a base64 file that fills the quota exactly', async () => {
    const uploads = await service(noFetch, 2000, 100 + PNG.length);
    await seedAttachment('01JFZ8Y3X5K7M9N0P1Q2R3S900', { bytes: 100, by: ALICE });
    const result = await uploads.upload(ALICE, { source: { kind: 'base64', data: base64 }, filename: 'cat.png' });
    expect(result.map((attachment) => attachment.bytes)).toEqual(ok(PNG.length));
  });

  it('refuses a base64 file 1 B over the quota and deletes the object it stored', async () => {
    const uploads = await service(noFetch, 2000, 100 + PNG.length - 1);
    await seedAttachment('01JFZ8Y3X5K7M9N0P1Q2R3S900', { bytes: 100, by: ALICE });
    const id = nextID();
    const result = await uploads.upload(ALICE, { source: { kind: 'base64', data: base64 }, filename: 'cat.png' });
    expect(result).toEqual(err(new StorageQuotaExceededError(100, 100 + PNG.length - 1, PNG.length)));
    await settleDeferred();
    expect(await env.FILES.head(fileKey(id))).toBeNull();
    expect(await env.DB.prepare('SELECT COUNT(*) AS n FROM attachments WHERE id = ?').bind(id).first('n')).toBe(0);
  });
});
