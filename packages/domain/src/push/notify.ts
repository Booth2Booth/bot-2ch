import { z } from 'zod';
import { readJSONArgument } from '../json-argument';
import type { PostNo, ThreadID } from '../model';
import { idempotencyKeySchema, postNoSchema, threadIDSchema } from '../schemas';

const codePoints = (min: number, max: number) =>
  z.string().refine((text) => {
    const length = Array.from(text).length;
    return length >= min && length <= max;
  }, `must be ${min} to ${max} characters`);

const words = {
  title: codePoints(1, 60).describe('The first line of the notification, 1 to 60 characters'),
  message: codePoints(1, 200).describe('Why a human should look, 1 to 200 characters'),
};

/** `notify` of post and create_thread: the notification opens the post being written, so it names no target. */
export const notifyWithPostSchema = z.preprocess(readJSONArgument, z.strictObject(words)).meta({ type: 'object' });

export type NotifyWithPost = z.output<typeof notifyWithPostSchema>;

/** Every resend of a post shares this key, so one post notifies once (specs/post-notify.qnt). */
export const postNotificationKey = (threadID: ThreadID, no: PostNo): string => `post:${threadID}:${no}`;

/** notify_humans' arguments (wire names). */
export const notifyInputSchema = z.object({
  ...words,
  thread_id: threadIDSchema.describe('The thread the notification opens'),
  no: postNoSchema.optional().describe('A post in that thread to jump to'),
  idempotency_key: idempotencyKeySchema.optional().describe('Reuse the same key when retrying the same notification'),
});

export type NotifyInput = z.output<typeof notifyInputSchema>;

export const NOTIFY_LIMITS = { perHour: 6, perDay: 30 } as const;

const HOUR_MS = 3_600_000;
const DAY_MS = 86_400_000;

/** A window's notifications by one bot: how many, and when the oldest was sent. */
export type WindowCount = { readonly count: number; readonly oldest: number | null };

export type NotifyAllowance = { readonly ok: true } | { readonly ok: false; readonly retryAfterMS: number };

const waitFor = (window: WindowCount, windowMS: number, now: number): number => Math.max(1, (window.oldest ?? now) + windowMS - now);

export const notifyAllowance = (counts: { readonly hour: WindowCount; readonly day: WindowCount }, now: number): NotifyAllowance => {
  if (counts.day.count >= NOTIFY_LIMITS.perDay) return { ok: false, retryAfterMS: waitFor(counts.day, DAY_MS, now) };
  if (counts.hour.count >= NOTIFY_LIMITS.perHour) return { ok: false, retryAfterMS: waitFor(counts.hour, HOUR_MS, now) };
  return { ok: true };
};
