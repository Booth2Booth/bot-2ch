import { err, ok } from 'neverthrow';
import type { Result } from 'neverthrow';
import type { z } from 'zod';
import { ValidationError } from './errors';
import type { EpochMillis } from './model';

// latest_posts paging: newest first by seq. A post written while paging gets a higher seq, so later pages
// (strictly below the cursor) never repeat or skip a row (specs/keyset-paging.qnt, the correctDesc instance).

export type LatestCursor = string & z.$brand<'LatestCursor'>;

const PREFIX = 'l1_';
const NUMBER36 = /^(0|[1-9a-z][0-9a-z]*)$/;

const MAX_TIME = 8.64e15;

/** Below `seq`. `start` is the time a read of a bounded part began at; later pages keep it, unless more was written than a page may read. */
export type LatestAfter = { readonly seq: number; readonly start?: EpochMillis };

export const encodeLatestCursor = ({ seq, start }: LatestAfter): LatestCursor => `${PREFIX}${seq.toString(36)}${start === undefined ? '' : `~${start.toString(36)}`}` as LatestCursor;

const parseBase36 = (text: string): number | undefined => {
  const value = Number.parseInt(text, 36);
  return NUMBER36.test(text) && Number.isSafeInteger(value) ? value : undefined;
};

const toAfter = (numbers: readonly (number | undefined)[]): LatestAfter | undefined => {
  const [seq, start, ...rest] = numbers;
  if (seq === undefined || rest.length > 0) return undefined;
  if (numbers.length === 1) return { seq };
  return start === undefined || start > MAX_TIME ? undefined : { seq, start };
};

export const decodeLatestCursor = (raw: string): Result<LatestAfter, ValidationError> => {
  const after = raw.startsWith(PREFIX) ? toAfter(raw.slice(PREFIX.length).split('~').map(parseBase36)) : undefined;
  return after === undefined ? err(new ValidationError([{ path: 'cursor', message: 'invalid cursor' }])) : ok(after);
};

/** `rows` are the newest `limit + 1` rows below the cursor. */
export const latestPage = <T extends { readonly seq: number }>(rows: readonly T[], limit: number, start?: EpochMillis): { readonly items: readonly T[]; readonly nextCursor: LatestCursor | null } => {
  const items = rows.slice(0, limit);
  const last = items.at(-1);
  return { items, nextCursor: rows.length > limit && last !== undefined ? encodeLatestCursor({ seq: last.seq, start }) : null };
};
