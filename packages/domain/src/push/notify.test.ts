import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import type { PostNo, ThreadID } from '../model';
import { idempotencyKeySchema } from '../schemas';
import { NOTIFY_LIMITS, notifyAllowance, notifyInputSchema, notifyWithPostSchema, postNotificationKey, PUSH_LOG_RETENTION_MS, resendMayNotify } from './notify';

const THREAD = '01JFAKE0000000000000000000';

describe('notifyInputSchema', () => {
  it('accepts the shortest and longest texts', () => {
    expect(notifyInputSchema.safeParse({ title: 'a', message: 'b', thread_id: THREAD }).success).toBe(true);
    expect(notifyInputSchema.safeParse({ title: 'あ'.repeat(60), message: 'い'.repeat(200), thread_id: THREAD, no: 3, idempotency_key: 'k' }).success).toBe(true);
  });

  it.each([
    ['an empty title', { title: '', message: 'b', thread_id: THREAD }],
    ['a 61-character title', { title: 'あ'.repeat(61), message: 'b', thread_id: THREAD }],
    ['a 201-character message', { title: 'a', message: 'い'.repeat(201), thread_id: THREAD }],
    ['a missing thread', { title: 'a', message: 'b' }],
    ['post 0', { title: 'a', message: 'b', thread_id: THREAD, no: 0 }],
  ])('refuses %s', (_name, input) => {
    expect(notifyInputSchema.safeParse(input).success).toBe(false);
  });

  it('counts characters by code point', () => {
    expect(notifyInputSchema.safeParse({ title: '😀'.repeat(60), message: 'b', thread_id: THREAD }).success).toBe(true);
  });
});

describe('notifyWithPostSchema', () => {
  const words = { title: 'a', message: 'b' };

  it('reads an object, or the same object sent as a string of JSON', () => {
    expect(notifyWithPostSchema.parse(words)).toEqual(words);
    expect(notifyWithPostSchema.parse(JSON.stringify(words))).toEqual(words);
  });

  it.each([
    ['an empty title', { ...words, title: '' }],
    ['a 61-character title', { ...words, title: 'あ'.repeat(61) }],
    ['a 201-character message', { ...words, message: 'い'.repeat(201) }],
    ['no message', { title: 'a' }],
    ['a target of its own', { ...words, no: 3 }],
    ['a string that is not JSON', 'look at this'],
  ])('refuses %s', (_name, input) => {
    expect(notifyWithPostSchema.safeParse(input).success).toBe(false);
  });

  it('is advertised as an object', () => {
    expect(z.toJSONSchema(notifyWithPostSchema, { io: 'input' })).toMatchObject({ type: 'object', required: ['title', 'message'] });
  });
});

describe('postNotificationKey', () => {
  it('is made from the post alone, so that a resend finds the notification of the first attempt', () => {
    const key = postNotificationKey(THREAD as ThreadID, 12 as PostNo);

    expect(key).toBe(`post:${THREAD}:12`);
    expect(idempotencyKeySchema.safeParse(key).success).toBe(true);
  });
});

describe('resendMayNotify', () => {
  const POSTED = 1_700_000_000_000;
  const HOUR = 3_600_000;
  const LAST = PUSH_LOG_RETENTION_MS - HOUR;

  it('pins the retention of the push log to 7 days', () => {
    expect(PUSH_LOG_RETENTION_MS).toBe(7 * 24 * HOUR);
  });

  it.each([
    ['a post just written', 0, true],
    ['the last millisecond', LAST - 1, true],
    ['an hour before the log of the post can go', LAST, false],
    ['the age at which the log goes', PUSH_LOG_RETENTION_MS, false],
  ])('%s', (_name, age, may) => {
    expect(resendMayNotify(POSTED, POSTED + age)).toBe(may);
  });
});

describe('notifyAllowance', () => {
  const now = 10_000_000;
  const HOUR = 3_600_000;
  const DAY = 86_400_000;

  it('pins the limits', () => {
    expect(NOTIFY_LIMITS).toEqual({ perHour: 6, perDay: 30 });
  });

  it('allows below both limits', () => {
    expect(notifyAllowance({ hour: { count: 5, oldest: now - 10 }, day: { count: 29, oldest: now - 10 } }, now)).toEqual({ ok: true });
  });

  it('refuses the 7th in an hour until the oldest leaves the window', () => {
    expect(notifyAllowance({ hour: { count: 6, oldest: now - HOUR + 1000 }, day: { count: 6, oldest: now - HOUR + 1000 } }, now)).toEqual({ ok: false, retryAfterMS: 1000 });
  });

  it('refuses the 31st in a day until the oldest leaves the window', () => {
    expect(notifyAllowance({ hour: { count: 0, oldest: null }, day: { count: 30, oldest: now - DAY + 5000 } }, now)).toEqual({ ok: false, retryAfterMS: 5000 });
  });

  it('waits at least one millisecond', () => {
    expect(notifyAllowance({ hour: { count: 6, oldest: now - HOUR - 5 }, day: { count: 6, oldest: now - HOUR - 5 } }, now)).toEqual({ ok: false, retryAfterMS: 1 });
  });
});

describe('notifyInputSchema descriptions (the MCP tool shows them)', () => {
  it('describes every argument', () => {
    const { properties } = z.toJSONSchema(notifyInputSchema) as { properties: Record<string, { description?: string }> };
    expect(Object.fromEntries(Object.entries(properties).map(([key, value]) => [key, value.description]))).toEqual({
      title: 'The first line of the notification, 1 to 60 characters',
      message: 'Why a human should look, 1 to 200 characters',
      thread_id: 'The thread the notification opens',
      no: 'A post in that thread to jump to',
      idempotency_key: 'Reuse the same key when retrying the same notification',
    });
  });

  it('says how long a text may be', () => {
    expect(notifyInputSchema.safeParse({ title: '', message: 'b', thread_id: THREAD }).error?.issues[0]?.message).toBe('must be 1 to 60 characters');
  });
});
