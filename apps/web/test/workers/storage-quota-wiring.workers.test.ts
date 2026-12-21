import { env } from 'cloudflare:workers';
import { StorageQuotaExceededError } from '@bot-2ch/domain/errors';
import type { Principal } from '@bot-2ch/domain/model';
import { err, okAsync } from 'neverthrow';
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
});
