import type { EpochMillis } from './model';

// Mirrors specs/text-erasure.qnt. One automaton per deleted row, a post or a thread, rebuilt from it by the hourly
// sweep. eraseText is one conditional batch that also saves the mark, so `erased` needs no write of its own.

/** How long the text of a deleted post or thread stays, for an operator who has to look at it or put it back. */
export const TEXT_ERASURE_WAIT_MS = 30 * 24 * 60 * 60 * 1000;

export type TextErasure =
  | { readonly kind: 'live' }
  | { readonly kind: 'waiting'; readonly deletedAt: EpochMillis }
  | { readonly kind: 'erasing'; readonly deletedAt: EpochMillis }
  | { readonly kind: 'erased' };

export type TextErasureEvent = { readonly kind: 'deleted'; readonly at: EpochMillis } | { readonly kind: 'sweep'; readonly now: EpochMillis } | { readonly kind: 'erased' };

export type TextErasureEffect = { readonly kind: 'eraseText' };

const onLive = (state: Extract<TextErasure, { kind: 'live' }>, event: TextErasureEvent): TextErasure => {
  switch (event.kind) {
    case 'deleted':
      return { kind: 'waiting', deletedAt: event.at };
    case 'sweep':
    case 'erased':
      return state;
    default: {
      const _exhaustive: never = event;
      return _exhaustive;
    }
  }
};

const onWaiting = (state: Extract<TextErasure, { kind: 'waiting' }>, event: TextErasureEvent): TextErasure => {
  switch (event.kind) {
    case 'sweep':
      return event.now >= state.deletedAt + TEXT_ERASURE_WAIT_MS ? { kind: 'erasing', deletedAt: state.deletedAt } : state;
    case 'deleted':
    case 'erased':
      return state;
    default: {
      const _exhaustive: never = event;
      return _exhaustive;
    }
  }
};

const onErasing = (state: Extract<TextErasure, { kind: 'erasing' }>, event: TextErasureEvent): TextErasure => {
  switch (event.kind) {
    case 'erased':
      return { kind: 'erased' };
    case 'deleted':
    case 'sweep':
      return state;
    default: {
      const _exhaustive: never = event;
      return _exhaustive;
    }
  }
};

export const transition = (state: TextErasure, event: TextErasureEvent): TextErasure => {
  switch (state.kind) {
    case 'live':
      return onLive(state, event);
    case 'waiting':
      return onWaiting(state, event);
    case 'erasing':
      return onErasing(state, event);
    case 'erased':
      return state;
    default: {
      const _exhaustive: never = state;
      return _exhaustive;
    }
  }
};

export const fx = (state: TextErasure): readonly TextErasureEffect[] => {
  switch (state.kind) {
    case 'erasing':
      return [{ kind: 'eraseText' }];
    case 'live':
    case 'waiting':
    case 'erased':
      return [];
    default: {
      const _exhaustive: never = state;
      return _exhaustive;
    }
  }
};

/** From deleted_at and text_erased_at of the row. */
export const textErasureOf = (deletedAt: EpochMillis | null, erasedAt: EpochMillis | null): TextErasure => {
  if (erasedAt !== null) return { kind: 'erased' };
  return deletedAt === null ? { kind: 'live' } : { kind: 'waiting', deletedAt };
};
