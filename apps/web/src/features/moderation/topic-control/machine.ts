import type { ThreadID } from '@bot-2ch/domain/model';
import { DEFAULT_TOPIC_DAYS, type TopicDays, type TopicID, topicAskSchema } from '@bot-2ch/domain/thread-topic';

// An admin's topic dialog and its request. A second press while `submitting` does nothing: the service lets two
// identical sets in flight replace each other, so this is what prevents it. Once the control unmounts
// (`detached`), a late success or lost answer only reads the topics again.

export type TopicTarget = { readonly kind: 'set'; readonly threadID: ThreadID } | { readonly kind: 'end'; readonly topicID: TopicID };

export type TopicInput = { readonly ask: string; readonly days: TopicDays };

export type TopicRequest = { readonly kind: 'set'; readonly threadID: ThreadID; readonly ask: string; readonly days: TopicDays } | { readonly kind: 'end'; readonly topicID: TopicID };

/** Why a request changed nothing; the admin may retry. */
export type TopicFailure = 'forbidden' | 'invalid' | 'threadGone' | 'threadClosed' | 'limit' | 'unavailable';

export type TopicState =
  | { readonly kind: 'idle' }
  | { readonly kind: 'editing'; readonly target: TopicTarget; readonly input: TopicInput }
  | { readonly kind: 'submitting'; readonly request: TopicRequest; readonly input: TopicInput; readonly sent: 'requested' | 'sent' }
  /** `reread`: the request may have been a success (the answer was lost), so the topics are to be read again. */
  | { readonly kind: 'failed'; readonly target: TopicTarget; readonly input: TopicInput; readonly failure: TopicFailure; readonly reread: 'requested' | 'none' }
  | { readonly kind: 'done' }
  | { readonly kind: 'detached'; readonly answer: 'waiting' | 'arrived' | 'settled' };

export type TopicEvent =
  | { readonly kind: 'open'; readonly target: TopicTarget }
  | { readonly kind: 'cancel' }
  | { readonly kind: 'askChanged'; readonly value: string }
  | { readonly kind: 'daysChanged'; readonly days: TopicDays }
  | { readonly kind: 'submit' }
  | { readonly kind: 'succeeded' }
  | { readonly kind: 'rejected'; readonly failure: TopicFailure }
  | { readonly kind: 'issued' }
  | { readonly kind: 'detached' };

export type TopicEffect = { readonly kind: 'request'; readonly request: TopicRequest } | { readonly kind: 'refresh' };

/** Every event but `detached`, which transition handles for every state at once. */
type LiveEvent = Exclude<TopicEvent, { readonly kind: 'detached' }>;

type Editable = Extract<TopicState, { kind: 'editing' | 'failed' }>;

const IDLE: TopicState = { kind: 'idle' };
export const initialTopic: TopicState = IDLE;

const SETTLED: TopicState = { kind: 'detached', answer: 'settled' };

/** What `submit` would send: an end as it is, a set with an ask within topicAskSchema. */
const requestOf = ({ target, input }: Editable): TopicRequest | undefined => {
  switch (target.kind) {
    case 'end':
      return target;
    case 'set': {
      const ask = topicAskSchema.safeParse(input.ask);
      return ask.success ? { ...target, ask: ask.data, days: input.days } : undefined;
    }
    default: {
      const _exhaustive: never = target;
      return _exhaustive;
    }
  }
};

export const canSubmit = (state: TopicState): boolean => {
  switch (state.kind) {
    case 'editing':
    case 'failed':
      return requestOf(state) !== undefined;
    case 'idle':
    case 'submitting':
    case 'done':
    case 'detached':
      return false;
    default: {
      const _exhaustive: never = state;
      return _exhaustive;
    }
  }
};

const onIdle = (state: Extract<TopicState, { kind: 'idle' }>, event: LiveEvent): TopicState => {
  switch (event.kind) {
    case 'open':
      return { kind: 'editing', target: event.target, input: { ask: '', days: DEFAULT_TOPIC_DAYS } };
    case 'cancel':
    case 'askChanged':
    case 'daysChanged':
    case 'submit':
    case 'succeeded':
    case 'rejected':
    case 'issued':
      return state;
    default: {
      const _exhaustive: never = event;
      return _exhaustive;
    }
  }
};

const submitted = (state: Editable): TopicState => {
  const request = requestOf(state);
  return request === undefined ? state : { kind: 'submitting', request, input: state.input, sent: 'requested' };
};

const rereadIssued = (state: Editable): TopicState => (state.kind === 'failed' && state.reread === 'requested' ? { ...state, reread: 'none' } : state);

/** Editing and failed take the same input events; failed forgets its failure on any edit. */
const onInput = (state: Editable, event: LiveEvent): TopicState => {
  switch (event.kind) {
    case 'cancel':
      return IDLE;
    case 'askChanged':
      return { kind: 'editing', target: state.target, input: { ...state.input, ask: event.value } };
    case 'daysChanged':
      return { kind: 'editing', target: state.target, input: { ...state.input, days: event.days } };
    case 'submit':
      return submitted(state);
    case 'issued':
      return rereadIssued(state);
    case 'open':
    case 'succeeded':
    case 'rejected':
      return state;
    default: {
      const _exhaustive: never = event;
      return _exhaustive;
    }
  }
};

type Submitting = Extract<TopicState, { kind: 'submitting' }>;

const targetOf = (request: TopicRequest): TopicTarget => {
  switch (request.kind) {
    case 'set':
      return { kind: 'set', threadID: request.threadID };
    case 'end':
      return request;
    default: {
      const _exhaustive: never = request;
      return _exhaustive;
    }
  }
};

const failed = ({ request, input }: Submitting, failure: TopicFailure): TopicState => ({
  kind: 'failed',
  target: targetOf(request),
  input,
  failure,
  reread: failure === 'unavailable' ? 'requested' : 'none',
});

const onSubmitting = (state: Submitting, event: LiveEvent): TopicState => {
  switch (event.kind) {
    case 'issued':
      return state.sent === 'requested' ? { ...state, sent: 'sent' } : state;
    case 'succeeded':
      return { kind: 'done' };
    case 'rejected':
      return failed(state, event.failure);
    case 'open':
    case 'cancel':
    case 'askChanged':
    case 'daysChanged':
    case 'submit':
      return state;
    default: {
      const _exhaustive: never = event;
      return _exhaustive;
    }
  }
};

const onDone = (state: Extract<TopicState, { kind: 'done' }>, event: LiveEvent): TopicState => {
  switch (event.kind) {
    case 'issued':
      return IDLE;
    case 'open':
    case 'cancel':
    case 'askChanged':
    case 'daysChanged':
    case 'submit':
    case 'succeeded':
    case 'rejected':
      return state;
    default: {
      const _exhaustive: never = event;
      return _exhaustive;
    }
  }
};

/** The control unmounted: a request still on the wire is waited for, anything else is over. */
const detach = (state: TopicState): TopicState => {
  switch (state.kind) {
    case 'submitting':
      return { kind: 'detached', answer: 'waiting' };
    case 'detached':
      return state;
    case 'idle':
    case 'editing':
    case 'failed':
    case 'done':
      return SETTLED;
    default: {
      const _exhaustive: never = state;
      return _exhaustive;
    }
  }
};

type Detached = Extract<TopicState, { kind: 'detached' }>;

/** `mayHaveChanged`: a success, or a lost answer that may have been one, so the topics are read again. */
const lateAnswer = (state: Detached, mayHaveChanged: boolean): TopicState => {
  if (state.answer !== 'waiting') return state;
  return mayHaveChanged ? { kind: 'detached', answer: 'arrived' } : SETTLED;
};

/** After unmount: only the request's answer and the refresh's `issued` move on. */
const onDetached = (state: Detached, event: LiveEvent): TopicState => {
  switch (event.kind) {
    case 'succeeded':
      return lateAnswer(state, true);
    case 'rejected':
      return lateAnswer(state, event.failure === 'unavailable');
    case 'issued':
      return state.answer === 'arrived' ? SETTLED : state;
    case 'open':
    case 'cancel':
    case 'askChanged':
    case 'daysChanged':
    case 'submit':
      return state;
    default: {
      const _exhaustive: never = event;
      return _exhaustive;
    }
  }
};

export const transition = (state: TopicState, event: TopicEvent): TopicState => {
  if (event.kind === 'detached') return detach(state);
  switch (state.kind) {
    case 'idle':
      return onIdle(state, event);
    case 'editing':
    case 'failed':
      return onInput(state, event);
    case 'submitting':
      return onSubmitting(state, event);
    case 'done':
      return onDone(state, event);
    case 'detached':
      return onDetached(state, event);
    default: {
      const _exhaustive: never = state;
      return _exhaustive;
    }
  }
};

export const fx = (state: TopicState): readonly TopicEffect[] => {
  switch (state.kind) {
    case 'submitting':
      return state.sent === 'requested' ? [{ kind: 'request', request: state.request }] : [];
    case 'done':
      return [{ kind: 'refresh' }];
    case 'detached':
      return state.answer === 'arrived' ? [{ kind: 'refresh' }] : [];
    case 'failed':
      return state.reread === 'requested' ? [{ kind: 'refresh' }] : [];
    case 'idle':
    case 'editing':
      return [];
    default: {
      const _exhaustive: never = state;
      return _exhaustive;
    }
  }
};
