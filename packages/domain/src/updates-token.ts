import { err, ok, Result } from 'neverthrow';
import { z } from 'zod';
import { ValidationError } from './errors';
import { canonicalBoards } from './excluded-boards';
import type { BoardSlug, Trip, UpdatesCursor } from './model';
import { excludedBoardsSchema, tripSchema } from './read-params';
import { boardSlugSchema } from './schemas';

/** Where get_updates continues: `u` for the updates, `c` for the calls of `trip`, both on `board` (all boards when absent). `excludeBoards` narrows `u` only. */
export type UpdatesPosition = { readonly u: number; readonly c: number; readonly board?: BoardSlug; readonly trip?: Trip; readonly excludeBoards?: readonly BoardSlug[] };

const PREFIX = 'g1_';
const position = z.int().min(0);
const tokenSchema = z
  .object({ v: z.literal(1), u: position, c: position, b: boardSlugSchema.optional(), t: tripSchema.optional(), x: excludedBoardsSchema.optional() })
  .refine(({ b, x }) => b === undefined || x === undefined);

/** `g1_` + unpadded base64url of `{"v":1,"u":…,"c":…,"b"?:…,"t"?:…,"x"?:[…]}` in that key order, `x` sorted and never empty. */
export const encodeUpdatesToken = ({ u, c, board, trip, excludeBoards }: UpdatesPosition): UpdatesCursor => {
  const base64 = btoa(JSON.stringify({ v: 1, u, c, b: board, t: trip, x: canonicalBoards(excludeBoards) }));
  return `${PREFIX}${base64.replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '')}` as UpdatesCursor;
};

const parseJSON = Result.fromThrowable((text: string): unknown => JSON.parse(atob(text.replaceAll('-', '+').replaceAll('_', '/'))));

const toPosition = ({ u, c, b, t, x }: z.output<typeof tokenSchema>): UpdatesPosition => ({ u, c, board: b, trip: t, excludeBoards: x });

const parsePosition = (json: unknown): Result<UpdatesPosition, undefined> => {
  const parsed = tokenSchema.safeParse(json);
  return parsed.success ? ok(toPosition(parsed.data)) : err(undefined);
};

/**
 * Accepts only the text encodeUpdatesToken writes for the position it reads, which also refuses another prefix, padding,
 * whitespace, key order and extra keys. A valid position's JSON has no `?`, `>` or `~`, so its base64 never has + or /.
 */
export const decodeUpdatesToken = (raw: string): Result<UpdatesPosition, ValidationError> =>
  parseJSON(raw.slice(PREFIX.length))
    .andThen(parsePosition)
    .andThen((parsed) => (encodeUpdatesToken(parsed) === raw ? ok(parsed) : err(undefined)))
    .mapErr(() => new ValidationError([{ path: 'since', message: 'invalid cursor' }]));
