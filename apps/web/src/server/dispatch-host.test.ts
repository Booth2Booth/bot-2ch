import { ShareNotFoundError } from '@bot-2ch/domain/errors';
import { errAsync, okAsync } from 'neverthrow';
import { describe, expect, it, vi } from 'vitest';
import { createApp, type RenderPage } from './app';
import { quietDeps } from './app.fixture';
import { THREAD_ID, thread, visiblePost } from './domain.fixture';
import { createHostDispatch } from './dispatch-host';
import { fakeEnv, fakeExecutionContext } from './env.fixture';
import { createShareApp } from './share-app';
import { fakeServices, type ServiceOverrides } from './services/fake.fixture';
import type { ShareService, ThreadService } from './services/types';

const TOKEN = 'AbCdEfGhIjKlMnOpQrStUvWxYz0123456789-_AbCdE';
const SHARE_HOST = 'share.example.test';
const head = { thread, posts: [visiblePost], nextAfterNo: null, nextBeforeNo: null };

const setup = (overrides: ServiceOverrides = {}) => {
  const resolve = vi.fn<ShareService['resolve']>(() => okAsync(THREAD_ID));
  const read = vi.fn<ThreadService['read']>(() => okAsync(head));
  const renderPage = vi.fn<RenderPage>(() => new Response('page'));
  const makeServices = () => fakeServices({ share: { resolve }, thread: { read }, ...overrides });
  const fetch = createHostDispatch({ app: createApp(makeServices, { ...quietDeps, renderPage }), shareApp: createShareApp(makeServices, { print: () => undefined, renderPage }) });
  // ENVIRONMENT=production (fakeEnv): Access is required on the main host.
  const env = fakeEnv({ SHARE_HOST, SHARE_RATE_LIMITER: { limit: async () => ({ success: true }) } });
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  return { resolve, read, renderPage, env, fetch: async (url: string, env_ = env) => fetch(new Request(url), env_, fakeExecutionContext()) };
};

describe('createHostDispatch', () => {
  it('serves a share on the share host without an Access token', async () => {
    const { fetch, resolve } = setup();

    const res = await fetch(`https://${SHARE_HOST}/s/${TOKEN}/api/posts`);

    expect([res.status, await res.json()]).toMatchObject([200, { thread, posts: [{ no: visiblePost.no }] }]);
    expect(resolve).toHaveBeenCalledWith(TOKEN);
  });

  it('keeps the main host behind Access: no token is a 401', async () => {
    const { fetch, read } = setup();

    const res = await fetch(`https://bbs.example.test/api/threads/${THREAD_ID}/posts`);

    expect([res.status, await res.json()]).toEqual([401, { error: 'UNAUTHORIZED' }]);
    expect(read).not.toHaveBeenCalled();
  });

  it('does not serve the share routes on the main host without Access', async () => {
    const { fetch, resolve } = setup();

    const res = await fetch(`https://bbs.example.test/s/${TOKEN}/api/posts`);

    expect(res.status).toBe(401);
    expect(resolve).not.toHaveBeenCalled();
  });

  it('does not serve the main API on the share host', async () => {
    const { fetch, read } = setup();

    const res = await fetch(`https://${SHARE_HOST}/api/threads/${THREAD_ID}/posts`);

    expect([res.status, await res.json()]).toEqual([404, { error: 'NOT_FOUND' }]);
    expect(read).not.toHaveBeenCalled();
  });

  it('matches the share host case-insensitively and trims SHARE_HOST', async () => {
    const { fetch, env } = setup();

    const res = await fetch(`https://SHARE.example.test/s/${TOKEN}/api/posts`, { ...env, SHARE_HOST: ` ${SHARE_HOST} ` });

    expect(res.status).toBe(200);
  });

  it('sends everything to the main app when SHARE_HOST is unset', async () => {
    const { fetch, env, resolve } = setup();

    const res = await fetch(`https://${SHARE_HOST}/s/${TOKEN}/api/posts`, { ...env, SHARE_HOST: '' });

    expect(res.status).toBe(401);
    expect(resolve).not.toHaveBeenCalled();
  });

  it('answers a revoked share with the 404', async () => {
    const { fetch } = setup({ share: { resolve: () => errAsync(new ShareNotFoundError()) } });

    const res = await fetch(`https://${SHARE_HOST}/s/${TOKEN}/api/posts`);

    expect([res.status, await res.json()]).toEqual([404, { error: 'NOT_FOUND' }]);
  });
});
