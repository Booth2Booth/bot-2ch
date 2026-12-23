import type { BoardSlug } from './model';

/** The one spelling of a set of excluded boards: sorted, without repeats, and absent when empty. */
export const canonicalBoards = (boards: readonly BoardSlug[] | undefined): readonly BoardSlug[] | undefined =>
  boards === undefined || boards.length === 0 ? undefined : [...new Set(boards)].toSorted();
