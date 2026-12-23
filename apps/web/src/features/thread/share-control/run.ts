import { CancelledError } from '@tanstack/react-query';
import { ApiError } from '../../api/client';
import { createDriver } from '../../automaton/driver';
import type { Driver } from '../../automaton/driver';
import type { LinkOutcome } from '../share';
import type { ShareLink } from '../../../server/services/types';
import { fx, initialShareControl, transition } from './machine';
import type { ReadFailure, ShareControlEffect, ShareControlEvent, ShareControlState, ShareFailure } from './machine';

// The driver of machine.ts: the three requests are injected (bound to one thread) with the clipboard and the notice,
// and every answer goes back in as an event, so none of them rejects.

export type ShareControlDeps = {
  readonly load: () => Promise<ShareLink | null>;
  /** Reads again a status that may be old. */
  readonly check: () => Promise<ShareLink | null>;
  readonly publish: () => Promise<ShareLink>;
  /** Ends this link, never a newer one of the thread. */
  readonly revoke: (url: string) => Promise<void>;
  /** Starts writing a URL that is still to come; answers failed instead of rejecting. */
  readonly copy: (url: Promise<string>) => Promise<LinkOutcome>;
  readonly report: (outcome: LinkOutcome) => void;
};

type Dispatch = (event: ShareControlEvent) => void;

const ISSUED: ShareControlEvent = { kind: 'issued' };

/** No share host, or the thread is gone: nothing to offer. */
const isUnavailable = (error: ApiError): boolean => error.code === 'SHARE_UNAVAILABLE' || error.status === 404;

/** The write guard's refusals have words of their own. Anything else may pass on a retry. */
export const failureOf = (error: unknown): ShareFailure => {
  if (!(error instanceof ApiError)) return 'failed';
  if (isUnavailable(error)) return 'unavailable';
  if (error.code === 'PRINCIPAL_BANNED') return 'banned';
  return error.status === 429 ? 'limited' : 'failed';
};

/** A read cancelled in the query cache has no answer of its own. */
const readFailureOf = (error: unknown): ReadFailure => {
  if (error instanceof CancelledError) return 'cancelled';
  return error instanceof ApiError && isUnavailable(error) ? 'unavailable' : 'failed';
};

const load = async (deps: ShareControlDeps, dispatch: Dispatch): Promise<void> => {
  try {
    const share = await deps.load();
    dispatch({ kind: 'answered', answer: { kind: 'loaded', url: share === null ? null : share.url } });
  } catch (error) {
    const failure = readFailureOf(error);
    // No share host is the normal answer of a deployment without one; anything else is worth a look.
    if (failure === 'failed') console.warn('[share-control] load', error);
    dispatch({ kind: 'answered', answer: { kind: 'loadFailed', failure } });
  }
};

/** Answered as the check of a status that may be old. */
const check = async (deps: ShareControlDeps, dispatch: Dispatch): Promise<void> => {
  try {
    const share = await deps.check();
    dispatch({ kind: 'answered', answer: { kind: 'checked', url: share === null ? null : share.url } });
  } catch (error) {
    const failure = readFailureOf(error);
    if (failure === 'failed') console.warn('[share-control] check', error);
    dispatch({ kind: 'answered', answer: { kind: 'checkFailed', failure } });
  }
};

const publishedURL = async (deps: ShareControlDeps): Promise<string> => (await deps.publish()).url;

/** The copy starts with the request, before any await: the press's user activation is gone by the answer. */
const publish = async (deps: ShareControlDeps, dispatch: Dispatch): Promise<void> => {
  const pending = publishedURL(deps);
  const copying = deps.copy(pending);
  try {
    const url = await pending;
    dispatch({ kind: 'answered', answer: { kind: 'published', url } });
    dispatch({ kind: 'copied', url, outcome: await copying });
  } catch (error) {
    dispatch({ kind: 'answered', answer: { kind: 'rejected', failure: failureOf(error) } });
  }
};

const revoke = async (deps: ShareControlDeps, url: string, dispatch: Dispatch): Promise<void> => {
  try {
    await deps.revoke(url);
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
    case 'check':
      void check(deps, dispatch);
      return;
    case 'publish':
      void publish(deps, dispatch);
      return;
    case 'revoke':
      void revoke(deps, effect.url, dispatch);
      return;
    case 'report':
      deps.report(effect.outcome);
      return;
    default: {
      const _exhaustive: never = effect;
      return _exhaustive;
    }
  }
};

/** `initial` is `shareControlFrom` a cached status, or `public` for a link another read keeps true: that one ignores mount and focus. */
export const createShareControl = (deps: ShareControlDeps, initial: ShareControlState = initialShareControl): Driver<ShareControlState, ShareControlEvent> =>
  createDriver<ShareControlState, ShareControlEvent, ShareControlEffect>(initial, {
    transition,
    fx,
    issued: ISSUED,
    run: (effect, dispatch) => run(deps, effect, dispatch),
  });
