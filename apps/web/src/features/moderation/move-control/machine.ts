import type { BoardSlug, ThreadID } from '@bot-2ch/domain/model';
import { reasonSchema } from '@bot-2ch/domain/schemas';

// An admin's move dialog and its request (specs/thread-move-control.qnt). "Already on that board" means an earlier
// answer was lost or another admin did the same, so it ends the flow like a success. The page stays, so the dialog
// may open again. Once the control unmounts (`detached`), a late answer only fixes the caches.

export type MoveTarget = { readonly threadID: ThreadID; readonly from: BoardSlug };

export type MoveInput = { readonly to: BoardSlug | undefined; readonly reason: string };

/** What the request carries: the target, the destination and the reason, trimmed. */
export type Move = MoveTarget & { readonly to: BoardSlug; readonly reason: string };

/** Why a request did not move the thread; the admin may retry. */
export type MoveFailure = 'forbidden' | 'invalid' | 'threadGone' | 'boardGone' | 'moved' | 'unavailable';

type LateAnswer = { readonly kind: 'waiting' | 'moved'; readonly move: Move } | { readonly kind: 'settled' };

export type MoveState =
  | { readonly kind: 'idle' }
  | { readonly kind: 'editing'; readonly target: MoveTarget; readonly input: MoveInput }
  | { readonly kind: 'submitting'; readonly move: Move; readonly request: 'requested' | 'sent' }
  /** `reread`: the board list the admin chose from is out of date, and is to be read again. */
  | { readonly kind: 'failed'; readonly target: MoveTarget; readonly input: MoveInput; readonly failure: MoveFailure; readonly reread: 'requested' | 'none' }
  | { readonly kind: 'done'; readonly move: Move }
  | { readonly kind: 'detached'; readonly answer: LateAnswer };

export type MoveEvent =
  | { readonly kind: 'open'; readonly target: MoveTarget }
  | { readonly kind: 'cancel' }
  | { readonly kind: 'destinationChanged'; readonly to: BoardSlug }
  | { readonly kind: 'reasonChanged'; readonly value: string }
  | { readonly kind: 'submit' }
  | { readonly kind: 'succeeded' }
  | { readonly kind: 'rejected'; readonly failure: MoveFailure | 'alreadyThere' }
  | { readonly kind: 'issued' }
  | { readonly kind: 'detached' };

export type MoveEffect = { readonly kind: 'move' | 'relocate' | 'follow'; readonly move: Move } | { readonly kind: 'reread' };

/** Every event but `detached`, which transition handles for every state at once. */
type LiveEvent = Exclude<MoveEvent, { readonly kind: 'detached' }>;

type Editable = Extract<MoveState, { kind: 'editing' | 'failed' }>;

const IDLE: MoveState = { kind: 'idle' };
export const initialMove: MoveState = IDLE;

const SETTLED: MoveState = { kind: 'detached', answer: { kind: 'settled' } };

/** What `submit` would send: another board, and a reason within reasonSchema. */
const moveOf = ({ target, input }: Editable): Move | undefined => {
  const { to } = input;
  if (to === undefined || to === target.from || !reasonSchema.safeParse(input.reason).success) return undefined;
  return { ...target, to, reason: input.reason.trim() };
};

export const canSubmit = (state: MoveState): boolean => {
  switch (state.kind) {
    case 'editing':
    case 'failed':
      return moveOf(state) !== undefined;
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

const onIdle = (state: Extract<MoveState, { kind: 'idle' }>, event: LiveEvent): MoveState => {
  switch (event.kind) {
    case 'open':
      return { kind: 'editing', target: event.target, input: { to: undefined, reason: '' } };
    case 'cancel':
    case 'destinationChanged':
    case 'reasonChanged':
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

const submitted = (state: Editable): MoveState => {
  const move = moveOf(state);
  return move === undefined ? state : { kind: 'submitting', move, request: 'requested' };
};

const rereadIssued = (state: Editable): MoveState => (state.kind === 'failed' && state.reread === 'requested' ? { ...state, reread: 'none' } : state);

/** Editing and failed take the same input events; failed forgets its failure on any edit. */
const onInput = (state: Editable, event: LiveEvent): MoveState => {
  switch (event.kind) {
    case 'cancel':
      return IDLE;
    case 'destinationChanged':
      return { kind: 'editing', target: state.target, input: { ...state.input, to: event.to } };
    case 'reasonChanged':
      return { kind: 'editing', target: state.target, input: { ...state.input, reason: event.value } };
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

type Submitting = Extract<MoveState, { kind: 'submitting' }>;

const onAnswer = ({ move }: Submitting, failure: MoveFailure | 'alreadyThere'): MoveState => {
  if (failure === 'alreadyThere') return { kind: 'done', move };
  const { threadID, from, to, reason } = move;
  return { kind: 'failed', target: { threadID, from }, input: { to, reason }, failure, reread: failure === 'boardGone' ? 'requested' : 'none' };
};

const onSubmitting = (state: Submitting, event: LiveEvent): MoveState => {
  switch (event.kind) {
    case 'issued':
      return state.request === 'requested' ? { ...state, request: 'sent' } : state;
    case 'succeeded':
      return { kind: 'done', move: state.move };
    case 'rejected':
      return onAnswer(state, event.failure);
    case 'open':
    case 'cancel':
    case 'destinationChanged':
    case 'reasonChanged':
    case 'submit':
      return state;
    default: {
      const _exhaustive: never = event;
      return _exhaustive;
    }
  }
};

const onDone = (state: Extract<MoveState, { kind: 'done' }>, event: LiveEvent): MoveState => {
  switch (event.kind) {
    case 'issued':
      return IDLE;
    case 'open':
    case 'cancel':
    case 'destinationChanged':
    case 'reasonChanged':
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
const detach = (state: MoveState): MoveState => {
  switch (state.kind) {
    case 'submitting':
      return { kind: 'detached', answer: { kind: 'waiting', move: state.move } };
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

const lateAnswer = (state: Extract<MoveState, { kind: 'detached' }>, moved: boolean): MoveState => {
  if (state.answer.kind !== 'waiting') return state;
  return moved ? { kind: 'detached', answer: { kind: 'moved', move: state.answer.move } } : SETTLED;
};

/** After unmount: only the request's answer and the relocation's `issued` move on. */
const onDetached = (state: Extract<MoveState, { kind: 'detached' }>, event: LiveEvent): MoveState => {
  switch (event.kind) {
    case 'succeeded':
      return lateAnswer(state, true);
    case 'rejected':
      return lateAnswer(state, event.failure === 'alreadyThere');
    case 'issued':
      return state.answer.kind === 'moved' ? SETTLED : state;
    case 'open':
    case 'cancel':
    case 'destinationChanged':
    case 'reasonChanged':
    case 'submit':
      return state;
    default: {
      const _exhaustive: never = event;
      return _exhaustive;
    }
  }
};

export const transition = (state: MoveState, event: MoveEvent): MoveState => {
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

export const fx = (state: MoveState): readonly MoveEffect[] => {
  switch (state.kind) {
    case 'submitting':
      return state.request === 'requested' ? [{ kind: 'move', move: state.move }] : [];
    case 'done':
      // In this order: the new URL's loader reads the thread's board from the cache.
      return [
        { kind: 'relocate', move: state.move },
        { kind: 'follow', move: state.move },
      ];
    case 'detached':
      return state.answer.kind === 'moved' ? [{ kind: 'relocate', move: state.answer.move }] : [];
    case 'failed':
      return state.reread === 'requested' ? [{ kind: 'reread' }] : [];
    case 'idle':
    case 'editing':
      return [];
    default: {
      const _exhaustive: never = state;
      return _exhaustive;
    }
  }
};
