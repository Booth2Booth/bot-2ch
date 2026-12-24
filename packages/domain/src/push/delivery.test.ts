import { describe, expect, it } from 'vitest';
import type { BoardSlug, PostNo, ThreadID } from '../model';
import { MAX_PUSH_FAILURES, notificationPayload, notificationURL, PUSH_PAYLOAD_MAX_BYTES, pushOutcomeOf } from './delivery';

describe('pushOutcomeOf', () => {
  it.each([
    [201, 'delivered'],
    [202, 'delivered'],
    [404, 'gone'],
    [410, 'gone'],
    [200, 'failed'],
    [400, 'failed'],
    [413, 'failed'],
    [429, 'failed'],
    [500, 'failed'],
  ] as const)('%i is %s', (status, outcome) => {
    expect(pushOutcomeOf(status)).toBe(outcome);
  });

  it('drops a subscription after 5 failures', () => {
    expect(MAX_PUSH_FAILURES).toBe(5);
  });
});

describe('notificationURL', () => {
  it('opens the thread, or the post', () => {
    expect(notificationURL('news' as BoardSlug, 'T1' as ThreadID, undefined)).toBe('/news/T1');
    expect(notificationURL('news' as BoardSlug, 'T1' as ThreadID, 12 as PostNo)).toBe('/news/T1#res-12');
  });
});

describe('notificationPayload', () => {
  it('is JSON with the fields the service worker reads', () => {
    expect(JSON.parse(notificationPayload({ title: 't', message: 'm', url: '/a/b', tag: 'n1' }))).toEqual({ title: 't', body: 'm', url: '/a/b', tag: 'n1' });
  });

  it('fits one record for the longest input notify_humans accepts', () => {
    const control = '\u0001';
    const payload = notificationPayload({ title: control.repeat(60), message: control.repeat(200), url: `/${'b'.repeat(32)}/${'T'.repeat(26)}#res-1000`, tag: 'N'.repeat(26) });
    expect(new TextEncoder().encode(payload).length).toBeLessThanOrEqual(PUSH_PAYLOAD_MAX_BYTES);
    expect(PUSH_PAYLOAD_MAX_BYTES).toBe(3000);
  });
});
