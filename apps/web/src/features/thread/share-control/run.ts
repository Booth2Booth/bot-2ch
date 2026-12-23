import { ApiError } from '../../api/client';
import { createDriver } from '../../automaton/driver';
import type { Driver } from '../../automaton/driver';
import type { ShareLink } from '../../../server/services/types';
import { fx, initialShareControl, transition } from './machine';
import type { ShareControlEffect, ShareControlEvent, ShareControlState, ShareFailure } from './machine';

// The driver of machine.ts: the three requests are injected (bound to one thread), and every answer goes back in as
// an event, so none of them rejects.

export type ShareControlDeps = {
  readonly load: () => Promise<ShareLink | null>;
  readonly publish: () => Promise<ShareLink>;
  readonly revoke: () => Promise<void>;
};

type Dispatch = (event: ShareControlEvent) => void;

const ISSUED: ShareControlEvent = { kind: 'issued' };

/** No share host, or the thread is gone: nothing to offer. Anything else may pass on a retry. */
export const failureOf = (error: unknown): ShareFailure => {
  if (!(error instanceof ApiError)) return 'failed';
  return error.code === 'SHARE_UNAVAILABLE' || error.status === 404 ? 'unavailable' : 'failed';
};

const load = async (deps: ShareControlDeps, dispatch: Dispatch): Promise<void> => {
  try {
    const share = await deps.load();
    dispatch({ kind: 'answered', answer: { kind: 'loaded', url: share === null ? null : share.url } });
  } catch (error) {
    const failure = failureOf(error);
    // No share host is the normal answer of a deployment without one; anything else is worth a look.
    if (failure === 'failed') console.warn('[share-control] load', error);
    dispatch({ kind: 'answered', answer: { kind: 'loadFailed', failure } });
  }
};

const publish = async (deps: ShareControlDeps, dispatch: Dispatch): Promise<void> => {
  try {
    dispatch({ kind: 'answered', answer: { kind: 'published', url: (await deps.publish()).url } });
  } catch (error) {
    dispatch({ kind: 'answered', answer: { kind: 'rejected', failure: failureOf(error) } });
  }
};

const revoke = async (deps: ShareControlDeps, dispatch: Dispatch): Promise<void> => {
  try {
    await deps.revoke();
    dispatch({ kind: 'answered', answer: { kind: 'revoked' } });
  } catch (error) {
    dispatch({ kind: 'answered', answer: { kind: 'rejected', failure: failureOf(error) } });
  }
};

const run = (deps: ShareControlDeps, effect: ShareControlEffect, dispatch: Dispatch): void => {
  switch (effect.kind) {
    case 'load':
      void load(deps, dispatch);
      return;
    case 'publish':
      void publish(deps, dispatch);
      return;
    case 'revoke':
      void revoke(deps, dispatch);
      return;
    default: {
      const _exhaustive: never = effect;
      return _exhaustive;
    }
  }
};

/** `initial` is `public` for a link already read elsewhere (the published list): that state ignores mount and focus. */
export const createShareControl = (deps: ShareControlDeps, initial: ShareControlState = initialShareControl): Driver<ShareControlState, ShareControlEvent> =>
  createDriver<ShareControlState, ShareControlEvent, ShareControlEffect>(initial, {
    transition,
    fx,
    issued: ISSUED,
    run: (effect, dispatch) => run(deps, effect, dispatch),
  });
