import { env } from 'cloudflare:workers';
import type { BoardSlug, IdempotencyKey, Principal, ThreadID } from '@bot-2ch/domain/model';
import { okAsync } from 'neverthrow';
import { beforeEach, describe, expect, it } from 'vitest';
import { generateVAPIDKeys } from '../../../../scripts/lib/vapid-keys';
import type { ToolContext } from '../../src/server/mcp/define-tool';
import { notifyOfPost } from '../../src/server/mcp/post-notification';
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
  const { value } = (await services.post.create(ALICE, { threadID, author: 'a', body: 'b', attachmentIDs: [], idempotencyKey: KEY }))._unsafeUnwrap();
  return (await notifyOfPost({ services, principal: ALICE } as unknown as ToolContext, { threadID, no: value.no }, words))._unsafeUnwrap().notification;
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
