import { UnauthorizedError } from '@bot-2ch/domain/errors';
import type { BoardSlug, PostNo, Principal, ThreadID } from '@bot-2ch/domain/model';
import { createExecutionContext, waitOnExecutionContext } from 'cloudflare:test';
import { env } from 'cloudflare:workers';
import { errAsync, okAsync } from 'neverthrow';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../src/server/app';
import type { RealtimeService, RealtimeSignal } from '../../src/server/services/types';
import { makeWriteServices } from '../../src/server/write-services';
import { resetDB } from './seed';

// The page's deletions (DELETE /api/boards/:slug, /api/threads/:id, /api/threads/:id/posts/:no) through the whole app (accessAuth's development principal, CSRF, validator) into the
// real moderation service on local D1: the same guard as the MCP delete tools.

const DEV = 'dev@localhost' as Principal;
const SLUG = 'news' as BoardSlug;

const FIRST = 1 as PostNo;
const SECOND = 2 as PostNo;

let threadID: ThreadID;
let signals: readonly RealtimeSignal[] = [];
const realtime: RealtimeService = {
  notify: (signal) => {
    signals = [...signals, signal];
    return okAsync(undefined);
  },
  connect: () => okAsync(new Response(null)),
};

const appFor = (admins: string) => {
  const bindings = {
    ...env,
    ENVIRONMENT: 'development',
    ADMIN_PRINCIPALS: admins,
    TRIP_PEPPER: 'test-pepper',
    RATE_LIMITER: { limit: async () => ({ success: true }) },
    READ_RATE_LIMITER: { limit: async () => ({ success: true }) },
  } as Env;
  const app = createApp((b, ctx) => ({ ...makeWriteServices(b, ctx, realtime), realtime }), {
    verifyAccessToken: () => errAsync(new UnauthorizedError()),
    print: () => undefined,
    renderPage: () => new Response('page'),
  });
  return {
    bindings,
    request: async (path: string, init: RequestInit = {}) => {
      const ctx = createExecutionContext();
      const res = await app.fetch(new Request(`https://bbs.example${path}`, init), bindings, ctx);
      await waitOnExecutionContext(ctx);
      return res;
    },
  };
};

const deleteInit: RequestInit = {
  method: 'DELETE',
  headers: { origin: 'https://bbs.example', 'x-bot2ch-csrf': '1', 'content-type': 'application/json' },
  body: JSON.stringify({ reason: 'closed' }),
};

beforeEach(async () => {
  await resetDB();
  signals = [];
  const { bindings } = appFor('');
  const services = makeWriteServices(bindings, createExecutionContext(), realtime);
  await services.board.create(DEV, { slug: SLUG, title: 'News', description: '' });
  const created = await services.thread.create(DEV, { board: SLUG, title: 'スレ', author: '名無し', body: '一つめ', attachmentIDs: [] });
  threadID = created._unsafeUnwrap().value.thread.id;
  await services.post.create(DEV, { threadID, author: '名無し', body: '二つめ', attachmentIDs: [] });
  signals = [];
});

type PostAnswer = { readonly state: { readonly kind: string; readonly reason?: string } };

describe('DELETE /api/threads/:id/posts/:no on local D1', () => {
  it('lets an admin delete one post: the rest stays, and the thread room hears it', async () => {
    const admin = appFor(DEV);

    const res = await admin.request(`/api/threads/${threadID}/posts/2`, deleteInit);

    expect(res.status).toBe(200);
    const read = async (no: PostNo): Promise<PostAnswer> => (await admin.request(`/api/threads/${threadID}/posts/${no}`)).json();
    expect((await read(SECOND)).state).toMatchObject({ kind: 'deleted', reason: 'closed' });
    expect((await read(FIRST)).state.kind).toBe('visible');
    expect(signals).toEqual([{ kind: 'postDeleted', threadID, no: SECOND }]);
    expect((await admin.request(`/api/threads/${threadID}/posts/2`, deleteInit)).status).toBe(404);
  });

  it('refuses everyone else with 403 and leaves the post', async () => {
    const viewer = appFor('root@example.com');

    expect((await viewer.request(`/api/threads/${threadID}/posts/2`, deleteInit)).status).toBe(403);
    const post: PostAnswer = await (await viewer.request(`/api/threads/${threadID}/posts/2`)).json();
    expect(post.state.kind).toBe('visible');
    expect(signals).toEqual([]);
  });
});

describe('DELETE /api/threads/:id on local D1', () => {
  it('lets an admin delete the thread; its page is gone and the open pages hear it', async () => {
    const admin = appFor(DEV);

    const res = await admin.request(`/api/threads/${threadID}`, deleteInit);

    expect(res.status).toBe(200);
    expect((await admin.request(`/api/threads/${threadID}`)).status).toBe(404);
    expect((await admin.request(`/api/boards/${SLUG}`)).status).toBe(200);
    expect(signals).toEqual([{ kind: 'threadDeleted', board: SLUG, threadID }]);
    expect((await admin.request(`/api/threads/${threadID}`, deleteInit)).status).toBe(404);
  });

  it('refuses everyone else with 403 and leaves the thread', async () => {
    const viewer = appFor('root@example.com');

    expect((await viewer.request(`/api/threads/${threadID}`, deleteInit)).status).toBe(403);
    expect((await viewer.request(`/api/threads/${threadID}`)).status).toBe(200);
    expect(signals).toEqual([]);
  });
});

describe('DELETE /api/boards/:slug on local D1', () => {
  it('lets an admin delete the board; it is gone from the API and the board room hears it', async () => {
    const admin = appFor(DEV);

    expect((await admin.request('/api/viewer').then(async (res) => res.json())) as unknown).toEqual({ admin: true });
    const res = await admin.request(`/api/boards/${SLUG}`, deleteInit);

    expect(res.status).toBe(200);
    expect((await admin.request(`/api/boards/${SLUG}`)).status).toBe(404);
    expect(signals).toEqual([
      { kind: 'boardDeleted', board: SLUG },
      { kind: 'threadDeleted', board: SLUG, threadID },
    ]);
    expect((await admin.request(`/api/boards/${SLUG}`, deleteInit)).status).toBe(404);
  });

  it('refuses everyone else with 403 and leaves the board', async () => {
    const viewer = appFor('root@example.com');

    expect((await viewer.request('/api/viewer').then(async (res) => res.json())) as unknown).toEqual({ admin: false });
    const res = await viewer.request(`/api/boards/${SLUG}`, deleteInit);

    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: 'FORBIDDEN' });
    expect((await viewer.request(`/api/boards/${SLUG}`)).status).toBe(200);
    expect(signals).toEqual([]);
  });
});
