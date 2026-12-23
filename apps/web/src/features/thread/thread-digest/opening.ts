// How the digest's row opens: the text is waited for a moment, so that the panel opens in one movement. The component
// runs fx(state) while the state lasts and stops it on leaving, so an old wait never ends a new one.

export type OpeningState = { readonly kind: 'closed' } | { readonly kind: 'waiting' } | { readonly kind: 'open' };

export type OpeningEvent =
  /** `isReady`: the panel has something to say at once, the text or that it is gone. */
  | { readonly kind: 'pressed'; readonly isReady: boolean }
  /** The read ended, with the text or an error: the panel can say either. */
  | { readonly kind: 'readEnded' }
  | { readonly kind: 'waitedLongEnough' };

export type OpeningEffect = { readonly kind: 'read' } | { readonly kind: 'wait'; readonly ms: number };

/** A slower read opens the panel on its reserved space. */
export const WAIT_MS = 400;

const CLOSED: OpeningState = { kind: 'closed' };
const WAITING: OpeningState = { kind: 'waiting' };
const OPEN: OpeningState = { kind: 'open' };
const WAITING_EFFECTS: readonly OpeningEffect[] = [{ kind: 'read' }, { kind: 'wait', ms: WAIT_MS }];

export const initialOpening = CLOSED;

const fromClosed = (event: OpeningEvent): OpeningState => {
  switch (event.kind) {
    case 'pressed':
      return event.isReady ? OPEN : WAITING;
    case 'readEnded':
    case 'waitedLongEnough':
      return CLOSED;
    default: {
      const _exhaustive: never = event;
      return _exhaustive;
    }
  }
};

const fromWaiting = (event: OpeningEvent): OpeningState => {
  switch (event.kind) {
    case 'pressed':
      return CLOSED;
    case 'readEnded':
    case 'waitedLongEnough':
      return OPEN;
    default: {
      const _exhaustive: never = event;
      return _exhaustive;
    }
  }
};

const fromOpen = (event: OpeningEvent): OpeningState => {
  switch (event.kind) {
    case 'pressed':
      return CLOSED;
    case 'readEnded':
    case 'waitedLongEnough':
      return OPEN;
    default: {
      const _exhaustive: never = event;
      return _exhaustive;
    }
  }
};

export const transition = (state: OpeningState, event: OpeningEvent): OpeningState => {
  switch (state.kind) {
    case 'closed':
      return fromClosed(event);
    case 'waiting':
      return fromWaiting(event);
    case 'open':
      return fromOpen(event);
    default: {
      const _exhaustive: never = state;
      return _exhaustive;
    }
  }
};

export const fx = (state: OpeningState): readonly OpeningEffect[] => {
  switch (state.kind) {
    case 'waiting':
      return WAITING_EFFECTS;
    case 'closed':
    case 'open':
      return [];
    default: {
      const _exhaustive: never = state;
      return _exhaustive;
    }
  }
};
