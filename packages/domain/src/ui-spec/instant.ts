import { z } from 'zod';

import type { EpochMillis } from '../model';

// RFC 3339 §5.6 allows `t` and `z` in lower case; zod checks the calendar (no 02-30, no 24:00) on the upper-cased text.
// A leap second (`:60`) is rejected: neither zod nor Date reads one.
const upperCaseDateTimeSchema = z.iso.datetime({ offset: true });

/** `YYYY-MM-DDTHH:MM:SS(.fraction)?(Z|±HH:MM)`: seconds and an offset are required. */
export const isRFC3339 = (text: string): boolean => upperCaseDateTimeSchema.safeParse(text.toUpperCase()).success;

/** Written like one, whether or not the day and the time exist. */
export const looksLikeRFC3339 = (text: string): boolean => /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})$/i.test(text);

/** The instant of an RFC 3339 date-time, in either case (engines other than V8 may not read a lowercase `t`). */
export const parseInstant = (iso: string): EpochMillis => Date.parse(iso.toUpperCase());

/** The written wall clock and offset to the second (`Z` as `+00:00`), or the text as it is when it is not RFC 3339. */
export const formatInstant = (iso: string): string => {
  if (!isRFC3339(iso)) return iso;
  const upper = iso.toUpperCase();
  return `${upper.slice(0, 19)}${upper.endsWith('Z') ? '+00:00' : upper.slice(-6)}`;
};

/** The earliest and the latest instant as an ISO 8601 interval (`start/end`), or one time when they are the same instant. */
export const formatRange = (isos: readonly string[]): string => {
  const [head, ...rest] = isos;
  if (head === undefined) return '';
  const earliest = rest.reduce((a, b) => (parseInstant(b) < parseInstant(a) ? b : a), head);
  const latest = rest.reduce((a, b) => (parseInstant(b) > parseInstant(a) ? b : a), head);
  return earliest === latest ? formatInstant(earliest) : `${formatInstant(earliest)}/${formatInstant(latest)}`;
};
