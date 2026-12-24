import { err, ok } from 'neverthrow';
import type { Result } from 'neverthrow';
import { ValidationError } from './errors';
import type { EpochMillis, PageCursor, SearchCursor, ThreadSort, UpdatesCursor } from './model';
import { MAX_SCORE } from './rank-fusion';
import type { Ranked } from './rank-fusion';
import type { SearchSort, SortOrder } from './read-params';

// Opaque cursors. Clients pass them back unchanged; the version prefix lets the format change later.

/** Keyset position in a list: the sort key (last_posted_at / created_at) and the id that breaks ties. */
export type PageKey = { readonly at: EpochMillis; readonly id: string };

const UPDATES_PREFIX = 'u1_';
const PAGE_PREFIX = 'p2_';
const SEARCH_PREFIX = 's1_';
const NUMBER36 = /^(0|[1-9a-z][0-9a-z]*)$/;
/** The latest time a Date can hold. */
const MAX_TIME = 8.64e15;
const KEY_ID = /^[0-9A-Za-z-]+$/;

const invalid = (path: string): ValidationError => new ValidationError([{ path, message: 'invalid cursor' }]);

/** Canonical base-36 non-negative safe integer. */
const parseBase36 = (text: string): number | undefined => {
  const value = Number.parseInt(text, 36);
  return NUMBER36.test(text) && Number.isSafeInteger(value) ? value : undefined;
};

export const encodeUpdatesCursor = (seq: number): UpdatesCursor => `${UPDATES_PREFIX}${seq.toString(36)}` as UpdatesCursor;

export const decodeUpdatesCursor = (raw: string): Result<number, ValidationError> => {
  const seq = raw.startsWith(UPDATES_PREFIX) ? parseBase36(raw.slice(UPDATES_PREFIX.length)) : undefined;
  return seq === undefined ? err(invalid('since')) : ok(seq);
};

/** The order a page cursor was issued under; a cursor only continues the same order. */
export type PageOrder = { readonly sort: ThreadSort; readonly direction: SortOrder };

const sortTag = (sort: ThreadSort): string => {
  switch (sort) {
    case 'bump':
      return 'b';
    case 'new':
      return 'n';
    default: {
      const _exhaustive: never = sort;
      return _exhaustive;
    }
  }
};

const directionTag = (direction: SortOrder): string => {
  switch (direction) {
    case 'asc':
      return 'a';
    case 'desc':
      return 'd';
    default: {
      const _exhaustive: never = direction;
      return _exhaustive;
    }
  }
};

const pagePrefix = (order: PageOrder): string => `${PAGE_PREFIX}${sortTag(order.sort)}${directionTag(order.direction)}_`;

export const encodePageCursor = (order: PageOrder, key: PageKey): PageCursor => `${pagePrefix(order)}${key.at.toString(36)}_${key.id}` as PageCursor;

export const decodePageCursor = (raw: string, order: PageOrder): Result<PageKey, ValidationError> => {
  const prefix = pagePrefix(order);
  const body = raw.slice(prefix.length);
  const separator = body.indexOf('_');
  const at = parseBase36(body.slice(0, separator));
  const id = body.slice(separator + 1);
  if (!raw.startsWith(prefix) || separator === -1 || at === undefined || !KEY_ID.test(id)) return err(invalid('cursor'));
  return ok({ at, id });
};

/**
 * Where a search page stopped: the post's seq, and for relevance its score before it and the window's `ceiling`
 * (relevance ranks the newest matches up to that seq, so a post written later never joins the pages).
 * `start` is the time a search that reads a bounded part began at; a later page keeps it, or moves it up to its limit.
 */
export type SearchAfter = ({ readonly kind: 'seq'; readonly seq: number } | { readonly kind: 'score'; readonly score: number; readonly seq: number; readonly ceiling: number }) & {
  readonly start?: EpochMillis;
};

const searchTag = (sort: SearchSort): string => {
  switch (sort) {
    case 'relevance':
      return 'r';
    case 'new':
      return 'n';
    case 'old':
      return 'o';
    default: {
      const _exhaustive: never = sort;
      return _exhaustive;
    }
  }
};

const searchPrefix = (sort: SearchSort): string => `${SEARCH_PREFIX}${searchTag(sort)}_`;

/** `score` and `ceiling` are kept only for relevance; new / old continue from the seq alone. */
export const encodeSearchCursor = (sort: SearchSort, last: { readonly score: number; readonly seq: number; readonly ceiling: number; readonly start?: EpochMillis }): SearchCursor => {
  const seq = last.seq.toString(36);
  const position = sort === 'relevance' ? `${last.score.toString(36)}_${seq}_${last.ceiling.toString(36)}` : seq;
  return `${searchPrefix(sort)}${position}${last.start === undefined ? '' : `~${last.start.toString(36)}`}` as SearchCursor;
};

const toRelevanceAfter = (numbers: readonly (number | undefined)[]): SearchAfter | undefined => {
  const [score, seq, ceiling, ...rest] = numbers;
  if (score === undefined || seq === undefined || ceiling === undefined || rest.length > 0 || seq > ceiling) return undefined;
  return { kind: 'score', score, seq, ceiling };
};

const toSearchAfter = (sort: SearchSort, numbers: readonly (number | undefined)[]): SearchAfter | undefined => {
  if (sort === 'relevance') return toRelevanceAfter(numbers);
  const [seq, ...rest] = numbers;
  return seq === undefined || rest.length > 0 ? undefined : { kind: 'seq', seq };
};

const withStart = (after: SearchAfter | undefined, starts: readonly (number | undefined)[]): SearchAfter | undefined => {
  if (after === undefined || starts.length === 0) return after;
  const [start, ...rest] = starts;
  return start === undefined || start > MAX_TIME || rest.length > 0 ? undefined : { ...after, start };
};

export const decodeSearchCursor = (raw: string, sort: SearchSort): Result<SearchAfter, ValidationError> => {
  const prefix = searchPrefix(sort);
  if (!raw.startsWith(prefix)) return err(invalid('cursor'));
  const parts = raw.slice(prefix.length).split('~');
  const position = parts.slice(0, 1).flatMap((part) => part.split('_'));
  const after = withStart(toSearchAfter(sort, position.map(parseBase36)), parts.slice(1).map(parseBase36));
  return after === undefined ? err(invalid('cursor')) : ok(after);
};

/** The modes whose hits come from a bounded set of candidates. */
export type CandidateMode = 'semantic' | 'hybrid';

/**
 * What a semantic or hybrid search has still to show, in order. The cursor carries it whole: asking the index again
 * would rank other candidates. `start` is as in SearchAfter, for the keyword half of a hybrid search.
 */
export type CandidateRest = { readonly rest: readonly Ranked[]; readonly start?: EpochMillis };

export const MAX_CANDIDATES = 100;

const CANDIDATE_PREFIX = 's2_';

const modeTag = (mode: CandidateMode): string => {
  switch (mode) {
    case 'semantic':
      return 's';
    case 'hybrid':
      return 'h';
    default: {
      const _exhaustive: never = mode;
      return _exhaustive;
    }
  }
};

const candidatePrefix = (mode: CandidateMode, sort: SearchSort): string => `${CANDIDATE_PREFIX}${modeTag(mode)}${searchTag(sort)}_`;

/** A cursor of the keyword search, which a semantic or hybrid one that fell back to it goes on with. */
export const isKeywordCursor = (raw: string): boolean => raw.startsWith(SEARCH_PREFIX);

export const encodeCandidateCursor = (mode: CandidateMode, sort: SearchSort, { rest, start }: CandidateRest): SearchCursor => {
  const entries = rest.map(({ seq, score }) => `${seq.toString(36)}.${score.toString(36)}`).join('_');
  return `${candidatePrefix(mode, sort)}${entries}${start === undefined ? '' : `~${start.toString(36)}`}` as SearchCursor;
};

const toRanked = (entry: string): readonly Ranked[] => {
  const [seq, score, ...others] = entry.split('.').map(parseBase36);
  return seq === undefined || score === undefined || score > MAX_SCORE || others.length > 0 ? [] : [{ seq, score }];
};

export const decodeCandidateCursor = (raw: string, mode: CandidateMode, sort: SearchSort): Result<CandidateRest, ValidationError> => {
  const prefix = candidatePrefix(mode, sort);
  if (!raw.startsWith(prefix)) return err(invalid('cursor'));
  const [list = '', ...starts] = raw.slice(prefix.length).split('~');
  const entries = list.split('_');
  const rest = entries.flatMap(toRanked);
  const start = starts.map(parseBase36);
  if (rest.length !== entries.length || rest.length > MAX_CANDIDATES || start.length > 1 || start.some((at) => at === undefined || at > MAX_TIME)) return err(invalid('cursor'));
  return ok({ rest, ...(start[0] === undefined ? {} : { start: start[0] }) });
};
