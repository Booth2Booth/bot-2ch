import type { BoardSlug, PostNo, ThreadID } from '@bot-2ch/domain/model';
import { reasonSchema } from '@bot-2ch/domain/schemas';

// An admin's delete dialog and its request (specs/page-delete.qnt), for a board, a thread or a post. A 404 answer means
// the target is already gone (an earlier attempt whose answer was lost, or another admin), so it ends the flow like a
// success. A board and a thread take their page with them; a post does not, so the dialog closes and may open on
// another. Once the control unmounts (`detached`), a late answer only forgets the caches: the reader is never moved.

export type DeleteTarget =
  | { readonly kind: 'board'; readonly board: BoardSlug }
  | { readonly kind: 'thread'; readonly threadID: ThreadID; readonly board: BoardSlug }
  | { readonly kind: 'post'; readonly threadID: ThreadID; readonly no: PostNo };

export type DeleteInput = { readonly reason: string; readonly typed: string };

/** What the request carries: the target and the reason, trimmed. */
export type Deletion = { readonly target: DeleteTarget; readonly reason: string };

/** Why a request did not delete the target; the admin may retry. */
export type DeleteFailure = 'forbidden' | 'invalid' | 'unavailable';

type LateAnswer = { readonly kind: 'waiting' | 'deleted'; readonly deletion: Deletion } | { readonly kind: 'settled' };

export type DeleteState =
  | { readonly kind: 'idle' }
  | { readonly kind: 'confirming'; readonly target: DeleteTarget; readonly input: DeleteInput }
  | { readonly kind: 'submitting'; readonly target: DeleteTarget; readonly input: DeleteInput; readonly request: 'requested' | 'sent' }
  | { readonly kind: 'failed'; readonly target: DeleteTarget; readonly input: DeleteInput; readonly failure: DeleteFailure }
  /** Deleted: `follow` is what comes after it (the caches, and leaving the page). */
  | { readonly kind: 'done'; readonly deletion: Deletion; readonly follow: 'requested' | 'issued' }
  | { readonly kind: 'detached'; readonly answer: LateAnswer };

export type DeleteEvent =
  | { readonly kind: 'open'; readonly target: DeleteTarget }
  | { readonly kind: 'cancel' }
  | { readonly kind: 'reasonChanged'; readonly value: string }
  | { readonly kind: 'typedChanged'; readonly value: string }
  | { readonly kind: 'submit' }
  | { readonly kind: 'succeeded' }
  | { readonly kind: 'rejected'; readonly failure: DeleteFailure | 'notFound' }
  | { readonly kind: 'issued' }
  | { readonly kind: 'detached' };

export type DeleteEffect =
  | { readonly kind: 'delete'; readonly deletion: Deletion }
  /** The caches no longer show the target. */
  | { readonly kind: 'forget'; readonly deletion: Deletion }
  /** Off the page that went with the target. */
  | { readonly kind: 'leave'; readonly target: DeleteTarget };

/** Every event but `detached`, which transition handles for every state at once. */
type LiveEvent = Exclude<DeleteEvent, { readonly kind: 'detached' }>;

const EMPTY: DeleteInput = { reason: '', typed: '' };

const IDLE: DeleteState = { kind: 'idle' };
export const initialDelete: DeleteState = IDLE;

/** What the admin types to confirm: a board's slug, for it takes every thread with it. A thread and a post ask for a reason alone. */
export const confirmTextOf = (target: DeleteTarget): string | undefined => {
  switch (target.kind) {
    case 'board':
      return target.board;
    case 'thread':
    case 'post':
      return undefined;
    default: {
      const _exhaustive: never = target;
      return _exhaustive;
    }
  }
};

/** Whether the page shows the target alone, and so goes with it. */
const takesThePage = (target: DeleteTarget): boolean => {
  switch (target.kind) {
    case 'board':
    case 'thread':
      return true;
    case 'post':
      return false;
    default: {
      const _exhaustive: never = target;
      return _exhaustive;
    }
  }
};

const fits = (target: DeleteTarget, input: DeleteInput): boolean => {
  const confirmText = confirmTextOf(target);
  return (confirmText === undefined || input.typed === confirmText) && reasonSchema.safeParse(input.reason).success;
};

/** Whether `submit` moves on: what the target asks for typed exactly, and a reason within reasonSchema. */
export const canSubmit = (state: DeleteState): boolean => {
  switch (state.kind) {
    case 'confirming':
    case 'failed':
      return fits(state.target, state.input);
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

/** Confirming and failed take the same input events; failed forgets its failure on any edit. */
const onInput = (state: Extract<DeleteState, { kind: 'confirming' | 'failed' }>, event: LiveEvent): DeleteState => {
  switch (event.kind) {
    case 'cancel':
      return IDLE;
    case 'reasonChanged':
      return { kind: 'confirming', target: state.target, input: { ...state.input, reason: event.value } };
    case 'typedChanged':
      return { kind: 'confirming', target: state.target, input: { ...state.input, typed: event.value } };
    case 'submit':
      return canSubmit(state) ? { kind: 'submitting', target: state.target, input: state.input, request: 'requested' } : state;
    case 'open':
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

const SETTLED: DeleteState = { kind: 'detached', answer: { kind: 'settled' } };

type Submitting = Extract<DeleteState, { kind: 'submitting' }>;

const deletionOf = ({ target, input }: Submitting): Deletion => ({ target, reason: input.reason.trim() });
const doneOf = (state: Submitting): DeleteState => ({ kind: 'done', deletion: deletionOf(state), follow: 'requested' });

const onAnswer = (state: Submitting, failure: DeleteFailure | 'notFound'): DeleteState =>
  failure === 'notFound' ? doneOf(state) : { kind: 'failed', target: state.target, input: state.input, failure };

const onSubmitting = (state: Submitting, event: LiveEvent): DeleteState => {
  switch (event.kind) {
    case 'issued':
      return state.request === 'requested' ? { ...state, request: 'sent' } : state;
    case 'succeeded':
      return doneOf(state);
    case 'rejected':
      return onAnswer(state, event.failure);
    case 'open':
    case 'cancel':
    case 'reasonChanged':
    case 'typedChanged':
    case 'submit':
      return state;
    default: {
      const _exhaustive: never = event;
      return _exhaustive;
    }
  }
};

const onIdle = (state: Extract<DeleteState, { kind: 'idle' }>, event: LiveEvent): DeleteState => {
  switch (event.kind) {
    case 'open':
      return { kind: 'confirming', target: event.target, input: EMPTY };
    case 'cancel':
    case 'reasonChanged':
    case 'typedChanged':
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

/** The follow-up is out: a post's dialog is over, the others wait for the page to go. */
const followed = (state: Extract<DeleteState, { kind: 'done' }>): DeleteState => (takesThePage(state.deletion.target) ? { ...state, follow: 'issued' } : IDLE);

const onDone = (state: Extract<DeleteState, { kind: 'done' }>, event: LiveEvent): DeleteState => {
  switch (event.kind) {
    case 'issued':
      return state.follow === 'requested' ? followed(state) : state;
    case 'open':
    case 'cancel':
    case 'reasonChanged':
    case 'typedChanged':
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
const detach = (state: DeleteState): DeleteState => {
  switch (state.kind) {
    case 'submitting':
      return { kind: 'detached', answer: { kind: 'waiting', deletion: deletionOf(state) } };
    case 'detached':
      return state;
    case 'idle':
    case 'confirming':
    case 'failed':
    case 'done':
      return SETTLED;
    default: {
      const _exhaustive: never = state;
      return _exhaustive;
    }
  }
};

const detachedAnswer = (state: Extract<DeleteState, { kind: 'detached' }>, deleted: boolean): DeleteState => {
  if (state.answer.kind !== 'waiting') return state;
  return deleted ? { kind: 'detached', answer: { kind: 'deleted', deletion: state.answer.deletion } } : SETTLED;
};

/** After unmount: only the request's answer and the forget's `issued` move on. */
const onDetached = (state: Extract<DeleteState, { kind: 'detached' }>, event: LiveEvent): DeleteState => {
  switch (event.kind) {
    case 'succeeded':
      return detachedAnswer(state, true);
    case 'rejected':
      return detachedAnswer(state, event.failure === 'notFound');
    case 'issued':
      return state.answer.kind === 'deleted' ? SETTLED : state;
    case 'open':
    case 'cancel':
    case 'reasonChanged':
    case 'typedChanged':
    case 'submit':
      return state;
    default: {
      const _exhaustive: never = event;
      return _exhaustive;
    }
  }
};

export const transition = (state: DeleteState, event: DeleteEvent): DeleteState => {
  if (event.kind === 'detached') return detach(state);
  switch (state.kind) {
    case 'idle':
      return onIdle(state, event);
    case 'confirming':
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

const followUp = (deletion: Deletion): readonly DeleteEffect[] => [{ kind: 'forget', deletion }, ...(takesThePage(deletion.target) ? [{ kind: 'leave', target: deletion.target } as const] : [])];

export const fx = (state: DeleteState): readonly DeleteEffect[] => {
  switch (state.kind) {
    case 'submitting':
      return state.request === 'requested' ? [{ kind: 'delete', deletion: deletionOf(state) }] : [];
    case 'done':
      return state.follow === 'requested' ? followUp(state.deletion) : [];
    case 'detached':
      return state.answer.kind === 'deleted' ? [{ kind: 'forget', deletion: state.answer.deletion }] : [];
    case 'idle':
    case 'confirming':
    case 'failed':
      return [];
    default: {
      const _exhaustive: never = state;
      return _exhaustive;
    }
  }
};
