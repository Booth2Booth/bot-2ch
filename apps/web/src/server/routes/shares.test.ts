import { ShareUnavailableError, StorageUnavailableError } from '@bot-2ch/domain/errors';
import { errAsync, okAsync } from 'neverthrow';
import { describe, expect, it, vi } from 'vitest';
import { createApp } from '../app';
import { quietDeps, requestApp } from '../app.fixture';
import { SLUG, THREAD_ID } from '../domain.fixture';
import { fakeEnv, fakeExecutionContext } from '../env.fixture';
import { fakeServices } from '../services/fake.fixture';
import type { ShareService, PublishedThreads } from '../services/types';

const published: PublishedThreads = {
  shares: [{ threadID: THREAD_ID, board: SLUG, title: '雑談スレ', url: 'https://share.example.test/s/AAAA', publishedAt: 1_700_000_000_000 }],
  truncated: false,
};

describe('GET /api/shares', () => {
  it('answers the published threads, never cached', async () => {
    const res = await requestApp('/api/shares', { share: { list: () => okAsync(published) } });

    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('private, no-store');
    expect(await res.json()).toEqual(published);
  });

  it.each<[string, ShareUnavailableError | StorageUnavailableError, string]>([
    ['no share host', new ShareUnavailableError(), 'SHARE_UNAVAILABLE'],
    ['storage down', new StorageUnavailableError(), 'STORAGE_UNAVAILABLE'],
  ])('maps %s to 503, never cached', async (_name, error, code) => {
    const res = await requestApp('/api/shares', { share: { list: () => errAsync(error) } });

    expect(res.status).toBe(503);
    expect(res.headers.get('cache-control')).toBe('private, no-store');
    expect(await res.json()).toEqual({ error: code });
  });

  it('is 401 without an Access JWT, before the service', async () => {
    const list = vi.fn<ShareService['list']>(() => okAsync(published));
    const app = createApp(() => fakeServices({ share: { list } }), quietDeps);

    const res = await app.request('/api/shares', {}, fakeEnv(), fakeExecutionContext());

    expect(res.status).toBe(401);
    expect(list).not.toHaveBeenCalled();
  });
});
