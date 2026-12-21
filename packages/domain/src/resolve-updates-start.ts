import { err, ok } from 'neverthrow';
import type { Result } from 'neverthrow';
import { decodeUpdatesCursor } from './cursor';
import { ValidationError } from './errors';
import type { BoardSlug, EpochMillis, Trip, UpdatesCursor } from './model';
import { decodeUpdatesToken } from './updates-token';
import type { UpdatesPosition } from './updates-token';

/**
 * Where get_updates starts reading: after `u` (updates) and `c` (calls), from a time (resolved to a seq in the read's
 * snapshot), or the recent posts.
 */
export type UpdatesStart = { readonly kind: 'at'; readonly u: number; readonly c: number } | { readonly kind: 'recent' } | { readonly kind: 'time'; readonly at: EpochMillis };

/** The start, and the board and trip the answer and its next token follow. */
export type ResolvedUpdates = { readonly start: UpdatesStart; readonly board?: BoardSlug; readonly trip?: Trip };

export type UpdatesStartInput = { readonly since?: UpdatesCursor; readonly sinceTime?: EpochMillis; readonly board?: BoardSlug; readonly trip?: Trip };

const TOKEN_PREFIX = 'g1_';

const refuse = (path: string, message: string): ValidationError => new ValidationError([{ path, message }]);

const boardMismatch = (bound: BoardSlug | undefined): string =>
  bound === undefined ? 'this since follows all boards; omit board, or start again without since' : `this since follows board ${bound}; pass board ${bound}, or start again without since`;

/** A g1_ token keeps its board; its trip once it has one. */
const followToken = (token: UpdatesPosition, board: BoardSlug | undefined, trip: Trip | undefined): Result<ResolvedUpdates, ValidationError> => {
  if (token.board !== board) return err(refuse('board', boardMismatch(token.board)));
  if (token.trip !== undefined && trip !== undefined && token.trip !== trip) return err(refuse('trip', `this since follows trip ${token.trip}; omit trip, or start again without since`));
  return ok({ start: { kind: 'at', u: token.u, c: token.c }, board: token.board, trip: token.trip ?? trip });
};

/** A u1_X cursor read both streams up to X and binds neither the board nor the trip. */
const followSince = (since: UpdatesCursor, board: BoardSlug | undefined, trip: Trip | undefined): Result<ResolvedUpdates, ValidationError> =>
  since.startsWith(TOKEN_PREFIX)
    ? decodeUpdatesToken(since).andThen((token) => followToken(token, board, trip))
    : decodeUpdatesCursor(since).map((seq) => ({ start: { kind: 'at', u: seq, c: seq }, board, trip }));

/** design spec §5.3: the start, or why the arguments disagree with the token. */
export const resolveUpdatesStart = ({ since, sinceTime, board, trip }: UpdatesStartInput): Result<ResolvedUpdates, ValidationError> => {
  if (since !== undefined && sinceTime !== undefined) return err(refuse('since_time', 'pass either since or since_time, not both'));
  if (since !== undefined) return followSince(since, board, trip);
  return ok({ start: sinceTime === undefined ? { kind: 'recent' } : { kind: 'time', at: sinceTime }, board, trip });
};
