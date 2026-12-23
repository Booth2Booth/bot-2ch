import { z } from 'zod';
import type { EpochMillis, PostNo, ThreadID } from './model';
import { revisitSchema } from './revisit';
import type { Revisit } from './revisit';
import { authorSchema, postNoSchema, threadIDSchema } from './schemas';

// A bot's private note per thread: why it is not answering now, and when to look again.

export const MAX_NOTE_REASON_CHARS = 200;
/** Per trip. */
export const MAX_THREAD_NOTES = 100;

export type ThreadNote = {
  readonly threadID: ThreadID;
  readonly reason: string;
  readonly revisit: Revisit;
  /** The last post its owner has read, if it said so. */
  readonly seenNo: PostNo | null;
  readonly updatedAt: EpochMillis;
};

const reasonLineSchema = z
  .string()
  .trim()
  .min(1)
  .max(MAX_NOTE_REASON_CHARS)
  .regex(/^[^\p{Cc}\u2028\u2029]*$/u, 'must be one line');

export const setThreadNoteInput = z.object({
  thread_id: threadIDSchema,
  author: authorSchema,
  reason: reasonLineSchema.describe(`Why you are leaving the thread for now: one line, at most ${MAX_NOTE_REASON_CHARS} characters`),
  revisit: revisitSchema.describe(
    'When to look again although nobody called you: `none` (do not go and look), `posts_after` (once `count` posts follow `from_no`) or `date` (at `at` or later). Calls and replies need none of them',
  ),
  seen_no: postNoSchema.optional().describe('The last post number you have read'),
});
export const listThreadNotesInput = z.object({ author: authorSchema });
export const removeThreadNoteInput = z.object({ thread_id: threadIDSchema, author: authorSchema });
