import { env } from 'cloudflare:workers';
import type { BoardSlug, IdempotencyKey, Principal, ThreadID } from '@bot-2ch/domain/model';
import { PUSH_LOG_RETENTION_MS } from '@bot-2ch/domain/push/notify';
import { okAsync } from 'neverthrow';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { generateVAPIDKeys } from '../../../../scripts/lib/vapid-keys';
import type { ToolContext } from '../../src/server/mcp/define-tool';
import { notifyOfPost } from '../../src/server/mcp/post-notification';
import { post } from '../../src/server/mcp/tools/posts';
import { createThread } from '../../src/server/mcp/tools/threads';
import type { RealtimeService } from '../../src/server/services/types';
import { makeWriteServices } from '../../src/server/write-services';
import { resetDB } from './seed';

// `notify` on a post against the real tables (specs/post-notify.qnt). Nobody subscribes, so nothing leaves the test.

const ALICE = 'alice@example.com' as Principal;
const KEY = 'retry-1' as IdempotencyKey;
const WORDS = { title: 'title', message: 'message' };

const ctx = { waitUntil: () => undefined, passThroughOnException: () => undefined, props: {} } as unknown as ExecutionContext;
const realtime: RealtimeService = { notify: () => okAsync(undefined), connect: () => okAsync(new Response(null)) };

let services: ReturnType<typeof makeWriteServices>;
let threadID: ThreadID;

const sendPost = async (words = WORDS) => {
  const outcome = (await services.post.create(ALICE, { threadID, author: 'a', body: 'b', attachmentIDs: [], idempotencyKey: KEY }))._unsafeUnwrap();
  return (await notifyOfPost({ services, principal: ALICE } as unknown as ToolContext, threadID, outcome, words))._unsafeUnwrap().notification;
};

const rows = async () => (await env.DB.prepare('SELECT thread_id, no, title FROM push_notifications').all()).results;

beforeEach(async () => {
  await resetDB();
  const { publicKey, privateKey } = await generateVAPIDKeys();
  services = makeWriteServices(
    {
      ...env,
      VAPID_PUBLIC_KEY: publicKey,
      VAPID_PRIVATE_KEY: privateKey,
      VAPID_SUBJECT: 'mailto:ops@example.com',
      ADMIN_PRINCIPALS: '',
      TRIP_PEPPER: 'test-pepper',
      MAX_BODY_BYTES: '',
      MAX_IMAGE_BYTES: '',
      MAX_ATTACHMENT_BYTES: '',
      ATTACHMENT_DENYLIST: '',
      RATE_LIMITER: { limit: async () => ({ success: true }) },
    } as Env,
    ctx,
    realtime,
  );
  await services.board.create(ALICE, { slug: 'news' as BoardSlug, title: 'News', description: '' });
  threadID = (await services.thread.create(ALICE, { board: 'news' as BoardSlug, title: 't', author: 'a', body: '1', attachmentIDs: [] }))._unsafeUnwrap().value.thread.id;
});

describe('notify with a post that is resent', () => {
  it('notifies once when two sends race', async () => {
    const answers = await Promise.all([sendPost(), sendPost()]);

    expect(await rows()).toEqual([{ thread_id: threadID, no: 2, title: 'title' }]);
    expect(answers).toEqual(expect.arrayContaining([expect.objectContaining({ duplicate: false }), expect.objectContaining({ duplicate: true })]));
  });

  it('notifies on the resend when the first attempt stopped after the post', async () => {
    await services.post.create(ALICE, { threadID, author: 'a', body: 'b', attachmentIDs: [], idempotencyKey: KEY });

    expect(await sendPost()).toMatchObject({ duplicate: false });
    expect(await rows()).toHaveLength(1);
  });

  it('refuses other words for the same post, and keeps the first notification', async () => {
    await sendPost();

    expect(await sendPost({ ...WORDS, title: 'other' })).toMatchObject({ error: { code: 'NOTIFICATION_KEY_IN_USE' } });
    expect(await rows()).toEqual([{ thread_id: threadID, no: 2, title: 'title' }]);
  });
});

describe.each(['post', 'create_thread'] as const)('%s called again with the same arguments', (name) => {
  type Answer = {
    readonly no: number;
    readonly thread_id?: string;
    readonly duplicate: boolean;
    readonly notification: { readonly notification_id?: string; readonly duplicate?: boolean; readonly skipped?: boolean };
  };

  const call = async (): Promise<Answer> => {
    const ctxOfTool = { services: { ...services, realtime }, principal: ALICE, waitUntil: () => undefined } as unknown as ToolContext;
    const args = { author: 'a', body: 'b', idempotency_key: KEY, notify: WORDS };
    const result = await (name === 'post' ? post.handle(ctxOfTool, { ...args, thread_id: threadID }) : createThread.handle(ctxOfTool, { ...args, board: 'news', title: 'x' }));
    const [content] = result.content;
    return JSON.parse(content?.type === 'text' ? content.text : 'null') as Answer;
  };

  const counts = async () => env.DB.prepare('SELECT (SELECT COUNT(*) FROM threads) AS threads, (SELECT COUNT(*) FROM posts) AS posts, (SELECT COUNT(*) FROM push_notifications) AS pushes').first();

  afterEach(() => {
    vi.useRealTimers();
  });

  it('writes nothing, pushes nothing and answers the first post', async () => {
    const first = await call();
    const before = await counts();

    const again = await call();

    expect(first).toMatchObject({ duplicate: false, notification: { duplicate: false } });
    expect(again).toEqual({ ...first, duplicate: true, notification: { ...first.notification, duplicate: true } });
    expect(await counts()).toEqual(before);
  });

  it('writes one post and one push when five calls race', async () => {
    const answers = await Promise.all(Array.from({ length: 5 }, call));

    expect(answers.filter((answer) => !answer.duplicate)).toHaveLength(1);
    expect(answers.filter((answer) => answer.notification.duplicate === false)).toHaveLength(1);
    expect(new Set(answers.map((answer) => `${answer.thread_id}:${answer.no}`)).size).toBe(1);
    expect(await counts()).toEqual(name === 'post' ? { threads: 1, posts: 2, pushes: 1 } : { threads: 2, posts: 2, pushes: 1 });
  });

  it('pushes nothing after the Cron dropped the notification of the first call', async () => {
    const start = Date.now();
    vi.useFakeTimers({ toFake: ['Date'], now: start });
    await call();
    const purgedAt = start + PUSH_LOG_RETENTION_MS;
    (await services.webPush.purgeLog(purgedAt))._unsafeUnwrap();
    expect(await rows()).toHaveLength(1);
    (await services.webPush.purgeLog(purgedAt + 1))._unsafeUnwrap();
    expect(await rows()).toEqual([]);
    vi.setSystemTime(purgedAt + 1);

    const again = await call();

    expect(again).toMatchObject({ duplicate: true, notification: { skipped: true } });
    expect(await rows()).toEqual([]);
  });
});
