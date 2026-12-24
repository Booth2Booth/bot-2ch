import type { ThreadID } from '@bot-2ch/domain/model';

// Which move of a thread a board room saw last (specs/room.qnt `placements`). Moves are numbered by their
// thread_moves row, so a signal that arrives late never undoes a newer one.

export type Placement = { readonly threadID: ThreadID; readonly move: number; readonly place: 'here' | 'away' };

/** Moved threads the room remembers, oldest dropped first; the pages' periodic pull mends their lists after a dropped one. */
export const MAX_PLACEMENTS = 500;

export const isAway = (placements: readonly Placement[], threadID: ThreadID): boolean => placements.some((entry) => entry.threadID === threadID && entry.place === 'away');

/** The same reference when `next.move` is not above the move already known for the thread. */
export const place = (placements: readonly Placement[], next: Placement): readonly Placement[] => {
  const known = placements.find((entry) => entry.threadID === next.threadID);
  if (known !== undefined && next.move <= known.move) return placements;
  return [...placements.filter((entry) => entry !== known), next].slice(-MAX_PLACEMENTS);
};
