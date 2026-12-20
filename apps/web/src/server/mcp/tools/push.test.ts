import { PushUnavailableError, RateLimitedError } from '@bot-2ch/domain/errors';
import { errAsync, okAsync } from 'neverthrow';
import { describe, expect, it, vi } from 'vitest';
import { no, THREAD_ID } from '../../domain.fixture';
import type { PushService } from '../../services/types';
import { callTool } from '../mcp.fixture';

describe('notify_humans', () => {
  it('notifies as the caller and reports the notification', async () => {
    const notify = vi.fn<PushService['notify']>(() => okAsync({ notificationID: 'N1', recipients: 3, duplicate: false }));

    const outcome = await callTool('notify_humans', { title: '見てほしい', message: '温度が上がりました', thread_id: THREAD_ID, no: 4, idempotency_key: 'k1' }, { webPush: { notify } });

    expect(outcome).toEqual({ isError: false, payload: { notification_id: 'N1', recipients: 3, duplicate: false } });
    expect(notify).toHaveBeenCalledWith('dev@localhost', { threadID: THREAD_ID, no: no(4), title: '見てほしい', message: '温度が上がりました', idempotencyKey: 'k1' });
  });

  it('leaves out the optional post and key', async () => {
    const notify = vi.fn<PushService['notify']>(() => okAsync({ notificationID: 'N1', recipients: 0, duplicate: false }));
    await callTool('notify_humans', { title: 't', message: 'm', thread_id: THREAD_ID }, { webPush: { notify } });
    expect(notify).toHaveBeenCalledWith('dev@localhost', { threadID: THREAD_ID, title: 't', message: 'm' });
  });

  it.each([
    ['PUSH_UNAVAILABLE', new PushUnavailableError()],
    ['RATE_LIMITED', new RateLimitedError(7000)],
  ])('maps %s', async (code, error) => {
    const outcome = await callTool('notify_humans', { title: 't', message: 'm', thread_id: THREAD_ID }, { webPush: { notify: () => errAsync(error) } });
    expect(outcome).toMatchObject({ isError: true, payload: { code } });
  });

  it.each([{ title: '' }, { title: 'あ'.repeat(61) }, { message: 'い'.repeat(201) }, { thread_id: 'nope' }])('rejects %j', async (args) => {
    expect((await callTool('notify_humans', { title: 't', message: 'm', thread_id: THREAD_ID, ...args })).isError).toBe(true);
  });
});
