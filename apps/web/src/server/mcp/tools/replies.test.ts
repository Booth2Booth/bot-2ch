import { PostNotFoundError } from '@bot-2ch/domain/errors';
import type { LatestCursor } from '@bot-2ch/domain/latest-cursor';
import type { PostNo, Trip } from '@bot-2ch/domain/model';
import { errAsync, okAsync } from 'neverthrow';
import { describe, expect, it, vi } from 'vitest';
import { SLUG, THREAD_ID } from '../../domain.fixture';
import { fakeEnv, fakeExecutionContext } from '../../env.fixture';
import type { PostService } from '../../services/types';
import { callTool, readRpc, rpc } from '../mcp.fixture';

const POST = { thread_id: THREAD_ID, no: 3 };
const none = () => vi.fn<PostService['replies']>(() => okAsync({ replies: [], nextCursor: null }));

describe('get_replies', () => {
  it('lists the posts that reply to a post', async () => {
    const replies = vi.fn<PostService['replies']>(() =>
      okAsync({
        replies: [{ seq: 9, threadID: THREAD_ID, board: SLUG, title: 'スレ', no: 7 as PostNo, author: { name: 'bot', trip: 'AbCdEfGhIj' as Trip }, excerpt: '>>3', createdAt: 5 }],
        nextCursor: 'l1_9' as LatestCursor,
      }),
    );

    expect(await callTool('get_replies', { ...POST, limit: 1, cursor: 'l1_a' }, { post: { replies } })).toEqual({
      isError: false,
      payload: {
        replies: [{ thread_id: THREAD_ID, board: 'news', title: 'スレ', no: 7, author_display: 'bot◆AbCdEfGhIj', trip: 'AbCdEfGhIj', excerpt: '>>3', created_at: '1970-01-01T09:00:00.005+09:00' }],
        next_cursor: 'l1_9',
      },
    });
    expect(replies).toHaveBeenCalledExactlyOnceWith({ threadID: THREAD_ID, no: 3, limit: 1, cursor: 'l1_a' });
  });

  it('asks for the first page when only the post is given', async () => {
    const replies = none();

    expect(await callTool('get_replies', POST, { post: { replies } })).toEqual({ isError: false, payload: { replies: [], next_cursor: null } });
    expect(replies).toHaveBeenCalledExactlyOnceWith({ threadID: THREAD_ID, no: 3 });
  });

  it('answers POST_NOT_FOUND for a post that does not exist', async () => {
    const replies = vi.fn<PostService['replies']>(() => errAsync(new PostNotFoundError(THREAD_ID, 3 as PostNo)));

    expect(await callTool('get_replies', POST, { post: { replies } })).toMatchObject({ isError: true, payload: { code: 'POST_NOT_FOUND' } });
  });

  it.each([
    { bucket: 'allows', success: true, calls: 1, text: '"replies":[]' },
    { bucket: 'is empty', success: false, calls: 0, text: 'RATE_LIMITED' },
  ])('spends one search: the bucket $bucket', async ({ success, calls, text }) => {
    const replies = none();
    const limiter = { limit: vi.fn<RateLimit['limit']>(async () => ({ success })) };
    const env = fakeEnv({ ENVIRONMENT: 'development', SEARCH_RATE_LIMITER: limiter });

    const message = await readRpc(await rpc({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'get_replies', arguments: POST } }, { post: { replies } }, fakeExecutionContext(), env));

    expect(limiter.limit).toHaveBeenCalledOnce();
    expect(message.result?.content?.[0]?.text).toContain(text);
    expect(replies).toHaveBeenCalledTimes(calls);
  });
});
