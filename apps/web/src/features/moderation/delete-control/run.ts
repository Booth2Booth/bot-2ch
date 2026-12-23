import { ApiError } from '../../api/client';
import { createDriver } from '../../automaton/driver';
import type { Driver } from '../../automaton/driver';
import { fx, initialDelete, transition } from './machine';
import type { DeleteEffect, DeleteEvent, DeleteFailure, DeleteState, DeleteTarget, Deletion } from './machine';

// The driver of machine.ts: the request, the cache and the navigation are injected, and every answer goes back
// in as an event (the automaton decides what a 404 means).

export type DeleteDeps = {
  readonly remove: (deletion: Deletion) => Promise<void>;
  /** The caches drop the target: it is gone. */
  readonly forget: (deletion: Deletion) => void;
  /** Away from the page that went with a board or a thread; never called for a post. */
  readonly leave: (target: DeleteTarget) => void;
};

const ISSUED: DeleteEvent = { kind: 'issued' };

/** What a failed request means to the dialog. */
export const failureOf = (error: unknown): DeleteFailure | 'notFound' => {
  if (!(error instanceof ApiError)) return 'unavailable';
  switch (error.status) {
    case 404:
      return 'notFound';
    case 403:
      return 'forbidden';
    case 400:
      return 'invalid';
    default:
      return 'unavailable';
  }
};

/** Runs the request; its answer comes back as an event, so the promise never rejects. */
const request = async (deps: DeleteDeps, deletion: Deletion, dispatch: (event: DeleteEvent) => void): Promise<void> => {
  try {
    await deps.remove(deletion);
    dispatch({ kind: 'succeeded' });
  } catch (error) {
    dispatch({ kind: 'rejected', failure: failureOf(error) });
  }
};

const run = (deps: DeleteDeps, effect: DeleteEffect, dispatch: (event: DeleteEvent) => void): void => {
  switch (effect.kind) {
    case 'delete':
      void request(deps, effect.deletion, dispatch);
      return;
    case 'forget':
      deps.forget(effect.deletion);
      return;
    case 'leave':
      deps.leave(effect.target);
      return;
    default: {
      const _exhaustive: never = effect;
      return _exhaustive;
    }
  }
};

export const createDeleteControl = (deps: DeleteDeps): Driver<DeleteState, DeleteEvent> =>
  createDriver<DeleteState, DeleteEvent, DeleteEffect>(initialDelete, {
    transition,
    fx,
    issued: ISSUED,
    run: (effect, dispatch) => run(deps, effect, dispatch),
  });
