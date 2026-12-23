import type { LinkOutcome } from '../share';

// The public link control of a thread (docs/superpowers/plans/2026-12-21-public-share.md §D; specs/share-control.qnt). Publishing returns the
// live share when there is one, and a revoke names the link shown (a no-op when that one is gone or replaced), so a request whose answer was lost is simply sent again.
// `unavailable` (no share host, or the thread gone) hides the control; `unknown` (the status read failed on the way)
// hides it too, until the window regains focus and the status is read again. The publish press also copies the URL:
// `copy` is that write's outcome, told once and only while the page shows that URL. After a revoke the status is read
// again (`refreshing`): another reader may have published the thread since.

type Request = 'requested' | 'sent';

/** The publish press's clipboard write: none to tell, not over yet, or its outcome (told once, then settled). */
export type ShareCopy = 'settled' | 'waiting' | LinkOutcome;

/** Why publish or revoke did not go through: `unavailable` hides the control, `failed` may be retried. */
export type ShareFailure = 'unavailable' | 'failed';

/** What a retry after a failure sends again. */
export type ShareRetry = { readonly kind: 'publish' } | { readonly kind: 'revoke'; readonly url: string };

export type ShareControlState =
  | { readonly kind: 'idle' }
  | { readonly kind: 'loading'; readonly request: Request }
  | { readonly kind: 'unavailable' }
  | { readonly kind: 'private' }
  | { readonly kind: 'publishing'; readonly request: Request }
  | { readonly kind: 'public'; readonly url: string; readonly copy: ShareCopy }
  | { readonly kind: 'confirming'; readonly url: string }
  | { readonly kind: 'revoking'; readonly url: string; readonly request: Request }
  | { readonly kind: 'refreshing'; readonly request: Request }
  | { readonly kind: 'failed'; readonly retry: ShareRetry }
  | { readonly kind: 'unknown' };

/** The buttons: 外部に公開, 公開をやめる (opens the dialog), and the dialog's confirm and cancel. */
export type SharePress = 'publish' | 'revoke' | 'confirm' | 'cancel';

/** What a request answered. */
export type ShareAnswer =
  | { readonly kind: 'loaded'; readonly url: string | null }
  | { readonly kind: 'loadFailed'; readonly failure: ShareFailure }
  | { readonly kind: 'published'; readonly url: string }
  | { readonly kind: 'revoked' }
  | { readonly kind: 'rejected'; readonly failure: ShareFailure };

export type ShareControlEvent =
  | { readonly kind: 'mounted' }
  | { readonly kind: 'issued' }
  | { readonly kind: 'focused' }
  | { readonly kind: 'pressed'; readonly button: SharePress }
  | { readonly kind: 'answered'; readonly answer: ShareAnswer }
  /** The clipboard write of a publish that answered `url` is over. */
  | { readonly kind: 'copied'; readonly url: string; readonly outcome: LinkOutcome };

export type ShareControlEffect =
  | { readonly kind: 'load' }
  /** Sends the publish and starts copying the URL it will answer. */
  | { readonly kind: 'publish' }
  | { readonly kind: 'revoke'; readonly url: string }
  | { readonly kind: 'report'; readonly outcome: LinkOutcome };

export const initialShareControl: ShareControlState = { kind: 'idle' };

/** Public with no copy to tell. */
const shown = (url: string): ShareControlState => ({ kind: 'public', url, copy: 'settled' });

type Requesting = Extract<ShareControlState, { kind: 'loading' | 'publishing' | 'revoking' | 'refreshing' }>;

/** A request state takes `issued` (the request is out) and the request's answer; presses wait for the answer. */
const onRequest = (state: Requesting, event: ShareControlEvent, answered: (answer: ShareAnswer) => ShareControlState): ShareControlState => {
  switch (event.kind) {
    case 'issued':
      return state.request === 'requested' ? { ...state, request: 'sent' } : state;
    case 'answered':
      return answered(event.answer);
    case 'mounted':
    case 'focused':
    case 'pressed':
    case 'copied':
      return state;
    default: {
      const _exhaustive: never = event;
      return _exhaustive;
    }
  }
};

/** A resting state moves only on a press. */
const onRest = (state: ShareControlState, event: ShareControlEvent, pressed: (button: SharePress) => ShareControlState): ShareControlState => {
  switch (event.kind) {
    case 'pressed':
      return pressed(event.button);
    case 'mounted':
    case 'issued':
    case 'focused':
    case 'answered':
    case 'copied':
      return state;
    default: {
      const _exhaustive: never = event;
      return _exhaustive;
    }
  }
};

const onIdle = (state: ShareControlState, event: ShareControlEvent): ShareControlState => {
  switch (event.kind) {
    case 'mounted':
      return { kind: 'loading', request: 'requested' };
    case 'issued':
    case 'focused':
    case 'pressed':
    case 'answered':
    case 'copied':
      return state;
    default: {
      const _exhaustive: never = event;
      return _exhaustive;
    }
  }
};

const loadAnswer = (state: ShareControlState, answer: ShareAnswer): ShareControlState => {
  switch (answer.kind) {
    case 'loaded':
      return answer.url === null ? { kind: 'private' } : shown(answer.url);
    case 'loadFailed':
      return answer.failure === 'unavailable' ? { kind: 'unavailable' } : { kind: 'unknown' };
    case 'published':
    case 'revoked':
    case 'rejected':
      return state;
    default: {
      const _exhaustive: never = answer;
      return _exhaustive;
    }
  }
};

/** Where the control starts when the status is already read (the route loader): as after its own read. */
export const shareControlFrom = (url: string | null): ShareControlState => loadAnswer(initialShareControl, { kind: 'loaded', url });

/** The status read failed on the way: read it again when the window regains focus. */
const onUnknown = (state: ShareControlState, event: ShareControlEvent): ShareControlState => {
  switch (event.kind) {
    case 'focused':
      return { kind: 'loading', request: 'requested' };
    case 'mounted':
    case 'issued':
    case 'pressed':
    case 'answered':
    case 'copied':
      return state;
    default: {
      const _exhaustive: never = event;
      return _exhaustive;
    }
  }
};

const rejectedTo = (failure: ShareFailure, retry: ShareRetry): ShareControlState => (failure === 'unavailable' ? { kind: 'unavailable' } : { kind: 'failed', retry });

const publishAnswer = (state: ShareControlState, answer: ShareAnswer): ShareControlState => {
  switch (answer.kind) {
    case 'published':
      return { kind: 'public', url: answer.url, copy: 'waiting' };
    case 'rejected':
      return rejectedTo(answer.failure, { kind: 'publish' });
    case 'loaded':
    case 'loadFailed':
    case 'revoked':
      return state;
    default: {
      const _exhaustive: never = answer;
      return _exhaustive;
    }
  }
};

const revokeAnswer = (state: Extract<ShareControlState, { kind: 'revoking' }>, answer: ShareAnswer): ShareControlState => {
  switch (answer.kind) {
    case 'revoked':
      return { kind: 'refreshing', request: 'requested' };
    case 'rejected':
      return rejectedTo(answer.failure, { kind: 'revoke', url: state.url });
    case 'loaded':
    case 'loadFailed':
    case 'published':
      return state;
    default: {
      const _exhaustive: never = answer;
      return _exhaustive;
    }
  }
};

/** Private, or private again after a failed publish: 外部に公開 (re)sends the publish. */
const privatePress = (state: ShareControlState, button: SharePress): ShareControlState => {
  switch (button) {
    case 'publish':
      return { kind: 'publishing', request: 'requested' };
    case 'revoke':
    case 'confirm':
    case 'cancel':
      return state;
    default: {
      const _exhaustive: never = button;
      return _exhaustive;
    }
  }
};

const publicPress = (state: Extract<ShareControlState, { kind: 'public' }>, button: SharePress): ShareControlState => {
  switch (button) {
    case 'revoke':
      return { kind: 'confirming', url: state.url };
    case 'publish':
    case 'confirm':
    case 'cancel':
      return state;
    default: {
      const _exhaustive: never = button;
      return _exhaustive;
    }
  }
};

type Public = Extract<ShareControlState, { kind: 'public' }>;

/** The outcome of a write counts once, for the URL on the page: a late one may be of a link revoked since. */
const onCopied = (state: Public, { url, outcome }: { readonly url: string; readonly outcome: LinkOutcome }): ShareControlState =>
  state.copy === 'waiting' && url === state.url ? { ...state, copy: outcome } : state;

const onPublic = (state: Public, event: ShareControlEvent): ShareControlState => {
  switch (event.kind) {
    case 'copied':
      return onCopied(state, event);
    case 'issued':
      return state.copy === 'copied' || state.copy === 'failed' ? shown(state.url) : state;
    case 'pressed':
      return publicPress(state, event.button);
    case 'mounted':
    case 'focused':
    case 'answered':
      return state;
    default: {
      const _exhaustive: never = event;
      return _exhaustive;
    }
  }
};

/** The confirm dialog is open (first time, or again after a failed revoke): confirm (re)sends, cancel keeps the share. */
const confirmPress = (state: ShareControlState, url: string, button: SharePress): ShareControlState => {
  switch (button) {
    case 'confirm':
      return { kind: 'revoking', url, request: 'requested' };
    case 'cancel':
      return shown(url);
    case 'publish':
    case 'revoke':
      return state;
    default: {
      const _exhaustive: never = button;
      return _exhaustive;
    }
  }
};

const onFailed = (state: Extract<ShareControlState, { kind: 'failed' }>, event: ShareControlEvent): ShareControlState => {
  const { retry } = state;
  switch (retry.kind) {
    case 'publish':
      return onRest(state, event, (button) => privatePress(state, button));
    case 'revoke':
      return onRest(state, event, (button) => confirmPress(state, retry.url, button));
    default: {
      const _exhaustive: never = retry;
      return _exhaustive;
    }
  }
};

// oxlint-disable-next-line complexity -- one case label per state kind, routed to per-state handlers
export const transition = (state: ShareControlState, event: ShareControlEvent): ShareControlState => {
  switch (state.kind) {
    case 'idle':
      return onIdle(state, event);
    case 'loading':
      return onRequest(state, event, (answer) => loadAnswer(state, answer));
    case 'unavailable':
      return state;
    case 'private':
      return onRest(state, event, (button) => privatePress(state, button));
    case 'publishing':
      return onRequest(state, event, (answer) => publishAnswer(state, answer));
    case 'public':
      return onPublic(state, event);
    case 'confirming':
      return onRest(state, event, (button) => confirmPress(state, state.url, button));
    case 'revoking':
      return onRequest(state, event, (answer) => revokeAnswer(state, answer));
    case 'refreshing':
      return onRequest(state, event, (answer) => loadAnswer(state, answer));
    case 'failed':
      return onFailed(state, event);
    case 'unknown':
      return onUnknown(state, event);
    default: {
      const _exhaustive: never = state;
      return _exhaustive;
    }
  }
};

const once = (request: Request, effect: ShareControlEffect): readonly ShareControlEffect[] => (request === 'requested' ? [effect] : []);

const reportOf = (copy: ShareCopy): readonly ShareControlEffect[] => {
  switch (copy) {
    case 'copied':
    case 'failed':
      return [{ kind: 'report', outcome: copy }];
    case 'settled':
    case 'waiting':
      return [];
    default: {
      const _exhaustive: never = copy;
      return _exhaustive;
    }
  }
};

// oxlint-disable-next-line complexity -- one case label per state kind; the request states and a finished copy have effects
export const fx = (state: ShareControlState): readonly ShareControlEffect[] => {
  switch (state.kind) {
    case 'loading':
    case 'refreshing':
      return once(state.request, { kind: 'load' });
    case 'publishing':
      return once(state.request, { kind: 'publish' });
    case 'revoking':
      return once(state.request, { kind: 'revoke', url: state.url });
    case 'public':
      return reportOf(state.copy);
    case 'idle':
    case 'unavailable':
    case 'private':
    case 'confirming':
    case 'failed':
    case 'unknown':
      return [];
    default: {
      const _exhaustive: never = state;
      return _exhaustive;
    }
  }
};
