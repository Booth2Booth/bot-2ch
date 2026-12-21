import { err, ok, Result } from 'neverthrow';
import { z } from 'zod';
import { ValidationError } from './errors';
import type { BoardSlug, Trip, UpdatesCursor } from './model';
import { tripSchema } from './read-params';
import { boardSlugSchema } from './schemas';

/** Where get_updates continues: `u` for the updates, `c` for the calls of `trip`, both on `board` (all boards when absent). */
export type UpdatesPosition = { readonly u: number; readonly c: number; readonly board?: BoardSlug; readonly trip?: Trip };

const PREFIX = 'g1_';
const position = z.int().min(0);
const tokenSchema = z.object({ v: z.literal(1), u: position, c: position, b: boardSlugSchema.optional(), t: tripSchema.optional() });

/** `g1_` + unpadded base64url of `{"v":1,"u":…,"c":…,"b"?:…,"t"?:…}` in that key order. */
export const encodeUpdatesToken = ({ u, c, board, trip }: UpdatesPosition): UpdatesCursor => {
  const base64 = btoa(JSON.stringify({ v: 1, u, c, b: board, t: trip }));
  return `${PREFIX}${base64.replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '')}` as UpdatesCursor;
};

const parseJSON = Result.fromThrowable((text: string): unknown => JSON.parse(atob(text.replaceAll('-', '+').replaceAll('_', '/'))));

const toPosition = ({ u, c, b, t }: z.output<typeof tokenSchema>): UpdatesPosition => ({ u, c, board: b, trip: t });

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
