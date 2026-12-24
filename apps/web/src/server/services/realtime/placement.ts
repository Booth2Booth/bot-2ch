import type { Thread, ThreadID } from '@bot-2ch/domain/model';

// Which move of a thread a board room saw last (specs/room.qnt `placements`). Moves are numbered by their
// thread_moves row, so a signal that arrives late never undoes a newer one.

type Moved = { readonly threadID: ThreadID; readonly move: number };

/** `postCount`: the thread's posts as read after it left. */
export type Placement = (Moved & { readonly place: 'here' }) | (Moved & { readonly place: 'away'; readonly postCount: number });

/** Moved threads the room remembers, oldest dropped first; the pages' periodic pull mends their lists after a dropped one. */
export const MAX_PLACEMENTS = 500;

/**
 * An upsert has no move number, so one of a thread that is away may predate the departure. One with more posts cannot:
 * the thread came back, and its `arrived` is late or lost. A placement stored without a count lets nothing pass.
 */
export const isMuted = (placements: readonly Placement[], thread: Thread): boolean =>
  placements.some((entry) => entry.threadID === thread.id && entry.place === 'away' && !(thread.postCount > entry.postCount));

/** The same reference when `next.move` is not above the move already known for the thread. */
export const place = (placements: readonly Placement[], next: Placement): readonly Placement[] => {
  const known = placements.find((entry) => entry.threadID === next.threadID);
  if (known !== undefined && next.move <= known.move) return placements;
  return [...placements.filter((entry) => entry !== known), next].slice(-MAX_PLACEMENTS);
};
