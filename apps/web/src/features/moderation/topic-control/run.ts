import { ApiError } from '../../api/client';
import { createDriver } from '../../automaton/driver';
import type { Driver } from '../../automaton/driver';
import { fx, initialTopic, transition } from './machine';
import type { TopicEffect, TopicEvent, TopicFailure, TopicRequest, TopicState } from './machine';

// The driver of machine.ts: the request and the cache are injected, and every answer goes back in as an event.

export type TopicDeps = {
  readonly send: (request: TopicRequest) => Promise<void>;
  /** The current topics are read again. */
  readonly refresh: () => void;
};

const ISSUED: TopicEvent = { kind: 'issued' };

/** A status says little alone here: three refusals share 409. */
const REFUSALS: Readonly<Record<string, TopicFailure>> = {
  '409 TOPIC_LIMIT': 'limit',
  '409 THREAD_FULL': 'threadClosed',
  '409 THREAD_ARCHIVED': 'threadClosed',
  '404 THREAD_NOT_FOUND': 'threadGone',
};

const byStatus = (status: number): TopicFailure => {
  switch (status) {
    case 403:
      return 'forbidden';
    case 400:
      return 'invalid';
    default:
      return 'unavailable';
  }
};

const failureOf = (error: unknown): TopicFailure => {
  if (!(error instanceof ApiError)) return 'unavailable';
  return REFUSALS[`${error.status} ${error.code}`] ?? byStatus(error.status);
};

/** What a request that threw comes to. Ending a topic that is not there leaves nothing to do. */
export const answerOf = (error: unknown, request: TopicRequest): TopicEvent => {
  const isGone = request.kind === 'end' && error instanceof ApiError && error.status === 404 && error.code === 'TOPIC_NOT_FOUND';
  return isGone ? { kind: 'succeeded' } : { kind: 'rejected', failure: failureOf(error) };
};

/** Runs the request; its answer comes back as an event, so the promise never rejects. */
const send = async (deps: TopicDeps, request: TopicRequest, dispatch: (event: TopicEvent) => void): Promise<void> => {
  try {
    await deps.send(request);
    dispatch({ kind: 'succeeded' });
  } catch (error) {
    dispatch(answerOf(error, request));
  }
};

const run = (deps: TopicDeps, effect: TopicEffect, dispatch: (event: TopicEvent) => void): void => {
  switch (effect.kind) {
    case 'request':
      void send(deps, effect.request, dispatch);
      return;
    case 'refresh':
      deps.refresh();
      return;
    default: {
      const _exhaustive: never = effect;
      return _exhaustive;
    }
  }
};

export const createTopicControl = (deps: TopicDeps): Driver<TopicState, TopicEvent> =>
  createDriver<TopicState, TopicEvent, TopicEffect>(initialTopic, {
    transition,
    fx,
    issued: ISSUED,
    run: (effect, dispatch) => run(deps, effect, dispatch),
  });
