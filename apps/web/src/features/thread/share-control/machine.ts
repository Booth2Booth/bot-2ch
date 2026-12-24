import type { LinkOutcome } from '../share';

// The public link control of a thread (docs/superpowers/plans/2026-12-21-public-share.md §D; specs/share-control.qnt). Publishing returns the
// live share when there is one, and a revoke names the link shown (a no-op when that one is gone or replaced), so a request whose answer was lost is simply sent again.
// `unavailable` (no share host, or the thread gone) hides the control; `unknown` (the status read failed on the way)
// hides it too, until the window regains focus and the status is read again. The publish press also copies the URL:
// `copy` is that write's outcome, told once and only while the page shows that URL. After a revoke the status is read
// again (`refreshing`): another reader may have published the thread since.
// `checking` shows a status found in the cache, which may be old, and reads it once more. Its buttons work meanwhile; a
// press leaves that read behind, so its answer has a kind of its own that no other state takes. A dialog opened on such
// a link remembers that it is `unchecked`, and cancelling it reads the status again; so does cancelling after a revoke that got no answer, which may have ended
// the link. A read that another control of the
// thread cancelled is no answer, and is sent again.
// `written`: a publish or revoke of the thread is over, maybe one of an earlier visit whose control is gone, so what this one
// read before may be old. A failed publish may have gone through too: its words stay while the status is read (issue #109).
// A link that such a revoke ended is not offered again, even when the read fails; a dialog open on it stays (issue #167).

type Request = 'requested' | 'sent';

/** `lost`: the read failed on the way, and is sent again when the window regains focus. */
type CheckRequest = Request | 'lost';

/** The publish press's clipboard write: none to tell, not over yet, or its outcome (told once, then settled). */
export type ShareCopy = 'settled' | 'waiting' | LinkOutcome;

/** Why the server refused a publish or revoke, or `failed`: it may pass on a retry, and may have gone through. */
export type FailureReason = 'banned' | 'limited' | 'failed';

/** Why publish or revoke did not go through: `unavailable` hides the control. */
export type ShareFailure = 'unavailable' | FailureReason;

/** Why a status read did not answer: `cancelled` by another control of the thread, whose publish or revoke went through. */
export type ReadFailure = 'unavailable' | 'failed' | 'cancelled';

/** The link a confirm dialog is about. `unchecked`: it came from the cache, and nothing has read it since. `ended`: another revoke ended it. */
type ConfirmedLink = { readonly url: string; readonly read: 'checked' | 'unchecked' | 'ended' };

/** The link a revoke names: `ended` once the answer of another revoke said so, whatever this one gets. */
type RevokedLink = { readonly url: string; readonly link: 'offered' | 'ended' };

/** What a retry after a failure sends again. `read`: the status read behind a failed publish; `checked` found no link. */
export type ShareRetry = { readonly kind: 'publish'; readonly read: CheckRequest | 'checked' } | ({ readonly kind: 'revoke' } & RevokedLink);

export type ShareControlState =
  | { readonly kind: 'idle' }
  | { readonly kind: 'loading'; readonly request: Request }
  | { readonly kind: 'unavailable' }
  | { readonly kind: 'private' }
  | { readonly kind: 'publishing'; readonly request: Request }
  | { readonly kind: 'public'; readonly url: string; readonly copy: ShareCopy }
  | ({ readonly kind: 'confirming' } & ConfirmedLink)
  | ({ readonly kind: 'revoking'; readonly request: Request } & RevokedLink)
  | { readonly kind: 'refreshing'; readonly request: Request }
  | { readonly kind: 'checking'; readonly url: string | null; readonly request: CheckRequest }
  | { readonly kind: 'failed'; readonly reason: FailureReason; readonly retry: ShareRetry }
  | { readonly kind: 'unknown' };

/** The buttons: 外部に公開, 公開をやめる (opens the dialog), and the dialog's confirm and cancel. */
export type SharePress = 'publish' | 'revoke' | 'confirm' | 'cancel';

/** What a request answered. */
export type ShareAnswer =
  | { readonly kind: 'loaded'; readonly url: string | null }
  | { readonly kind: 'loadFailed'; readonly failure: ReadFailure }
  | { readonly kind: 'checked'; readonly url: string | null }
  | { readonly kind: 'checkFailed'; readonly failure: ReadFailure }
  | { readonly kind: 'published'; readonly url: string }
  | { readonly kind: 'revoked' }
  | { readonly kind: 'rejected'; readonly failure: ShareFailure };

/** What a write that is over left, as far as this page knows: the link in the cache, or the one its answer ended. */
export type WriteLeft = { readonly kind: 'live'; readonly url: string } | { readonly kind: 'ended'; readonly url: string } | { readonly kind: 'unknown' };

export type ShareControlEvent =
  | { readonly kind: 'mounted' }
  | { readonly kind: 'issued' }
  | { readonly kind: 'focused' }
  /** A publish or revoke of the thread is over, answered or not; its own control still waits for the answer. */
  | { readonly kind: 'written'; readonly left: WriteLeft }
  | { readonly kind: 'pressed'; readonly button: SharePress }
  | { readonly kind: 'answered'; readonly answer: ShareAnswer }
  /** The clipboard write of a publish that answered `url` is over. */
  | { readonly kind: 'copied'; readonly url: string; readonly outcome: LinkOutcome };

export type ShareControlEffect =
  | { readonly kind: 'load' }
  /** Reads a cached status again. */
  | { readonly kind: 'check' }
  /** Sends the publish and starts copying the URL it will answer. */
  | { readonly kind: 'publish' }
  | { readonly kind: 'revoke'; readonly url: string }
  | { readonly kind: 'report'; readonly outcome: LinkOutcome };

export const initialShareControl: ShareControlState = { kind: 'idle' };

/** Public with no copy to tell. */
const shown = (url: string): ShareControlState => ({ kind: 'public', url, copy: 'settled' });

const statusAs = (url: string | null): ShareControlState => (url === null ? { kind: 'private' } : shown(url));

/** The link to show after another control's write; only the one it ended is dropped, as another may have been published since. */
const urlAfter = (url: string | null, left: WriteLeft): string | null => {
  switch (left.kind) {
    case 'live':
      return left.url;
    case 'ended':
      return url === left.url ? null : url;
    case 'unknown':
      return url;
    default: {
      const _exhaustive: never = left;
      return _exhaustive;
    }
  }
};

const hasEnded = (url: string, left: WriteLeft): boolean => left.kind === 'ended' && left.url === url;

/** Whether the write is news to a revoke that is waiting, or has failed. */
const endsLink = ({ url, link }: RevokedLink, left: WriteLeft): boolean => link === 'offered' && hasEnded(url, left);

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
    case 'written':
    case 'pressed':
    case 'copied':
      return state;
    default: {
      const _exhaustive: never = event;
      return _exhaustive;
    }
  }
};

/** A dialog moves on a press, and by `written` once another control's write is over. */
const onDialog = (state: ShareControlState, event: ShareControlEvent, pressed: (button: SharePress) => ShareControlState, written: (left: WriteLeft) => ShareControlState): ShareControlState => {
  switch (event.kind) {
    case 'pressed':
      return pressed(event.button);
    case 'written':
      return written(event.left);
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
    case 'written':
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

/** Where a read that failed leaves the control: `again` sends it again, `lost` waits. */
const failedReadTo = (failure: ReadFailure, again: ShareControlState, lost: ShareControlState): ShareControlState => {
  switch (failure) {
    case 'unavailable':
      return { kind: 'unavailable' };
    case 'failed':
      return lost;
    case 'cancelled':
      return again;
    default: {
      const _exhaustive: never = failure;
      return _exhaustive;
    }
  }
};

const loadAnswer = (state: Extract<ShareControlState, { kind: 'loading' | 'refreshing' }>, answer: ShareAnswer): ShareControlState => {
  switch (answer.kind) {
    case 'loaded':
      return statusAs(answer.url);
    case 'loadFailed':
      return failedReadTo(answer.failure, { ...state, request: 'requested' }, { kind: 'unknown' });
    case 'checked':
    case 'checkFailed':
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

/** Where the control starts from a cached status (the route loader's read). */
export const shareControlFrom = (url: string | null): ShareControlState => ({ kind: 'checking', url, request: 'requested' });

/** The status read failed on the way: read it again when the window regains focus. */
const onUnknown = (state: ShareControlState, event: ShareControlEvent): ShareControlState => {
  switch (event.kind) {
    case 'focused':
    case 'written':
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

const rejectedTo = (failure: ShareFailure, retry: ShareRetry): ShareControlState => (failure === 'unavailable' ? { kind: 'unavailable' } : { kind: 'failed', reason: failure, retry });

const publishAnswer = (state: ShareControlState, answer: ShareAnswer): ShareControlState => {
  switch (answer.kind) {
    case 'published':
      return { kind: 'public', url: answer.url, copy: 'waiting' };
    case 'rejected':
      return rejectedTo(answer.failure, { kind: 'publish', read: 'requested' });
    case 'loaded':
    case 'loadFailed':
    case 'checked':
    case 'checkFailed':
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
      return rejectedTo(answer.failure, { kind: 'revoke', url: state.url, link: state.link });
    case 'loaded':
    case 'loadFailed':
    case 'checked':
    case 'checkFailed':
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

const publicPress = (state: ShareControlState, { url, read }: ConfirmedLink, button: SharePress): ShareControlState => {
  switch (button) {
    case 'revoke':
      return { kind: 'confirming', url, read };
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

type Private = Extract<ShareControlState, { kind: 'private' }>;

/** Read again on focus: a publish the page gave up on may reach the server after every read of it. */
const onPrivate = (state: Private, event: ShareControlEvent): ShareControlState => {
  switch (event.kind) {
    case 'focused':
      return shareControlFrom(null);
    case 'written':
      return shareControlFrom(urlAfter(null, event.left));
    case 'pressed':
      return privatePress(state, event.button);
    case 'mounted':
    case 'issued':
    case 'answered':
    case 'copied':
      return state;
    default: {
      const _exhaustive: never = event;
      return _exhaustive;
    }
  }
};

type Public = Extract<ShareControlState, { kind: 'public' }>;

/** The outcome of a write counts once, for the URL on the page: a late one may be of a link revoked since. */
const onCopied = (state: Public, { url, outcome }: { readonly url: string; readonly outcome: LinkOutcome }): ShareControlState =>
  state.copy === 'waiting' && url === state.url ? { ...state, copy: outcome } : state;

// oxlint-disable-next-line complexity -- one case label per event kind
const onPublic = (state: Public, event: ShareControlEvent): ShareControlState => {
  switch (event.kind) {
    case 'copied':
      return onCopied(state, event);
    case 'issued':
      return state.copy === 'copied' || state.copy === 'failed' ? shown(state.url) : state;
    case 'pressed':
      return publicPress(state, { url: state.url, read: 'checked' }, event.button);
    case 'written':
      return shareControlFrom(urlAfter(state.url, event.left));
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

/** Where cancelling the dialog leads: to its link, read again unless a read has named it, or away from one that has ended. */
const cancelledTo = ({ url, read }: ConfirmedLink): ShareControlState => {
  switch (read) {
    case 'checked':
      return shown(url);
    case 'unchecked':
      return shareControlFrom(url);
    case 'ended':
      return shareControlFrom(null);
    default: {
      const _exhaustive: never = read;
      return _exhaustive;
    }
  }
};

/** The confirm dialog is open (first time, or again after a failed revoke): confirm (re)sends, cancel keeps the share, reading an unchecked one again. */
const confirmPress = (state: ShareControlState, link: ConfirmedLink, button: SharePress): ShareControlState => {
  switch (button) {
    case 'confirm':
      return { kind: 'revoking', url: link.url, link: link.read === 'ended' ? 'ended' : 'offered', request: 'requested' };
    case 'cancel':
      return cancelledTo(link);
    case 'publish':
    case 'revoke':
      return state;
    default: {
      const _exhaustive: never = button;
      return _exhaustive;
    }
  }
};

type Failed = Extract<ShareControlState, { kind: 'failed' }>;
type PublishRetry = Extract<ShareRetry, { kind: 'publish' }>;

const readBehind = (state: Failed, read: PublishRetry['read']): ShareControlState => ({ ...state, retry: { kind: 'publish', read } });

const failedPublishAnswer = (state: Failed, answer: ShareAnswer): ShareControlState => {
  switch (answer.kind) {
    case 'checked':
      return answer.url === null ? readBehind(state, 'checked') : shown(answer.url);
    case 'checkFailed':
      return failedReadTo(answer.failure, readBehind(state, 'requested'), readBehind(state, 'lost'));
    case 'loaded':
    case 'loadFailed':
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

/** The status is read behind the words, and again on focus: the publish may reach the server after that read. */
// oxlint-disable-next-line complexity -- one case label per event kind
const onFailedPublish = (state: Failed, { read }: PublishRetry, event: ShareControlEvent): ShareControlState => {
  switch (event.kind) {
    case 'issued':
      return read === 'requested' ? readBehind(state, 'sent') : state;
    case 'focused':
    case 'written':
      return read === 'lost' || read === 'checked' ? readBehind(state, 'requested') : state;
    case 'pressed':
      return privatePress(state, event.button);
    case 'answered':
      return failedPublishAnswer(state, event.answer);
    case 'mounted':
    case 'copied':
      return state;
    default: {
      const _exhaustive: never = event;
      return _exhaustive;
    }
  }
};

const onFailed = (state: Failed, event: ShareControlEvent): ShareControlState => {
  const { retry } = state;
  switch (retry.kind) {
    case 'publish':
      return onFailedPublish(state, retry, event);
    case 'revoke':
      return onDialog(
        state,
        event,
        (button) => confirmPress(state, { url: retry.url, read: retry.link === 'ended' ? 'ended' : 'unchecked' }, button),
        (left) => (endsLink(retry, left) ? { ...state, retry: { ...retry, link: 'ended' } } : state),
      );
    default: {
      const _exhaustive: never = retry;
      return _exhaustive;
    }
  }
};

type Confirming = Extract<ShareControlState, { kind: 'confirming' }>;

/** The dialog stays open: when it is cancelled its link is read again, or left behind if the write ended it. */
const confirmingWritten = (state: Confirming, left: WriteLeft): ShareControlState => {
  if (state.read === 'ended') return state;
  if (hasEnded(state.url, left)) return { ...state, read: 'ended' };
  return state.read === 'checked' ? { ...state, read: 'unchecked' } : state;
};

type Revoking = Extract<ShareControlState, { kind: 'revoking' }>;

/** Another revoke may end the link while this one waits for it: this one may still fail, and must not bring the link back. */
const onRevoking = (state: Revoking, event: ShareControlEvent): ShareControlState =>
  event.kind === 'written' && endsLink(state, event.left) ? { ...state, link: 'ended' } : onRequest(state, event, (answer) => revokeAnswer(state, answer));

type Checking = Extract<ShareControlState, { kind: 'checking' }>;

const checkAnswer = (state: Checking, answer: ShareAnswer): ShareControlState => {
  switch (answer.kind) {
    case 'checked':
      return statusAs(answer.url);
    case 'checkFailed':
      return failedReadTo(answer.failure, { ...state, request: 'requested' }, { ...state, request: 'lost' });
    case 'loaded':
    case 'loadFailed':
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

const sentAgain = (state: Checking): Checking => (state.request === 'lost' ? { ...state, request: 'requested' } : state);

const checkingWritten = (state: Checking, url: string | null): Checking => sentAgain(url === state.url ? state : { ...state, url });

// oxlint-disable-next-line complexity -- one case label per event kind
const onChecking = (state: Checking, event: ShareControlEvent): ShareControlState => {
  switch (event.kind) {
    case 'issued':
      return state.request === 'requested' ? { ...state, request: 'sent' } : state;
    case 'focused':
      return sentAgain(state);
    case 'written':
      return checkingWritten(state, urlAfter(state.url, event.left));
    case 'pressed':
      return state.url === null ? privatePress(state, event.button) : publicPress(state, { url: state.url, read: 'unchecked' }, event.button);
    case 'answered':
      return checkAnswer(state, event.answer);
    case 'mounted':
    case 'copied':
      return state;
    default: {
      const _exhaustive: never = event;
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
      return onPrivate(state, event);
    case 'publishing':
      return onRequest(state, event, (answer) => publishAnswer(state, answer));
    case 'public':
      return onPublic(state, event);
    case 'confirming':
      return onDialog(
        state,
        event,
        (button) => confirmPress(state, state, button),
        (left) => confirmingWritten(state, left),
      );
    case 'revoking':
      return onRevoking(state, event);
    case 'refreshing':
      return onRequest(state, event, (answer) => loadAnswer(state, answer));
    case 'checking':
      return onChecking(state, event);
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

const once = (request: PublishRetry['read'], effect: ShareControlEffect): readonly ShareControlEffect[] => (request === 'requested' ? [effect] : []);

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
    case 'checking':
      return once(state.request, { kind: 'check' });
    case 'publishing':
      return once(state.request, { kind: 'publish' });
    case 'revoking':
      return once(state.request, { kind: 'revoke', url: state.url });
    case 'public':
      return reportOf(state.copy);
    case 'failed':
      return state.retry.kind === 'publish' ? once(state.retry.read, { kind: 'check' }) : [];
    case 'idle':
    case 'unavailable':
    case 'private':
    case 'confirming':
    case 'unknown':
      return [];
    default: {
      const _exhaustive: never = state;
      return _exhaustive;
    }
  }
};
