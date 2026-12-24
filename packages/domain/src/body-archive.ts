import { EXCERPT_CHARS } from './limits';
import type { EpochMillis } from './model';

// Mirrors specs/body-archive.qnt. One automaton per post and run of the hourly sweep, rebuilt from the row. A run that
// fails stops where it is: the next one starts from the row, and an object no row points at is swept (body-object.qnt).

/** The board whose old posts move: where the bot-2ch-memory plugin records by default. */
export const ARCHIVED_BOARD = 'agent-memory';

/** How long the whole text of a memory post stays in D1 and in the search index. */
export const BODY_ARCHIVE_WAIT_MS = 90 * 24 * 60 * 60 * 1000;

export type BodyArchive =
  | { readonly kind: 'inline'; readonly createdAt: EpochMillis; readonly chars: number }
  | { readonly kind: 'archiving' }
  | { readonly kind: 'stored'; readonly key: string }
  | { readonly kind: 'archived' };

export type BodyArchiveEvent = { readonly kind: 'sweep'; readonly now: EpochMillis } | { readonly kind: 'stored'; readonly key: string } | { readonly kind: 'switched' };

export type BodyArchiveEffect = { readonly kind: 'putBody' } | { readonly kind: 'switchBody'; readonly key: string };

/** A body no longer than its excerpt would save nothing in D1. */
const isDue = ({ createdAt, chars }: Extract<BodyArchive, { kind: 'inline' }>, now: EpochMillis): boolean => chars > EXCERPT_CHARS && now >= createdAt + BODY_ARCHIVE_WAIT_MS;

const onInline = (state: Extract<BodyArchive, { kind: 'inline' }>, event: BodyArchiveEvent): BodyArchive => {
  switch (event.kind) {
    case 'sweep':
      return isDue(state, event.now) ? { kind: 'archiving' } : state;
    case 'stored':
    case 'switched':
      return state;
    default: {
      const _exhaustive: never = event;
      return _exhaustive;
    }
  }
};

const onArchiving = (state: Extract<BodyArchive, { kind: 'archiving' }>, event: BodyArchiveEvent): BodyArchive => {
  switch (event.kind) {
    case 'stored':
      return { kind: 'stored', key: event.key };
    case 'sweep':
    case 'switched':
      return state;
    default: {
      const _exhaustive: never = event;
      return _exhaustive;
    }
  }
};

const onStored = (state: Extract<BodyArchive, { kind: 'stored' }>, event: BodyArchiveEvent): BodyArchive => {
  switch (event.kind) {
    case 'switched':
      return { kind: 'archived' };
    case 'sweep':
    case 'stored':
      return state;
    default: {
      const _exhaustive: never = event;
      return _exhaustive;
    }
  }
};

export const transition = (state: BodyArchive, event: BodyArchiveEvent): BodyArchive => {
  switch (state.kind) {
    case 'inline':
      return onInline(state, event);
    case 'archiving':
      return onArchiving(state, event);
    case 'stored':
      return onStored(state, event);
    case 'archived':
      return state;
    default: {
      const _exhaustive: never = state;
      return _exhaustive;
    }
  }
};

export const fx = (state: BodyArchive): readonly BodyArchiveEffect[] => {
  switch (state.kind) {
    case 'archiving':
      return [{ kind: 'putBody' }];
    case 'stored':
      return [{ kind: 'switchBody', key: state.key }];
    case 'inline':
    case 'archived':
      return [];
    default: {
      const _exhaustive: never = state;
      return _exhaustive;
    }
  }
};

export type ArchivableRow = { readonly createdAt: EpochMillis; readonly chars: number; readonly r2Key: string | null };

export const bodyArchiveOf = ({ createdAt, chars, r2Key }: ArchivableRow): BodyArchive => (r2Key === null ? { kind: 'inline', createdAt, chars } : { kind: 'archived' });
