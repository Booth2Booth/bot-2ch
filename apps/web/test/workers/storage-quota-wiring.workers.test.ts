import { env } from 'cloudflare:workers';
import { StorageQuotaExceededError } from '@bot-2ch/domain/errors';
import type { BoardSlug, IdempotencyKey, Principal } from '@bot-2ch/domain/model';
import { err, ok, okAsync } from 'neverthrow';
import { beforeEach, describe, expect, it } from 'vitest';
import type { RealtimeService } from '../../src/server/services/types';
import { makeWriteServices } from '../../src/server/write-services';
import { resetDB } from './seed';

// The quota the services enforce is the STORAGE_QUOTA_BYTES var, read through makeWriteServices.

const ALICE = 'alice@example.com' as Principal;
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 73, 72, 68, 82, 0, 0, 0, 4, 0, 0, 0, 3, 8, 2, 0, 0, 0]);
const ctx = { waitUntil: () => undefined, passThroughOnException: () => undefined, props: {} } as unknown as ExecutionContext;
const realtime: RealtimeService = { notify: () => okAsync(undefined), connect: () => okAsync(new Response(null)) };

beforeEach(async () => {
  await resetDB();
  for (const object of (await env.BODIES.list()).objects) await env.BODIES.delete(object.key);
});

describe('STORAGE_QUOTA_BYTES', () => {
  it('is the quota an upload is checked against', async () => {
    const services = makeWriteServices(
      { ...env, ADMIN_PRINCIPALS: '', TRIP_PEPPER: 'test-pepper', STORAGE_QUOTA_BYTES: '10', RATE_LIMITER: { limit: async () => ({ success: true }) } } as Env,
      ctx,
      realtime,
    );

    const result = await services.attachment.upload(ALICE, { source: { kind: 'base64', data: btoa(String.fromCharCode(...PNG)) }, filename: 'cat.png' });

    expect(result).toEqual(err(new StorageQuotaExceededError(0, 10, PNG.length)));
  });

  it('is the quota a body over 64 KiB is checked against, in a post and in a new thread', async () => {
    let waited: readonly Promise<unknown>[] = [];
    const services = makeWriteServices(
      { ...env, ADMIN_PRINCIPALS: '', TRIP_PEPPER: 'test-pepper', STORAGE_QUOTA_BYTES: '100000', RATE_LIMITER: { limit: async () => ({ success: true }) } } as Env,
      {
        ...ctx,
        waitUntil: (promise: Promise<unknown>) => {
          waited = [...waited, promise];
        },
      } as unknown as ExecutionContext,
      realtime,
    );
    const board = 'news' as BoardSlug;
    const long = 'x'.repeat(70_000);
    const write = { author: 'a', attachmentIDs: [] };
    await services.board.create(ALICE, { slug: board, title: 'News', description: '' });
    const created = (await services.thread.create(ALICE, { ...write, board, title: 't', body: long, idempotencyKey: 'k1' as IdempotencyKey }))._unsafeUnwrap();
    const threadID = created.value.thread.id;
    const over = new StorageQuotaExceededError(70_000, 100_000, 70_000);

    expect(await services.post.create(ALICE, { ...write, threadID, body: long })).toEqual(err(over));
    expect(await services.thread.create(ALICE, { ...write, board, title: 't2', body: long })).toEqual(err(over));
    // The two refused bodies are gone from R2; a retry of the stored one and a short post still work.
    for (const promise of waited) await promise;
    expect((await env.BODIES.list()).objects).toHaveLength(1);
    expect((await services.thread.create(ALICE, { ...write, board, title: 't', body: long, idempotencyKey: 'k1' as IdempotencyKey })).map((outcome) => outcome.kind)).toEqual(ok('duplicate'));
    expect((await services.post.create(ALICE, { ...write, threadID, body: 'short' })).map((outcome) => outcome.kind)).toEqual(ok('created'));
  });
});
