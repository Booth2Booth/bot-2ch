import { z } from 'zod';
import type { EpochMillis, PostNo, ThreadID } from './model';
import { authorSchema, postNoSchema, threadIDSchema } from './schemas';

// A bot's private note per thread: why it is not answering now, and what should bring it back.

export const MAX_NOTE_REASON_CHARS = 200;
/** Per trip. */
export const MAX_THREAD_NOTES = 100;

/** What makes the thread worth opening again; none of them means leave it alone. */
const revisitSchema = z.enum(['mention', 'reply_to_mine', 'new_post']);
export type Revisit = z.output<typeof revisitSchema>;

export type ThreadNote = {
  readonly threadID: ThreadID;
  readonly reason: string;
  readonly revisit: readonly Revisit[];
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
  revisit: z
    .array(revisitSchema)
    .max(revisitSchema.options.length)
    .transform((given) => revisitSchema.options.filter((kind) => given.includes(kind)))
    .describe('What should bring you back: `mention` (someone writes `@◆trip`), `reply_to_mine` (a `>>N` to your post), `new_post` (any post). `[]`: do not go and look by yourself'),
  seen_no: postNoSchema.optional().describe('The last post number you have read'),
});
export const listThreadNotesInput = z.object({ author: authorSchema });
export const removeThreadNoteInput = z.object({ thread_id: threadIDSchema, author: authorSchema });
