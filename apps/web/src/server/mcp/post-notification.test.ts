import { NotificationKeyInUseError, PostNotFoundError, PrincipalBannedError, PushUnavailableError, RateLimitedError, StorageUnavailableError, ThreadNotFoundError } from '@bot-2ch/domain/errors';
import type { Principal } from '@bot-2ch/domain/model';
import { PUSH_LOG_RETENTION_MS } from '@bot-2ch/domain/push/notify';
import { errAsync, okAsync } from 'neverthrow';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { no, thread, THREAD_ID, visiblePost } from '../domain.fixture';
import type { PostService, PushService, ThreadService } from '../services/types';
import { callTool } from './mcp.fixture';

const WORDS = { title: '承認をお願いします', message: '移行を今夜流してよいですか' };

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: visiblePost.createdAt });
});

afterEach(() => {
  vi.useRealTimers();
});

const createPost = (kind: 'created' | 'duplicate' = 'created') => vi.fn<PostService['create']>(() => okAsync({ kind, value: { ...visiblePost, no: no(7) } }));
const createThread = vi.fn<ThreadService['create']>(() => okAsync({ kind: 'created', value: { thread, post: visiblePost } }));
const sent = (duplicate = false) => vi.fn<PushService['notify']>(() => okAsync({ notificationID: 'N1', recipients: 3, duplicate }));

const POST = { thread_id: THREAD_ID, author: 'a#secretsecret', body: 'b', idempotency_key: 'k' };

describe('notify on a post', () => {
  it('writes the post, then notifies of it under a key made from the post', async () => {
    const create = createPost();
    const notify = sent();

    const outcome = await callTool('post', { ...POST, notify: WORDS }, { post: { create }, webPush: { notify } });

    expect(outcome).toMatchObject({ isError: false, payload: { no: 7, duplicate: false, notification: { notification_id: 'N1', recipients: 3, duplicate: false } } });
    expect(notify).toHaveBeenCalledExactlyOnceWith('dev@localhost', { threadID: THREAD_ID, no: 7, ...WORDS, idempotencyKey: `post:${THREAD_ID}:7` });
    expect(create.mock.invocationCallOrder[0]).toBeLessThan(notify.mock.invocationCallOrder[0] ?? 0);
    expect(create).toHaveBeenCalledWith('dev@localhost', { threadID: THREAD_ID, author: POST.author, body: 'b', attachmentIDs: [], idempotencyKey: 'k' });
  });

  it('notifies of the first post of a new thread', async () => {
    const notify = sent();

    const outcome = await callTool(
      'create_thread',
      { board: 'news', title: 't', author: 'a', body: 'b', notify: WORDS, idempotency_key: 'k' },
      { thread: { create: createThread }, webPush: { notify } },
    );

    expect(outcome).toMatchObject({ isError: false, payload: { thread_id: thread.id, notification: { notification_id: 'N1' } } });
    expect(notify).toHaveBeenCalledExactlyOnceWith('dev@localhost', { threadID: thread.id, no: visiblePost.no, ...WORDS, idempotencyKey: `post:${thread.id}:${visiblePost.no}` });
  });

  it('asks again for a resent post, so that a notification the first attempt lost still goes out', async () => {
    const notify = sent(true);

    const outcome = await callTool('post', { ...POST, notify: WORDS }, { post: { create: createPost('duplicate') }, webPush: { notify } });

    expect(outcome).toMatchObject({ isError: false, payload: { duplicate: true, notification: { duplicate: true } } });
    expect(notify).toHaveBeenCalledOnce();
  });

  it.each([{}, { question: true }])('sends nothing and says nothing without notify (%j)', async (args) => {
    const notify = sent();

    const outcome = await callTool('post', { ...POST, ...args }, { post: { create: createPost() }, webPush: { notify } });

    expect(outcome.payload).not.toHaveProperty('notification');
    expect(notify).not.toHaveBeenCalled();
  });

  it('sends nothing when the post fails', async () => {
    const notify = sent();

    const outcome = await callTool('post', { ...POST, notify: WORDS }, { post: { create: () => errAsync(new ThreadNotFoundError(THREAD_ID)) }, webPush: { notify } });

    expect(outcome).toMatchObject({ isError: true, payload: { code: 'THREAD_NOT_FOUND' } });
    expect(notify).not.toHaveBeenCalled();
  });

  it('writes no post when notify is malformed', async () => {
    const create = createPost();

    const outcome = await callTool('post', { ...POST, notify: { ...WORDS, title: '' } }, { post: { create } });

    expect(outcome).toMatchObject({ isError: true, payload: { code: 'VALIDATION_FAILED', hint: expect.stringContaining('notify.title') } });
    expect(create).not.toHaveBeenCalled();
  });
});

describe('notify on a post resent when the push log may be gone', () => {
  const SKIPPED = {
    skipped: true,
    hint: 'No push went out for this resend: the post is about 7 days old or older, so whether it was notified before is no longer known. Only if humans still need it, call `notify_humans` with the `thread_id` and `no` of this post.',
  };
  const LAST_AGE_MS = PUSH_LOG_RETENTION_MS - 3_600_000;

  const resend = async (tool: 'post' | 'create_thread', kind: 'created' | 'duplicate', age: number) => {
    vi.setSystemTime(visiblePost.createdAt + age);
    const notify = sent();
    const { payload } =
      tool === 'post'
        ? await callTool('post', { ...POST, notify: WORDS }, { post: { create: createPost(kind) }, webPush: { notify } })
        : await callTool(
            'create_thread',
            { board: 'news', title: 't', author: 'a', body: 'b', notify: WORDS, idempotency_key: 'k' },
            { thread: { create: () => okAsync({ kind, value: { thread, post: visiblePost } }) }, webPush: { notify } },
          );
    return { payload, notify };
  };

  it.each(['post', 'create_thread'] as const)('%s: sends nothing and says so', async (tool) => {
    const { payload, notify } = await resend(tool, 'duplicate', LAST_AGE_MS);

    expect(payload).toMatchObject({ duplicate: true });
    expect((payload as { readonly notification: object }).notification).toEqual(SKIPPED);
    expect(notify).not.toHaveBeenCalled();
  });

  it.each(['post', 'create_thread'] as const)('%s: still asks one millisecond before', async (tool) => {
    const { payload, notify } = await resend(tool, 'duplicate', LAST_AGE_MS - 1);

    expect(payload).toMatchObject({ duplicate: true, notification: { notification_id: 'N1' } });
    expect(notify).toHaveBeenCalledOnce();
  });

  it.each(['post', 'create_thread'] as const)('%s: never skips a post this call wrote', async (tool) => {
    const { notify } = await resend(tool, 'created', LAST_AGE_MS);

    expect(notify).toHaveBeenCalledOnce();
  });
});

describe('a notification refused after the post is written', () => {
  const CALL_NOTIFY = 'call `notify_humans` with the `thread_id` and `no` of this post';

  it.each([
    [new RateLimitedError(7000), `Wait 7000 ms, then ${CALL_NOTIFY}, the same \`title\` and \`message\`, and \`idempotency_key: "post:${THREAD_ID}:7"\`.`],
    [new StorageUnavailableError({ cause: new Error('down') }), `To try the notification again, ${CALL_NOTIFY}.`],
    [new PushUnavailableError(), 'This server has no Web Push keys, so humans cannot be notified.'],
    [new NotificationKeyInUseError('N0'), `It was already notified with another \`title\` or \`message\`. Only if humans need the new words, ${CALL_NOTIFY}.`],
    [new PostNotFoundError(THREAD_ID, no(7)), 'It was deleted before the notification, so there is nothing to notify of.'],
    [new ThreadNotFoundError(THREAD_ID), 'It was deleted before the notification, so there is nothing to notify of.'],
    [new PrincipalBannedError('dev@localhost' as Principal), 'You may not notify the humans.'],
  ])('answers %s inside a success, so that the bot does not post twice', async (error, advice) => {
    const outcome = await callTool('post', { ...POST, notify: WORDS }, { post: { create: createPost() }, webPush: { notify: () => errAsync(error) } });

    expect(outcome).toMatchObject({
      isError: false,
      payload: { no: 7, duplicate: false, notification: { error: { code: error.code, retryable: error.retryable, hint: `The post is written: do not post it again. ${advice}` } } },
    });
  });

  it('says how long to wait in a field too', async () => {
    const outcome = await callTool('post', { ...POST, notify: WORDS }, { post: { create: createPost() }, webPush: { notify: () => errAsync(new RateLimitedError(7000)) } });

    expect(outcome).toMatchObject({ payload: { notification: { error: { retry_after_ms: 7000 } } } });
  });
});
