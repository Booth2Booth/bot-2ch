import { StorageUnavailableError, UnauthorizedError, UploadsUnavailableError } from '@bot-2ch/domain/errors';
import type { AttachmentID } from '@bot-2ch/domain/model';
import { createExecutionContext } from 'cloudflare:test';
import { env } from 'cloudflare:workers';
import { errAsync, ok, okAsync } from 'neverthrow';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../src/server/app';
import { createAttachmentRepository } from '../../src/server/repositories/attachments';
import { createDB } from '../../src/server/repositories/d1';
import { createFileStore } from '../../src/server/repositories/files';
import { createAttachmentService } from '../../src/server/services/attachment/index';
import { unimplementedServices } from '../../src/server/services/unimplemented';
import { ALICE, NOW, resetDB } from './seed';

// GET /files/:id through the app into R2's range get: 200 whole, 206 one range, 416 past the end.

const VIDEO = '01JFZ8Y3X5K7M9N0P1Q2R3S4V1' as AttachmentID;
const BYTES = new TextEncoder().encode('0123456789');

const app = createApp(
  (bindings) => ({
    ...unimplementedServices,
    attachment: createAttachmentService({
      attachments: createAttachmentRepository(createDB(bindings.DB)),
      files: createFileStore(bindings.FILES),
      fetch: { resolve: async () => [], request: async () => new Response(null), timeoutMs: 1 },
      guard: () => okAsync(undefined),
      limits: { maxImageBytes: 100, maxAttachmentBytes: 100, denylist: [] },
      quota: { quotaBytes: 1000 },
      newID: () => VIDEO,
      now: () => NOW,
      defer: () => undefined,
      sweep: () => okAsync(undefined),
      presigned: { issue: () => errAsync(new UploadsUnavailableError()), complete: () => errAsync(new StorageUnavailableError()), parts: () => errAsync(new StorageUnavailableError()) },
      deliver: () => errAsync(new UploadsUnavailableError()),
    }),
  }),
  { verifyAccessToken: () => errAsync(new UnauthorizedError()), print: () => undefined, renderPage: () => new Response('page') },
);

beforeEach(async () => {
  const db = await resetDB();
  await env.FILES.put(`files/${VIDEO}`, BYTES);
  await createAttachmentRepository(db).insert(
    {
      attachment: {
        id: VIDEO,
        kind: 'video',
        filename: 'demo.mp4',
        mime: 'video/mp4',
        masked: false,
        bytes: BYTES.length,
        sha256: 'h',
        createdAt: NOW,
        retainUntil: null,
        state: { kind: 'pending', expiresAt: NOW + 1 },
        width: null,
        height: null,
      },
      r2Key: `files/${VIDEO}`,
      uploadedBy: ALICE,
    },
    { quotaBytes: Number.MAX_SAFE_INTEGER },
  );
});

const get = (headers: Record<string, string> = {}) => app.fetch(new Request(`https://bbs.example/files/${VIDEO}`, { headers }), { ...env, ENVIRONMENT: 'development' }, createExecutionContext());

describe('GET /files/:id with Range (real R2)', () => {
  it('serves the whole video inline with Accept-Ranges', async () => {
    const res = await get();
    expect([res.status, await res.text(), res.headers.get('accept-ranges'), res.headers.get('content-type'), res.headers.get('content-disposition')]).toEqual([
      200,
      '0123456789',
      'bytes',
      'video/mp4',
      "inline; filename*=UTF-8''demo.mp4",
    ]);
  });

  it.each([
    { range: 'bytes=2-5', body: '2345', contentRange: 'bytes 2-5/10' },
    { range: 'bytes=7-', body: '789', contentRange: 'bytes 7-9/10' },
    { range: 'bytes=-3', body: '789', contentRange: 'bytes 7-9/10' },
    { range: 'bytes=8-100', body: '89', contentRange: 'bytes 8-9/10' },
  ])('206 for $range', async ({ range, body, contentRange }) => {
    const res = await get({ range });
    expect([res.status, await res.text(), res.headers.get('content-range'), res.headers.get('content-length')]).toEqual([206, body, contentRange, String(body.length)]);
  });

  it('416 for a range past the end', async () => {
    const res = await get({ range: 'bytes=10-' });
    expect([res.status, res.headers.get('content-range')]).toEqual([416, 'bytes */10']);
  });

  it('reads the stored video back as a video', async () => {
    const res = await get({ range: 'bytes=0-1,4-5' });
    expect([res.status, await res.text()]).toEqual([200, '0123456789']);
  });
});

describe('GET /files/:id of a retired file (real D1)', () => {
  it('answers 410 Gone with no body once the retention ran out, without reading R2', async () => {
    await env.DB.prepare('UPDATE attachments SET attached_at = ?, retain_until = ?, retired_at = ?, object_deleted_at = ? WHERE id = ?').bind(NOW, NOW, NOW, NOW, VIDEO).run();
    const res = await get();
    expect([res.status, await res.text(), res.headers.get('content-type'), res.headers.get('x-content-type-options')]).toEqual([410, '', null, 'nosniff']);
  });

  it('answers 404 once moderation deleted the post of a retired file (moderation wins)', async () => {
    await env.DB.prepare('UPDATE attachments SET attached_at = ?1, retain_until = ?1, retired_at = ?1, object_deleted_at = ?1, deleted_at = ?1 WHERE id = ?2').bind(NOW, VIDEO).run();
    const res = await get();
    expect([res.status, await res.json()]).toEqual([404, { error: 'ATTACHMENT_NOT_FOUND' }]);
  });
});

describe('GET /files/:id caching (real D1 + R2)', () => {
  it('tags a file that has a digest with it, cached for good', async () => {
    const res = await get();
    expect([res.headers.get('etag'), res.headers.get('cache-control')]).toEqual(['"h"', 'private, max-age=31536000, immutable']);
  });

  it("stores a file over 1 GiB without a digest ('' in D1), tags it with its id and honours If-Range with that tag", async () => {
    await env.DB.prepare("UPDATE attachments SET sha256 = '' WHERE id = ?").bind(VIDEO).run();
    const db = createDB(env.DB);
    expect((await createAttachmentRepository(db).require(VIDEO)).map((record) => record.attachment?.sha256)).toEqual(ok(null));

    const res = await get();
    expect([res.headers.get('etag'), res.headers.get('cache-control')]).toEqual([`"${VIDEO}"`, 'private, max-age=31536000, immutable']);
    expect((await get({ range: 'bytes=2-5', 'if-range': `"${VIDEO}"` })).status).toBe(206);
    expect((await get({ range: 'bytes=2-5', 'if-range': '"null"' })).status).toBe(200);
  });

  it("writes a digest-less attachment as '' and reads it back as null", async () => {
    const db = await resetDB();
    const id = '01JFZ8Y3X5K7M9N0P1Q2R3S4V2' as AttachmentID;
    const attachment = {
      id,
      kind: 'file',
      filename: 'model.gguf',
      mime: 'application/octet-stream',
      masked: false,
      bytes: 10,
      sha256: null,
      createdAt: NOW,
      retainUntil: null,
      state: { kind: 'pending', expiresAt: NOW + 1 },
    } as const;
    expect(await createAttachmentRepository(db).insert({ attachment, r2Key: `files/${id}`, uploadedBy: ALICE }, { quotaBytes: 1000 })).toEqual(ok('inserted'));
    expect(await env.DB.prepare('SELECT sha256 FROM attachments WHERE id = ?').bind(id).first('sha256')).toBe('');
    expect((await createAttachmentRepository(db).require(id)).map((record) => record.attachment?.sha256)).toEqual(ok(null));
  });
});
