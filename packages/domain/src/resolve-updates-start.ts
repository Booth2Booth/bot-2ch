import { err, ok } from 'neverthrow';
import type { Result } from 'neverthrow';
import { decodeUpdatesCursor } from './cursor';
import { ValidationError } from './errors';
import type { EpochMillis, UpdatesCursor } from './model';

/** Where get_updates starts reading: after a seq, from a time (resolved to a seq in the read's snapshot), or the recent posts. */
export type UpdatesStart = { readonly kind: 'seq'; readonly seq: number } | { readonly kind: 'recent' } | { readonly kind: 'time'; readonly at: EpochMillis };

export type UpdatesStartInput = { readonly since?: UpdatesCursor; readonly sinceTime?: EpochMillis };

export const resolveUpdatesStart = ({ since, sinceTime }: UpdatesStartInput): Result<UpdatesStart, ValidationError> => {
  if (since !== undefined && sinceTime !== undefined) return err(new ValidationError([{ path: 'since_time', message: 'pass either since or since_time, not both' }]));
  if (since !== undefined) return decodeUpdatesCursor(since).map((seq) => ({ kind: 'seq', seq }));
  if (sinceTime !== undefined) return ok({ kind: 'time', at: sinceTime });
  return ok({ kind: 'recent' });
};
