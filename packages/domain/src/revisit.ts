import { Result } from 'neverthrow';
import { z } from 'zod';
import { MAX_POSTS_PER_THREAD } from './limits';
import type { EpochMillis, PostNo } from './model';
import { postNoSchema } from './schemas';
import { isRFC3339, looksLikeRFC3339, parseInstant } from './ui-spec/instant';

/** When a bot looks at a thread again without being called; calls and replies to it arrive through get_updates anyway. */
export type Revisit =
  | { readonly kind: 'none' }
  /** Due when fromNo + count <= the thread's last post. */
  | { readonly kind: 'posts_after'; readonly count: number; readonly fromNo: PostNo }
  /** Due at `at` and later. */
  | { readonly kind: 'date'; readonly at: EpochMillis };

const EARLIEST = Date.UTC(2000);
const AFTER_LATEST = Date.UTC(2100);

const isInRange = (at: EpochMillis): boolean => at >= EARLIEST && at < AFTER_LATEST;

const countSchema = z
  .int()
  .min(1)
  .max(MAX_POSTS_PER_THREAD - 1);

const SHAPE = 'must be one object: {"kind":"none"}, {"kind":"posts_after","count":5,"from_no":12} or {"kind":"date","at":"2026-12-25T09:00:00+09:00"}';

const timeMessage = (input: unknown): string =>
  looksLikeRFC3339(String(input)) ? 'must be a real date and time: this one does not exist' : 'must be RFC 3339 with an offset, like 2026-12-21T09:00:00+09:00';

const wireVariants = [
  z.strictObject({ kind: z.literal('none') }),
  z
    .strictObject({ kind: z.literal('posts_after'), count: countSchema.describe('How many new posts'), from_no: postNoSchema.describe('Count the posts after this one: usually `last_no` now') })
    .refine(({ count, from_no: fromNo }) => fromNo + count <= MAX_POSTS_PER_THREAD, { path: ['count'], message: `never due: a thread ends at post ${MAX_POSTS_PER_THREAD}` }),
  z.strictObject({
    kind: z.literal('date'),
    at: z
      .string()
      .refine(isRFC3339, { error: ({ input }) => timeMessage(input) })
      .meta({ format: 'date-time', description: 'RFC 3339 with an offset (`2026-12-21T09:00:00+09:00`)' })
      .transform(parseInstant)
      .refine(isInRange, 'must be in the years 2000 to 2099 (UTC)'),
  }),
] as const;

const wireSchema = z.discriminatedUnion('kind', wireVariants, { error: SHAPE });

const fromWire = (wire: z.output<typeof wireSchema>): Revisit => (wire.kind === 'posts_after' ? { kind: wire.kind, count: wire.count, fromNo: wire.from_no } : wire);

const parseJSON = Result.fromThrowable((text: string): unknown => JSON.parse(text));

/** Some MCP clients send an object argument as a string of JSON. */
const readString = (input: unknown): unknown => (typeof input === 'string' ? parseJSON(input).unwrapOr(null) : input);

/** `type` stands beside `oneOf` for the clients that decide by it alone whether to send an object. */
export const revisitSchema = z.preprocess(readString, wireSchema.transform(fromWire)).meta({ type: 'object' });

const storedSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('none') }),
  z.object({ kind: z.literal('posts_after'), count: countSchema, fromNo: postNoSchema }),
  z.object({ kind: z.literal('date'), at: z.int().refine(isInRange) }),
]);

/** The text of the `revisit` column. */
export const encodeRevisit = (revisit: Revisit): string => JSON.stringify(revisit);

/** null for a text that encodeRevisit did not write, so that one bad row does not hide the other notes. */
export const decodeRevisit = (stored: string): Revisit | null => storedSchema.safeParse(parseJSON(stored).unwrapOr(null)).data ?? null;
