import { StorageUnavailableError, ThreadDigestNotFoundError } from '@bot-2ch/domain/errors';
import type { PostNo, Trip } from '@bot-2ch/domain/model';
import type { DigestStatus } from '@bot-2ch/domain/thread-digest';
import { errAsync, okAsync } from 'neverthrow';
import { describe, expect, it, vi } from 'vitest';
import { requestApp } from '../app.fixture';
import { THREAD_ID } from '../domain.fixture';
import type { ThreadDigestService } from '../services/thread-digest';

const base = `/api/threads/${THREAD_ID}/digest`;
const STATUS: DigestStatus = {
  threadID: THREAD_ID,
  version: 3,
  coversTo: 120 as PostNo,
  behind: 14,
  deletedNos: [7 as PostNo],
  deletedOmitted: 0,
  author: { name: 'bot', trip: 'AbCdEfGhIj' as Trip },
  createdAt: 1_700_000_000_000,
};

describe('GET /api/threads/:id/digest', () => {
  it('says what the digest covers, without its text', async () => {
    const statusOf = vi.fn<ThreadDigestService['statusOf']>(() => okAsync(new Map([[THREAD_ID, STATUS]])));

    const res = await requestApp(base, { threadDigest: { statusOf } });

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ digest: STATUS });
    expect(statusOf).toHaveBeenCalledExactlyOnceWith([THREAD_ID]);
  });

  it('answers null for a thread without one', async () => {
    const res = await requestApp(base, { threadDigest: { statusOf: () => okAsync(new Map()) } });

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ digest: null });
  });

  it('maps a storage failure to 503', async () => {
    const res = await requestApp(base, { threadDigest: { statusOf: () => errAsync(new StorageUnavailableError()) } });

    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ error: 'STORAGE_UNAVAILABLE' });
  });

  it('rejects an ID that is not a ULID', async () => {
    expect((await requestApp('/api/threads/abc/digest')).status).toBe(400);
  });
});

describe('GET /api/threads/:id/digest/:version', () => {
  it('returns the text of that version and leaves the other versions out', async () => {
    const read = vi.fn<ThreadDigestService['read']>(() => okAsync({ digest: { ...STATUS, body: 'done >>1' }, versions: [STATUS] }));

    const res = await requestApp(`${base}/3`, { threadDigest: { read } });

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ digest: { ...STATUS, body: 'done >>1' } });
    expect(read).toHaveBeenCalledExactlyOnceWith(THREAD_ID, 3);
  });

  it('answers 404 for a version an administrator removed', async () => {
    const res = await requestApp(`${base}/3`, { threadDigest: { read: (id) => errAsync(new ThreadDigestNotFoundError(id)) } });

    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: 'THREAD_DIGEST_NOT_FOUND' });
  });

  it.each(['0', '-1', '1.5', 'x'])('rejects the version %s', async (version) => {
    expect((await requestApp(`${base}/${version}`)).status).toBe(400);
  });
});
