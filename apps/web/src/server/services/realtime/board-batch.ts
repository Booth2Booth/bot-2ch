import type { Thread, ThreadID, ThreadState } from '@bot-2ch/domain/model';
import { isAway, place } from './placement';
import type { Placement } from './placement';

// Board room batching (design spec §2.3; specs/room.qnt module boardBatch). The DO hibernates, so each notify
// and alarm rebuilds the state from ctx.storage and the runtime alarm, runs one transition, runs fx
// once when the state changed (a new reference), and drops the state.

/** BOARD_BATCH_MS after the first change, the alarm sends every pending change at once. */
export const BOARD_BATCH_MS = 1000;

/** Deleted threads the room remembers, so a late retried upsert never brings one back (oldest dropped first). */
export const MAX_TOMBSTONES = 500;

export type BoardChange =
  | { readonly kind: 'upsert'; readonly thread: Thread }
  | { readonly kind: 'deleted'; readonly threadID: ThreadID }
  /** The thread moved to another board: its row goes, but unlike a deletion it can come back. */
  | { readonly kind: 'departed'; readonly threadID: ThreadID };

/** What a notify carries: a move is numbered, so the room can tell a late one. */
export type BoardNotice =
  | Extract<BoardChange, { kind: 'upsert' | 'deleted' }>
  | { readonly kind: 'departed'; readonly threadID: ThreadID; readonly move: number }
  | { readonly kind: 'arrived'; readonly thread: Thread; readonly move: number };

/** At most one change per thread. */
export type BoardBatch = readonly BoardChange[];

export type AlarmMark = 'unset' | 'set';

/** An alarm for a socket's later deadline does not count: the batch must not wait for it. */
export const batchAlarmMark = (alarm: number | null, now: number): AlarmMark => (alarm !== null && alarm <= now + BOARD_BATCH_MS ? 'set' : 'unset');

type Stored = { readonly pending: BoardBatch; readonly alarm: AlarmMark; readonly deleted: readonly ThreadID[]; readonly placements: readonly Placement[] };

export type BoardBatchState =
  | ({ readonly kind: 'idle' } & Stored)
  | ({ readonly kind: 'queued' } & Stored)
  | { readonly kind: 'flushing'; readonly batch: BoardBatch }
  /** The board itself was deleted: told at once, neither batched nor stored (the pages pull the board). */
  | { readonly kind: 'announcing' };

export type BoardBatchEvent = { readonly kind: 'notify'; readonly change: BoardNotice } | { readonly kind: 'alarm' } | { readonly kind: 'boardDeleted' };

export type BoardBatchEffect =
  | { readonly kind: 'storePending'; readonly pending: BoardBatch }
  | { readonly kind: 'storeDeleted'; readonly deleted: readonly ThreadID[] }
  | { readonly kind: 'storePlacements'; readonly placements: readonly Placement[] }
  | { readonly kind: 'setAlarm'; readonly delayMs: number }
  | { readonly kind: 'clearPending' }
  | { readonly kind: 'broadcast'; readonly batch: BoardBatch }
  | { readonly kind: 'broadcastBoardDeleted' };

export const restoreBoardBatch = (pending: BoardBatch | undefined, alarm: AlarmMark, deleted: readonly ThreadID[] | undefined, placements: readonly Placement[] | undefined): BoardBatchState => ({
  kind: 'idle',
  pending: pending ?? [],
  alarm,
  deleted: deleted ?? [],
  placements: placements ?? [],
});

export const changedThreadID = (change: BoardChange | BoardNotice): ThreadID => {
  switch (change.kind) {
    case 'upsert':
    case 'arrived':
      return change.thread.id;
    case 'deleted':
    case 'departed':
      return change.threadID;
    default: {
      const _exhaustive: never = change;
      return _exhaustive;
    }
  }
};

const stateRank = (state: ThreadState): number => {
  switch (state.kind) {
    case 'open':
      return 0;
    case 'full':
      return 1;
    case 'archived':
      return 2;
    case 'deleted':
      return 3;
    default: {
      const _exhaustive: never = state;
      return _exhaustive;
    }
  }
};

/** One version order for a thread row (the batch and the client cache): post count, last post, then state. */
export const compareThreadVersion = (a: Thread, b: Thread): number => a.postCount - b.postCount || a.lastPostedAt - b.lastPostedAt || stateRank(a.state) - stateRank(b.state);

/** Whether `next` should replace `current` (same thread): a deletion is final, a departure and an upsert replace each other, else the newer row wins. */
const supersedes = (current: BoardChange, next: BoardChange): boolean => {
  switch (current.kind) {
    case 'deleted':
      return false;
    case 'upsert':
      return next.kind !== 'upsert' || compareThreadVersion(next.thread, current.thread) > 0;
    case 'departed':
      return next.kind !== 'departed';
    default: {
      const _exhaustive: never = current;
      return _exhaustive;
    }
  }
};

/** Keeps the newest change per thread; returns the same batch when nothing changes. */
export const mergeChange = (batch: BoardBatch, change: BoardChange): BoardBatch => {
  const id = changedThreadID(change);
  const current = batch.find((entry) => changedThreadID(entry) === id);
  if (current === undefined) return [...batch, change];
  if (!supersedes(current, change)) return batch;
  return batch.map((entry) => (entry === current ? change : entry));
};

const ANNOUNCING: BoardBatchState = { kind: 'announcing' };

const tombstone = (deleted: readonly ThreadID[], change: BoardChange): readonly ThreadID[] => (change.kind === 'deleted' ? [...deleted, change.threadID].slice(-MAX_TOMBSTONES) : deleted);

const placementOf = (notice: BoardNotice): Placement | undefined => {
  switch (notice.kind) {
    case 'departed':
      return { threadID: notice.threadID, move: notice.move, place: 'away' };
    case 'arrived':
      return { threadID: notice.thread.id, move: notice.move, place: 'here' };
    case 'upsert':
    case 'deleted':
      return undefined;
    default: {
      const _exhaustive: never = notice;
      return _exhaustive;
    }
  }
};

const toChange = (notice: BoardNotice): BoardChange => {
  switch (notice.kind) {
    case 'arrived':
      return { kind: 'upsert', thread: notice.thread };
    case 'departed':
      return { kind: 'departed', threadID: notice.threadID };
    case 'upsert':
    case 'deleted':
      return notice;
    default: {
      const _exhaustive: never = notice;
      return _exhaustive;
    }
  }
};

type Idle = Extract<BoardBatchState, { kind: 'idle' }>;

/** All three are compared, or a retry of a half-stored notify would drop the mark it had not written yet. */
const changesNothing = (state: Idle, next: Stored): boolean => next.pending === state.pending && next.deleted === state.deleted && next.placements === state.placements && state.alarm === 'set';

const onNotice = (state: Idle, notice: BoardNotice): BoardBatchState => {
  const threadID = changedThreadID(notice);
  // A deleted thread stays deleted, even after the batch that carried the deletion was flushed.
  if (state.deleted.includes(threadID)) return state;
  const placement = placementOf(notice);
  const placements = placement === undefined ? state.placements : place(state.placements, placement);
  if (placement !== undefined && placements === state.placements) return state;
  // An upsert carries no move number, so a thread that is away ignores it (it may predate the departure).
  if (notice.kind === 'upsert' && isAway(placements, threadID)) return state;
  const change = toChange(notice);
  const pending = mergeChange(state.pending, change);
  const deleted = tombstone(state.deleted, change);
  const next: Stored = { pending, alarm: state.alarm, deleted, placements };
  return changesNothing(state, next) ? state : { kind: 'queued', ...next };
};

const onIdle = (state: Idle, event: BoardBatchEvent): BoardBatchState => {
  switch (event.kind) {
    case 'notify':
      return onNotice(state, event.change);
    case 'alarm':
      return state.pending.length > 0 ? { kind: 'flushing', batch: state.pending } : state;
    case 'boardDeleted':
      return ANNOUNCING;
    default: {
      const _exhaustive: never = event;
      return _exhaustive;
    }
  }
};

/** A rebuilt state handles one event; every later event is a no-op. */
const onHandled = (state: Exclude<BoardBatchState, { kind: 'idle' }>, event: BoardBatchEvent): BoardBatchState => {
  switch (event.kind) {
    case 'notify':
    case 'alarm':
    case 'boardDeleted':
      return state;
    default: {
      const _exhaustive: never = event;
      return _exhaustive;
    }
  }
};

export const transition = (state: BoardBatchState, event: BoardBatchEvent): BoardBatchState => {
  switch (state.kind) {
    case 'idle':
      return onIdle(state, event);
    case 'queued':
    case 'flushing':
    case 'announcing':
      return onHandled(state, event);
    default: {
      const _exhaustive: never = state;
      return _exhaustive;
    }
  }
};

export const fx = (state: BoardBatchState): readonly BoardBatchEffect[] => {
  switch (state.kind) {
    case 'idle':
      return [];
    case 'queued': {
      // The alarm comes before the marks: a retry that finds its marks stored changes nothing and would not arm it.
      const arm: readonly BoardBatchEffect[] = state.alarm === 'unset' ? [{ kind: 'setAlarm', delayMs: BOARD_BATCH_MS }] : [];
      return [{ kind: 'storePending', pending: state.pending }, ...arm, { kind: 'storeDeleted', deleted: state.deleted }, { kind: 'storePlacements', placements: state.placements }];
    }
    case 'flushing':
      return [{ kind: 'clearPending' }, { kind: 'broadcast', batch: state.batch }];
    case 'announcing':
      return [{ kind: 'broadcastBoardDeleted' }];
    default: {
      const _exhaustive: never = state;
      return _exhaustive;
    }
  }
};
