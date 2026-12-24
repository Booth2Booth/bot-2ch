import { ApiError } from '../../api/client';
import { createDriver } from '../../automaton/driver';
import type { Driver } from '../../automaton/driver';
import { fx, initialMove, transition } from './machine';
import type { Move, MoveEffect, MoveEvent, MoveFailure, MoveState } from './machine';

// The driver of machine.ts: the request, the cache and the navigation are injected, and every answer goes back
// in as an event.

export type MoveDeps = {
  readonly move: (move: Move) => Promise<void>;
  /** The caches show the thread on its new board. */
  readonly relocate: (move: Move) => void;
  /** The URL takes the new board; the page stays. */
  readonly follow: (move: Move) => void;
  /** The list of boards to move to is read again. */
  readonly reread: () => void;
};

const ISSUED: MoveEvent = { kind: 'issued' };

/** A status says little alone here: two refusals share 409 and two share 404. */
const REFUSALS: Readonly<Record<string, MoveFailure | 'alreadyThere'>> = {
  '409 ALREADY_ON_BOARD': 'alreadyThere',
  '409 THREAD_MOVED': 'moved',
  '404 THREAD_NOT_FOUND': 'threadGone',
  '404 BOARD_NOT_FOUND': 'boardGone',
};

const byStatus = (status: number): MoveFailure => {
  switch (status) {
    case 403:
      return 'forbidden';
    case 400:
      return 'invalid';
    default:
      return 'unavailable';
  }
};

export const failureOf = (error: unknown): MoveFailure | 'alreadyThere' => {
  if (!(error instanceof ApiError)) return 'unavailable';
  return REFUSALS[`${error.status} ${error.code}`] ?? byStatus(error.status);
};

/** Runs the request; its answer comes back as an event, so the promise never rejects. */
const request = async (deps: MoveDeps, move: Move, dispatch: (event: MoveEvent) => void): Promise<void> => {
  try {
    await deps.move(move);
    dispatch({ kind: 'succeeded' });
  } catch (error) {
    dispatch({ kind: 'rejected', failure: failureOf(error) });
  }
};

const run = (deps: MoveDeps, effect: MoveEffect, dispatch: (event: MoveEvent) => void): void => {
  switch (effect.kind) {
    case 'move':
      void request(deps, effect.move, dispatch);
      return;
    case 'relocate':
      deps.relocate(effect.move);
      return;
    case 'follow':
      deps.follow(effect.move);
      return;
    case 'reread':
      deps.reread();
      return;
    default: {
      const _exhaustive: never = effect;
      return _exhaustive;
    }
  }
};

export const createMoveControl = (deps: MoveDeps): Driver<MoveState, MoveEvent> =>
  createDriver<MoveState, MoveEvent, MoveEffect>(initialMove, {
    transition,
    fx,
    issued: ISSUED,
    run: (effect, dispatch) => run(deps, effect, dispatch),
  });
