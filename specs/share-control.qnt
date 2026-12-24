// -*- mode: Bluespec; -*-
/**
 * The thread header's public link control (docs/superpowers/plans/2026-12-21-public-share.md §D).
 *
 * The route loader reads GET /api/threads/:id/share for the server HTML, and the control starts from the cached answer
 * (Checking), which may be old on a later visit: the page shows it at once, with its buttons working, and reads it once
 * more. A press leaves that read behind, and its late answer is ignored; cancelling the dialog of a link that was never read again,
 * or whose revoke got no answer, reads it then. A read that another control of the thread cancels (its publish or revoke answered) is no answer: it is sent again. When the loader could not read it, the page reads it once after hydration (again when the window
 * regains focus after a transient failure of that read). It then offers 外部に公開 (POST, answers the live share
 * when there is one) or 公開URLをコピー / 公開をやめる (DELETE behind a confirm dialog, naming the link shown: a no-op when that one is
 * already revoked or replaced). After a revoke the status is read again, so a newer link another reader published shows up.
 * One request is out at a time. A request can be lost before the server or its answer lost after it, which the control
 * sees as a failure it may retry; the server's idempotency makes the retry safe. The publish press also starts a
 * clipboard write that waits for the URL; its outcome is reported once the thread is public, and only then. Another tab can publish or revoke, and
 * the thread can be deleted, at any time; the share host may be missing for the whole deployment (503).
 *
 * A publish or revoke sent before the reader left the thread and came back (at most one here) has no control to answer to. When it is
 * over, answered or not, the control on the page hears `written` and reads the status again; a write of the page waits for it. A failed
 * publish keeps its words and reads the status behind them, again on each focus: it may have gone through. A publish the page gave up on
 * may still reach the server after every read of it, so 外部に公開 is read again on focus too (#120, 1 and 4). When the earlier publish was
 * answered, `written` names its link, which the page shows even when the read that follows fails (#120, 2).
 * When the earlier revoke was answered, `written` names the link it ended, which the page no longer offers even when that read fails (#167). Not modelled: the published
 * list (/shared), which a write here marks as out of date.
 *
 * Mirrors apps/web/src/features/thread/share-control/machine.ts (and run.ts's failureOf):
 *   Ctl variants             <-> ShareControlState (idle / loading{request} / unavailable / private / publishing{request}
 *                                / public{url, copy} / confirming{url, read} / revoking{url, link, request} / refreshing{request}
 *                                / checking{url or null, request} / failed{reason, retry} / unknown); bool = request sent
 *   RetryPublish.request     <-> failed.retry.read of a publish ('requested' / 'sent' / 'lost' / 'checked' = CheckDone)
 *   FailRefused              <-> ShareFailure 'banned' and 'limited', which differ only in the words (failed.reason, left out here); FailRetryable <-> 'failed'
 *   Link.checked             <-> confirming.read: 'checked' or 'unchecked' (a cached link not read again yet); failed{revoke} is always unchecked, or ended
 *   Link.ended               <-> confirming.read 'ended'; revoking.link and failed.retry.link of a revoke
 *   init                     <-> index.tsx startOf: Idle, or shareControlFrom(the loader's answer)
 *   actions issueCheck / serveCheck / receiveCheck <-> effect check, its request, `answered{checked or checkFailed}`
 *   actions cancelCheck / cancelLoad <-> another control's cancelQueries / removeQueries: `answered{checkFailed or loadFailed: cancelled}`
 *   action issue of a write  <-> also index.tsx's cancelQueries before the POST or DELETE: a check still out would say what was true before it
 *   action mount             <-> `mounted` (StrictMode may dispatch it twice)
 *   earlier                  <-> a mutation of the thread in the MutationCache whose control is gone (writes.ts)
 *   action earlierSettles    <-> its cancelQueries / removeQueries, then onShareWritten (the MutationCache's success or error event): `written`
 *   issue's wait for earlier <-> the `scope` writeShare gives the thread's mutations (the control is already `sent` then; a revoke hears in `written` that its link has ended, and nothing else moves either)
 *   action refuse            <-> the write guard's 403 PRINCIPAL_BANNED or 429
 *   action focus             <-> `focused` (the window regains focus; index.tsx listens to it)
 *   action press             <-> `pressed{button}` for any button in any state (double presses included); pressOn / pressCancel are two of its steps
 *   Copy                     <-> public.copy (settled / waiting / copied / failed)
 *   action copySettles       <-> `copied{url, outcome}`: run.ts sends it only after `published`; lateCopySettles is one of its steps
 *   action reportCopy        <-> fx(public{copied or failed}) = report{outcome} (the notice), then `issued`
 *   action issue             <-> the driver: fx(state) while `requested`, then `issued`
 *   actions dropRequest / serverHandle / receive <-> the request on the wire, the server's answer, `answered{answer}`
 *   actions otherTabPublish / otherTabRevoke / deleteThread <-> what happens to the share outside this page; for the server, a publish
 *                                this page gave up on (writeShare's time limit, a lost connection) that lands later is an otherTabPublish
 *   earlierAnswered          <-> the link the answer of an earlier publish left in the query cache: `written{left: live}`
 *   earlierEnded             <-> the link an earlier revoke named, once it was answered: `written{left: ended}`
 *   def modeOf               <-> index.tsx modeOf: Hidden (nothing), ModePrivate (外部に公開), ModePublic (■公開中 + buttons)
 *
 * Commands (from the repo root, MISE_EXEC_AUTO_INSTALL=0):
 *   mise exec -- quint typecheck specs/share-control.qnt
 *   mise exec -- quint run specs/share-control.qnt --main=correct --invariant=safety --max-samples 2000000 --max-steps 40                  # holds (the budget neverRetriedPublish needs over step)
 *   mise exec -- quint run specs/share-control.qnt --main=correct --step=requestStep --invariant=safety --max-samples 50000 --max-steps 30 # holds (guided: this page's requests, retries included)
 *   mise exec -- quint run specs/share-control.qnt --main=correct --step=republishStep --invariant=safety --max-samples 50000 --max-steps 25 # holds (guided: publish, revoke, publish again)
 *   mise exec -- quint run specs/share-control.qnt --main=bugNoIssued --invariant=atMostOneRequest --max-samples 50000 --max-steps 30      # violated (bug instance)
 *   mise exec -- quint run specs/share-control.qnt --main=bugRevokeWithoutConfirm --invariant=revokeOnlyAfterConfirm --max-samples 50000 --max-steps 30 # violated (bug instance)
 *   mise exec -- quint run specs/share-control.qnt --main=bugRevokedStaysPublic --invariant=notPublicAfterRevoke --max-samples 2000000 --max-steps 40 # violated (bug instance)
 *   mise exec -- quint run specs/share-control.qnt --main=bugRevokedStaysPublic --step=requestStep --invariant=notPublicAfterRevoke --max-samples 20000 --max-steps 30 # violated (bug instance, guided)
 *   mise exec -- quint run specs/share-control.qnt --main=bugUnavailableRetries --invariant=unavailableShowsNoButton --max-samples 50000 --max-steps 30 # violated (bug instance)
 *   mise exec -- quint run specs/share-control.qnt --main=bugTransientHides --invariant=transientLoadRetries --max-samples 50000 --max-steps 30 # violated (bug instance)
 *   mise exec -- quint run specs/share-control.qnt --main=bugNoIssued --invariant=reportsOnlyPublished --max-samples 2000000 --max-steps 30   # violated (bug instance)
 *   mise exec -- quint run specs/share-control.qnt --main=bugCopyOfAnotherURL --step=republishStep --invariant=reportNamesShownURL --max-samples 20000 --max-steps 25 # violated (bug instance, guided)
 *   mise exec -- quint run specs/share-control.qnt --main=bugNoRereadAfterRevoke --invariant=privateWasRead --max-samples 500000 --max-steps 40 # violated (bug instance)
 *   mise exec -- quint run specs/share-control.qnt --main=correct --step=staleStep --invariant=safety --max-samples 500000 --max-steps 25  # holds (guided: another reader replaces the link shown)
 *   mise exec -- quint run specs/share-control.qnt --main=correct --step=staleStep --invariant=neverNewerAfterRevoke --max-samples 100000 --max-steps 25 # violated by design (witness, guided)
 *   mise exec -- quint run specs/share-control.qnt --main=correct --step=checkStep --invariant=safety --max-samples 500000 --max-steps 25  # holds (guided: a cached start, its check and a revoke)
 *   mise exec -- quint run specs/share-control.qnt --main=bugTrustsCache --invariant=privateWasRead --max-samples 10000 --max-steps 10     # violated (bug instance)
 *   mise exec -- quint run specs/share-control.qnt --main=bugLateCheckTaken --step=checkStep --invariant=endedLinkStaysGone --max-samples 500000 --max-steps 25 # violated (bug instance, guided)
 *   mise exec -- quint run specs/share-control.qnt --main=correct --step=recheckStep --invariant=safety --max-samples 500000 --max-steps 25 # holds (guided: a cached start, its check, a cancelled dialog or read)
 *   mise exec -- quint run specs/share-control.qnt --main=correct --step=lostRevokeStep --invariant=safety --max-samples 1000000 --max-steps 14 # holds (guided: a revoke whose answer is lost, then a cancel, with the check still out)
 *   mise exec -- quint run specs/share-control.qnt --main=bugCancelKeepsCache --invariant=publicWasRead --max-samples 50000 --max-steps 12 # violated (bug instance)
 *   mise exec -- quint run specs/share-control.qnt --main=bugCancelledReadTaken --invariant=publicWasRead --max-samples 50000 --max-steps 12 # violated (bug instance)
 *   mise exec -- quint run specs/share-control.qnt --main=bugStaleCheckJoined --step=lostRevokeStep --invariant=restsOnNoEndedLink --max-samples 1000000 --max-steps 14 # violated (bug instance, guided)
 *   mise exec -- quint run specs/share-control.qnt --main=bugLostRevokeKeepsLink --step=lostRevokeStep --invariant=restsOnNoEndedLink --max-samples 1000000 --max-steps 14 # violated (bug instance, guided)
 *   mise exec -- quint run specs/share-control.qnt --main=correct --step=lostRevokeStep --invariant=neverCorrectedAfterLostRevoke --max-samples 1000000 --max-steps 14 # violated by design (witness, guided)
 *   mise exec -- quint run specs/share-control.qnt --main=correct --step=recheckStep --invariant=neverCorrectedAfterCancel --max-samples 100000 --max-steps 25 # violated by design (witness, guided)
 *   mise exec -- quint run specs/share-control.qnt --main=correct --step=recheckStep --invariant=neverCorrectedAfterResend --max-samples 100000 --max-steps 25 # violated by design (witness, guided)
 *   mise exec -- quint run specs/share-control.qnt --main=correct --invariant=neverCorrected --max-samples 50000 --max-steps 20             # violated by design (witness)
 *   mise exec -- quint run specs/share-control.qnt --main=correct --invariant=neverReported --max-samples 2000000 --max-steps 30             # violated by design (witness)
 *   mise exec -- quint run specs/share-control.qnt --main=correct --invariant=neverCopyFailed --max-samples 2000000 --max-steps 30          # violated by design (witness)
 *   mise exec -- quint run specs/share-control.qnt --main=correct --invariant=neverRecoveredLoad --max-samples 2000000 --max-steps 30        # violated by design (witness)
 *   mise exec -- quint run specs/share-control.qnt --main=correct --invariant=neverPublic --max-samples 10000 --max-steps 20                # violated by design (witness)
 *   mise exec -- quint run specs/share-control.qnt --main=correct --invariant=neverRevoked --max-samples 2000000 --max-steps 40              # violated by design (witness)
 *   mise exec -- quint run specs/share-control.qnt --main=correct --step=requestStep --invariant=neverRevoked --max-samples 20000 --max-steps 30 # violated by design (witness, guided)
 *   mise exec -- quint run specs/share-control.qnt --main=correct --invariant=neverRetriedPublish --max-samples 2000000 --max-steps 40      # violated by design (witness)
 *   mise exec -- quint run specs/share-control.qnt --main=correct --step=requestStep --invariant=neverRetriedPublish --max-samples 20000 --max-steps 30 # violated by design (witness, guided)
 *   mise exec -- quint run specs/share-control.qnt --main=correct --invariant=neverUnavailableAfterAnswer --max-samples 50000 --max-steps 30 # violated by design (witness)
 *   mise exec -- quint run specs/share-control.qnt --main=correct --step=earlierStep --invariant=safety --max-samples 1000000 --max-steps 16 # holds (guided: a write of an earlier visit)
 *   mise exec -- quint run specs/share-control.qnt --main=correct --step=lostPublishStep --invariant=safety --max-samples 500000 --max-steps 18 # holds (guided: lost and refused publishes)
 *   mise exec -- quint run specs/share-control.qnt --main=bugWrittenUnheard --step=earlierStep --invariant=seesEarlierRevoke --max-samples 500000 --max-steps 14 # violated (bug instance, guided) #109, 1
 *   mise exec -- quint run specs/share-control.qnt --main=bugWrittenUnheard --step=earlierStep --invariant=seesEarlierPublish --max-samples 500000 --max-steps 14 # violated (bug instance, guided) #109, 2
 *   mise exec -- quint run specs/share-control.qnt --main=bugLostPublishRests --step=lostPublishStep --invariant=seesOwnPublish --max-samples 50000 --max-steps 14 # violated (bug instance, guided) #109, 3
 *   mise exec -- quint run specs/share-control.qnt --main=bugRefusedPublishRests --step=lostPublishStep --invariant=seesOwnPublish --max-samples 500000 --max-steps 16 # violated (bug instance, guided)
 *   mise exec -- quint run specs/share-control.qnt --main=bugPublishJoinsOldCheck --step=lostPublishStep --invariant=seesOwnPublish --max-samples 500000 --max-steps 16 # violated (bug instance, guided)
 *   mise exec -- quint run specs/share-control.qnt --main=bugWritesOverlap --step=earlierStep --invariant=seesEarlierRevoke --max-samples 1000000 --max-steps 16 # violated (bug instance, guided)
 *   mise exec -- quint run specs/share-control.qnt --main=correct --step=earlierStep --invariant=neverSeesEarlierPublish --max-samples 500000 --max-steps 16 # violated by design (witness, guided)
 *   mise exec -- quint run specs/share-control.qnt --main=correct --step=earlierStep --invariant=neverSeesEarlierRevoke --max-samples 500000 --max-steps 16 # violated by design (witness, guided)
 *   mise exec -- quint run specs/share-control.qnt --main=correct --step=lostPublishStep --invariant=neverSeesLostPublish --max-samples 50000 --max-steps 16 # violated by design (witness, guided)
 *   mise exec -- quint run specs/share-control.qnt --main=correct --step=lostPublishStep --invariant=neverKeepsWords --max-samples 50000 --max-steps 16 # violated by design (witness, guided)
 *   mise exec -- quint run specs/share-control.qnt --main=correct --step=lateLinkStep --invariant=safety --max-samples 500000 --max-steps 14 # holds (guided: a link that lands while the page rests on 外部に公開)
 *   mise exec -- quint run specs/share-control.qnt --main=correct --step=earlierPublishStep --invariant=safety --max-samples 500000 --max-steps 14 # holds (guided: an earlier publish and the reads around it)
 *   mise exec -- quint run specs/share-control.qnt --main=bugPrivateIgnoresFocus --step=lateLinkStep --invariant=seesLinkOnFocus --max-samples 50000 --max-steps 14 # violated (bug instance, guided) #120, 1 and 4
 *   mise exec -- quint run specs/share-control.qnt --main=bugWrittenNamesNoLink --step=earlierPublishStep --invariant=showsAnsweredPublish --max-samples 50000 --max-steps 14 # violated (bug instance, guided) #120, 2
 *   mise exec -- quint run specs/share-control.qnt --main=correct --step=lateLinkStep --invariant=neverSeesLinkOnFocus --max-samples 50000 --max-steps 14 # violated by design (witness, guided)
 *   mise exec -- quint run specs/share-control.qnt --main=correct --step=earlierPublishStep --invariant=neverShowsUnreadPublish --max-samples 50000 --max-steps 14 # violated by design (witness, guided)
 *   mise exec -- quint run specs/share-control.qnt --main=correct --step=earlierRevokeStep --invariant=safety --max-samples 500000 --max-steps 18 # holds (guided: an earlier revoke beside a dialog and a revoke of the page's own)
 *   mise exec -- quint run specs/share-control.qnt --main=bugWrittenEndsNoLink --step=earlierRevokeStep --invariant=offersNoEndedLink --max-samples 50000 --max-steps 18 # violated (bug instance, guided) #167
 *   mise exec -- quint run specs/share-control.qnt --main=correct --step=earlierRevokeStep --invariant=neverForgetsUnreadRevoke --max-samples 50000 --max-steps 18 # violated by design (witness, guided)
 *   mise exec -- quint run specs/share-control.qnt --main=correct --step=earlierRevokeStep --invariant=neverFailsOnEndedLink --max-samples 500000 --max-steps 18 # violated by design (witness, guided)
 */
module shareControl {
  /** false models a driver that never acknowledges a request effect, so every dispatch sends it again. */
  const ACK_REQUEST: bool
  /** false models 公開をやめる sending the revoke at once, without the confirm dialog. */
  const CONFIRM_FIRST: bool
  /** false models a `revoked` answer taken as a failure to retry (failed{revoke}, still shown as public). */
  const REVOKED_ENDS: bool
  /** false models failureOf treating 503 SHARE_UNAVAILABLE / 404 as a retryable failure (the button stays). */
  const UNAVAILABLE_HIDES: bool
  /** false models a transient load failure (network, 500) taken as unavailable: the control is gone until a reload. */
  const TRANSIENT_RETRIES: bool
  /** false models a copy outcome taken for whatever URL is shown (a late one from a link revoked since). */
  const COPY_NAMES_URL: bool
  /** false models a page that calls the thread private once its revoke is answered, without reading the status again. */
  const REREAD_AFTER_REVOKE: bool
  /** false models a page that trusts the status it found in the cache and never reads it again. */
  const RECHECK_CACHED: bool
  /** false models one kind of answer for every status read: a late one of the cached start passes for the read after a revoke. */
  const CHECK_HAS_OWN_ANSWER: bool
  /** false models a cancelled dialog that shows an unchecked link as if it had been read. */
  const CANCEL_RECHECKS: bool
  /** false models a read cancelled by another control taken as an answer: the old data the cache reverts to. */
  const CANCELLED_READ_RESENDS: bool
  /** false models a revoke that leaves an older check out, for the check of a cancelled retry to join. */
  const REVOKE_DROPS_CHECK: bool
  /** false models a failed revoke whose link still counts as read: cancelling shows it again without asking. */
  const LOST_REVOKE_UNCHECKS: bool
  /** false models a mounted page that hears nothing when a publish or revoke of an earlier visit is over (#109). */
  const WRITTEN_HEARD: bool
  /** false models a publish without an answer that rests on 外部に公開, although it may have gone through (#109). */
  const LOST_PUBLISH_CHECKS: bool
  /** false models a refused publish (banned, rate limited) that rests without a read: an earlier write may have changed the status. */
  const REFUSED_PUBLISH_CHECKS: bool
  /** false models a publish that leaves an older check out, for the read after its failure to join. */
  const PUBLISH_DROPS_CHECK: bool
  /** false models a write sent while one of an earlier visit is still out. */
  const WRITES_SERIAL: bool
  /** false models 外部に公開 that rests through a focus, although a publish given up on may have landed since (#120, 1 and 4). */
  const FOCUS_READS_PRIVATE: bool
  /** false models a `written` that does not say which link the earlier publish answered (#120, 2). */
  const WRITTEN_NAMES_LINK: bool
  /** false models a `written` that does not say which link the earlier revoke ended (#167). */
  const WRITTEN_ENDS_LINK: bool

  /** The link a confirm dialog is about; unchecked = found in the cache and not read again yet, or a revoke of it got no answer.
      ended = a revoke of an earlier visit ended it while the dialog was open. */
  type Link = { url: int, checked: bool, ended: bool }
  /** A failed publish keeps its words while the status is read again. */
  type Retry = RetryPublish(CheckRequest) | RetryRevoke(Link)
  /** The clipboard write of the publish press: none to tell, not over yet, or its outcome to report once. */
  type Copy = Settled | Waiting | Copied | CopyFailed
  /** The read that checks a status: to send, sent, or failed on the way (sent again on focus). CheckDone, of a failed publish only: no link was found. */
  type CheckRequest = CheckRequested | CheckSent | CheckLost | CheckDone
  /** url = the share token the page shows; the bool of a request state = the request was sent (`issued`). */
  type Ctl =
    | Idle
    | Loading(bool)
    | Unavailable
    | Private
    | Publishing(bool)
    | Public({ url: int, copy: Copy })
    | Confirming(Link)
    | Revoking({ url: int, checked: bool, ended: bool, sent: bool })
    | Refreshing(bool)
    | Checking({ url: int, request: CheckRequest })
    | Failed(Retry)
    | Unknown
  type Button = PublishButton | RevokeButton | ConfirmButton | CancelButton
  /** FailRefused: 403 PRINCIPAL_BANNED or 429, answered before the write did anything. */
  type Failure = FailUnavailable | FailRetryable | FailRefused
  /** Loaded(0) = no live share. */
  type Answer = Loaded(int) | LoadFailed(Failure) | Published(int) | Revoked | Rejected(Failure)
  /** A revoke carries the link the page shows. */
  type Req = LoadReq | PublishReq | RevokeReq(int)
  /** The check has a wire of its own: a press does not wait for it. */
  type CheckWire = NoCheck | CheckOut | CheckAnswered(Answer)
  type Mode = Hidden | ModePrivate | ModePublic
  /** A publish or revoke an earlier visit sent: out, handled or lost (no control receives its answer), then over (`written`). */
  type Earlier = NoEarlier | EarlierOut(Req) | EarlierHandled | EarlierOver

  var ctl: Ctl
  /** Requests on the wire the server has not handled; answers on the wire the page has not received. */
  var inflight: List[Req]
  var answers: List[Answer]
  /** Clipboard writes whose publish answered, by the URL they carry. */
  var copies: List[int]
  /** The server: whether the deployment has a share host, the live token (0 = none), the next token, the thread. */
  var hostConfigured: bool
  var liveToken: int
  var nextToken: int
  var threadLive: bool
  /** Ghosts: a confirm was pressed for the revoke about to be sent; a revoke sent without one. */
  var confirmed: bool
  var unconfirmedRevoke: bool
  /** Ghosts: the page received `revoked` (until it shows a share again); it received an unavailable answer. */
  var revokeAnswered: bool
  var unavailableAnswered: bool
  var publishSent: int
  /** Ghosts: a transient load failure hid the control for good; the page received a transient load failure. */
  var unavailableFromTransient: bool
  var transientLoadFailed: bool
  /** Ghosts: publishes that made the page public; copy notices shown, any for a URL not on the page, any failure. */
  var publishesShown: int
  var reports: int
  var reportedOtherURL: bool
  var reportedFailure: bool
  /** Ghosts: the status was read, or a publish answered, since the last answered revoke; the read after a revoke found a newer link. */
  var statusRead: bool
  var newerShown: bool
  /** The check of a cached start on the wire. Ghosts: the last link this page ended; a check that changed the buttons. */
  var check: CheckWire
  var endedToken: int
  var corrected: bool
  /** Ghosts: a cancelled dialog asked for the check again; a cancelled check was sent again; the last link this page's revokes ended on
   *  the server, whether or not the answer arrived. */
  var cancelRechecked: bool
  var checkResent: bool
  var killedToken: int
  /** The write an earlier visit left behind. Ghosts: the link it answered or ended on the server; `written` found the page showing the opposite. */
  var earlier: Earlier
  var earlierLink: int
  var earlierKilled: int
  var heardStale: bool
  /** The link in the query cache once an earlier publish was answered; 0 = its answer was lost, or it made none. */
  var earlierAnswered: int
  /** The link the answer of an earlier revoke ended; 0 = its answer was lost, or it was none. */
  var earlierEnded: int
  /** Ghosts: the link this page's last publish answered, whether or not the answer arrived; a failed publish's read found a link. */
  var ownLink: int
  var lostPublishSeen: bool
  /** Ghost: the link that was live when a page resting on 外部に公開 last regained focus; 0 = none. */
  var focusedWith: int

  pure val BOOLS = Set(false, true)
  pure val BUTTONS = Set(PublishButton, RevokeButton, ConfirmButton, CancelButton)

  pure def shown(url: int): Ctl = Public({ url: url, copy: Settled })

  pure def modeOf(c: Ctl): Mode = match c {
    | Idle => Hidden
    | Loading(_) => Hidden
    | Unavailable => Hidden
    | Unknown => Hidden
    | Private => ModePrivate
    | Publishing(_) => ModePrivate
    | Public(_) => ModePublic
    | Confirming(_) => ModePublic
    | Revoking(_) => ModePublic
    | Refreshing(_) => ModePrivate
    | Checking(k) => if (k.url == 0) ModePrivate else ModePublic
    | Failed(r) => match r { | RetryPublish(_) => ModePrivate | RetryRevoke(_) => ModePublic }
  }

  pure def statusAs(url: int): Ctl = if (url == 0) Private else shown(url)

  /** The link the page shows; 0 = none. */
  pure def linkOf(c: Ctl): int = match c {
    | Public(p) => p.url
    | Confirming(l) => l.url
    | Revoking(r) => r.url
    | Checking(k) => k.url
    | Failed(r) => match r { | RetryPublish(_) => 0 | RetryRevoke(l) => l.url }
    | _ => 0
  }

  pure def revokePressed(l: Link): Ctl = if (CONFIRM_FIRST) Confirming(l) else Revoking({ url: l.url, checked: l.checked, ended: l.ended, sent: false })

  /** confirmPress of machine.ts: cancelling the dialog of an unchecked link reads it again. */
  pure def confirmPressed(c: Ctl, l: Link, b: Button): Ctl =
    if (b == ConfirmButton) Revoking({ url: l.url, checked: l.checked, ended: l.ended, sent: false })
    else if (b == CancelButton) (if (l.ended) Checking({ url: 0, request: CheckRequested }) else if (l.checked or not(CANCEL_RECHECKS)) shown(l.url) else Checking({ url: l.url, request: CheckRequested }))
    else c

  /** privatePress / publicPress / confirmPress of machine.ts. */
  pure def pressed(c: Ctl, b: Button): Ctl = match c {
    | Private => if (b == PublishButton) Publishing(false) else c
    | Public(p) => if (b == RevokeButton) revokePressed({ url: p.url, checked: true, ended: false }) else c
    | Checking(k) =>
        if (k.url == 0) (if (b == PublishButton) Publishing(false) else c)
        else if (b == RevokeButton) revokePressed({ url: k.url, checked: false, ended: false }) else c
    | Confirming(l) => confirmPressed(c, l, b)
    | Failed(r) => match r {
        | RetryPublish(_) => if (b == PublishButton) Publishing(false) else c
        | RetryRevoke(l) => confirmPressed(c, l, b)
      }
    | _ => c
  }

  /** A transient load failure leaves the status unknown (hidden, read again on focus); 503 / 404 hides for good. */
  pure def loadFailedTo(f: Failure): Ctl = if (f == FailUnavailable or not(TRANSIENT_RETRIES)) Unavailable else Unknown

  pure def rejectedTo(f: Failure, r: Retry): Ctl = if (f == FailUnavailable and UNAVAILABLE_HIDES) Unavailable else Failed(r)

  pure def loadedTo(c: Ctl, a: Answer): Ctl = match a { | Loaded(t) => if (t == 0) Private else shown(t) | LoadFailed(f) => loadFailedTo(f) | _ => c }

  pure def revokedTo(l: Link): Ctl = if (not(REVOKED_ENDS)) Failed(RetryRevoke(l)) else if (REREAD_AFTER_REVOKE) Refreshing(false) else Private

  /** Whatever the failure, the status is read again behind the words. */
  pure def failedPublish(f: Failure): Retry =
    RetryPublish(if (if (f == FailRefused) REFUSED_PUBLISH_CHECKS else LOST_PUBLISH_CHECKS) CheckRequested else CheckDone)

  /** loadAnswer / publishAnswer / revokeAnswer of machine.ts; any other state ignores an answer. */
  pure def answered(c: Ctl, a: Answer): Ctl = match c {
    | Loading(_) => loadedTo(c, a)
    | Refreshing(_) => loadedTo(c, a)
    | Publishing(_) => match a { | Published(t) => Public({ url: t, copy: Waiting }) | Rejected(f) => rejectedTo(f, failedPublish(f)) | _ => c }
    | Revoking(r) => match a { | Revoked => revokedTo({ url: r.url, checked: r.checked, ended: r.ended }) | Rejected(f) => rejectedTo(f, RetryRevoke({ url: r.url, checked: r.checked and not(LOST_REVOKE_UNCHECKS), ended: r.ended })) | _ => c }
    | _ => c
  }

  /** checkAnswer of machine.ts: only the cached start and a failed publish take it; a transient failure keeps what is shown. */
  pure def checked(c: Ctl, a: Answer): Ctl = match c {
    | Checking(k) => match a {
        | Loaded(t) => statusAs(t)
        | LoadFailed(f) => if (f == FailUnavailable) Unavailable else Checking({ ...k, request: CheckLost })
        | _ => c
      }
    | Failed(r) => match r {
        | RetryPublish(_) => match a {
            | Loaded(t) => if (t == 0) Failed(RetryPublish(CheckDone)) else shown(t)
            | LoadFailed(f) => if (f == FailUnavailable) Unavailable else Failed(RetryPublish(CheckLost))
            | _ => c
          }
        | _ => c
      }
    | _ => if (CHECK_HAS_OWN_ANSWER) c else answered(c, a)
  }

  /** The state of the check a page waits for; CheckDone where there is none. */
  pure def checkOf(c: Ctl): CheckRequest = match c {
    | Checking(k) => k.request
    | Failed(r) => match r { | RetryPublish(q) => q | _ => CheckDone }
    | _ => CheckDone
  }

  pure def withCheck(c: Ctl, q: CheckRequest): Ctl = match c {
    | Checking(k) => Checking({ ...k, request: q })
    | Failed(r) => match r { | RetryPublish(_) => Failed(RetryPublish(q)) | _ => c }
    | _ => c
  }

  pure def isFailedPublish(c: Ctl): bool = match c { | Failed(r) => match r { | RetryPublish(_) => true | _ => false } | _ => false }

  /** `focused`: a failed read is sent again, and so is one that found no link: a publish may have landed since. */
  pure def focusedTo(c: Ctl): Ctl =
    if (c == Unknown) Loading(false)
    else if (c == Private and FOCUS_READS_PRIVATE) Checking({ url: 0, request: CheckRequested })
    else if (checkOf(c) == CheckLost or (isFailedPublish(c) and checkOf(c) == CheckDone and LOST_PUBLISH_CHECKS)) withCheck(c, CheckRequested)
    else c

  /** `written`: a write of this thread is over, so whatever the page read before is old. `link` is the one its answer named and
      `ended` the one its answer ended, 0 = none: only that one stops being offered. */
  pure def writtenTo(c: Ctl, link: int, ended: int): Ctl = {
    pure def left(url: int): int = if (link != 0) link else if (url == ended) 0 else url
    match c {
      | Private => Checking({ url: link, request: CheckRequested })
      | Public(p) => Checking({ url: left(p.url), request: CheckRequested })
      | Confirming(l) => Confirming({ ...l, checked: false, ended: l.ended or l.url == ended })
      | Revoking(r) => Revoking({ ...r, ended: r.ended or r.url == ended })
      | Unknown => Loading(false)
      | Checking(k) => Checking({ url: left(k.url), request: if (k.request == CheckLost) CheckRequested else k.request })
      | Failed(r) => match r {
          | RetryPublish(q) => if (q == CheckLost or q == CheckDone) withCheck(c, CheckRequested) else c
          | RetryRevoke(l) => Failed(RetryRevoke({ ...l, ended: l.ended or l.url == ended }))
        }
      | _ => c
    }
  }

  /** What a read cancelled by another control's write leaves: it is sent again. */
  pure def readCancelled(c: Ctl): Ctl = match c {
    | Loading(_) => Loading(false)
    | Refreshing(_) => Refreshing(false)
    | _ => if (checkOf(c) == CheckSent) withCheck(c, CheckRequested) else c
  }

  /** onPublic's `copied`: only the write of the URL on the page moves it, once. */
  pure def copied(c: Ctl, url: int, ok: bool): Ctl = match c {
    | Public(p) => if (p.copy == Waiting and (p.url == url or not(COPY_NAMES_URL))) Public({ ...p, copy: if (ok) Copied else CopyFailed }) else c
    | _ => c
  }

  pure def hasReport(c: Ctl): bool = match c { | Public(p) => p.copy == Copied or p.copy == CopyFailed | _ => false }

  /** The effect fx(state) produces while `requested`. */
  pure def requestOf(c: Ctl): List[Req] = match c {
    | Loading(sent) => if (sent) List() else List(LoadReq)
    | Refreshing(sent) => if (sent) List() else List(LoadReq)
    | Publishing(sent) => if (sent) List() else List(PublishReq)
    | Revoking(r) => if (r.sent) List() else List(RevokeReq(r.url))
    | _ => List()
  }

  pure def isWrite(r: Req): bool = r != LoadReq
  pure def isRevoke(r: Req): bool = match r { | RevokeReq(_) => true | _ => false }

  pure def acknowledged(c: Ctl): Ctl = match c {
    | Loading(_) => Loading(ACK_REQUEST)
    | Refreshing(_) => Refreshing(ACK_REQUEST)
    | Publishing(_) => Publishing(ACK_REQUEST)
    | Revoking(r) => Revoking({ ...r, sent: ACK_REQUEST })
    | _ => c
  }

  /** What the page gets when the request or its answer is lost (run.ts: a network failure is retryable). */
  pure def lostAnswer(r: Req): Answer = match r { | LoadReq => LoadFailed(FailRetryable) | PublishReq => Rejected(FailRetryable) | RevokeReq(_) => Rejected(FailRetryable) }

  /** The page rests on 外部に公開: no read of its own is out or due. */
  val restsPrivate = match ctl { | Private => true | Failed(r) => match r { | RetryPublish(q) => q == CheckDone | _ => false } | _ => false }

  action unchangedServer = all { hostConfigured' = hostConfigured, liveToken' = liveToken, nextToken' = nextToken, threadLive' = threadLive }
  action unchangedGhosts = all {
    confirmed' = confirmed, unconfirmedRevoke' = unconfirmedRevoke, revokeAnswered' = revokeAnswered,
    unavailableAnswered' = unavailableAnswered, publishSent' = publishSent,
    unavailableFromTransient' = unavailableFromTransient, transientLoadFailed' = transientLoadFailed,
    unchangedCopy, publishesShown' = publishesShown, unchangedReads,
  }
  action unchangedReads = all { statusRead' = statusRead, newerShown' = newerShown, unchangedCheck }
  action unchangedCheck = all { check' = check, endedToken' = endedToken, corrected' = corrected, unchangedRecheck }
  action unchangedRecheck = all { cancelRechecked' = cancelRechecked, unchangedKilled }
  action unchangedKilled = all { checkResent' = checkResent, killedToken' = killedToken, unchangedWrites }
  action unchangedWrites = all { unchangedEarlier, ownLink' = ownLink, lostPublishSeen' = lostPublishSeen, focusedWith' = focusedWith }
  action unchangedEarlier = all { earlier' = earlier, earlierLink' = earlierLink, earlierKilled' = earlierKilled, heardStale' = heardStale, earlierAnswered' = earlierAnswered, earlierEnded' = earlierEnded }
  action unchangedCopy = all { copies' = copies, reports' = reports, reportedOtherURL' = reportedOtherURL, reportedFailure' = reportedFailure }

  action init = all {
    inflight' = List(), answers' = List(),
    nondet host = BOOLS.oneOf()
    nondet live = Set(0, 1, 2).oneOf()
    // What the loader left in the cache may be older than the server's status by now.
    nondet cached = Set(0, 1).oneOf()
    nondet loaderRead = BOOLS.oneOf()
    // One start in four has a write of an earlier visit still out; its revoke names the link that visit showed.
    nondet left = 0.to(7).oneOf()
    all {
      earlier' = if (left == 0) EarlierOut(PublishReq) else if (left == 1) EarlierOut(RevokeReq(1)) else NoEarlier,
      hostConfigured' = host,
      liveToken' = live,
      ctl' = if (not(loaderRead and host)) Idle else if (RECHECK_CACHED) Checking({ url: cached, request: CheckRequested }) else statusAs(cached),
    },
    statusRead' = false, check' = NoCheck, endedToken' = 0, corrected' = false,
    nextToken' = 3, threadLive' = true,
    confirmed' = false, unconfirmedRevoke' = false, revokeAnswered' = false, unavailableAnswered' = false, publishSent' = 0,
    unavailableFromTransient' = false, transientLoadFailed' = false,
    copies' = List(), publishesShown' = 0, reports' = 0, reportedOtherURL' = false, reportedFailure' = false,
    newerShown' = false, cancelRechecked' = false, checkResent' = false, killedToken' = 0,
    earlierLink' = 0, earlierKilled' = 0, heardStale' = false, ownLink' = 0, lostPublishSeen' = false, earlierAnswered' = 0, earlierEnded' = 0, focusedWith' = 0,
  }

  /** `mounted`: only idle moves (a second one from StrictMode is ignored). */
  action mount = all {
    ctl' = if (ctl == Idle) Loading(false) else ctl,
    inflight' = inflight, answers' = answers, unchangedServer, unchangedGhosts,
  }

  /** `focused`: only 外部に公開, a failed status read (unknown, or a lost check) and a failed publish move, to read the status again. */
  action focus = all {
    ctl' = focusedTo(ctl),
    focusedWith' = if (restsPrivate) liveToken else focusedWith,
    unchangedEarlier, ownLink' = ownLink, lostPublishSeen' = lostPublishSeen,
    cancelRechecked' = cancelRechecked, checkResent' = checkResent, killedToken' = killedToken,
    check' = check, endedToken' = endedToken, corrected' = corrected, statusRead' = statusRead, newerShown' = newerShown,
    inflight' = inflight, answers' = answers, unchangedServer,
    confirmed' = confirmed, unconfirmedRevoke' = unconfirmedRevoke, revokeAnswered' = revokeAnswered, unavailableAnswered' = unavailableAnswered, publishSent' = publishSent,
    unavailableFromTransient' = unavailableFromTransient, transientLoadFailed' = transientLoadFailed, unchangedCopy, publishesShown' = publishesShown,
  }

  action pressButton(b: Button): bool = {
    val after = pressed(ctl, b)
    all {
      ctl' = after,
      confirmed' = match after { | Revoking(_) => ((ctl != after and b == ConfirmButton) or confirmed) | _ => confirmed },
      inflight' = inflight, answers' = answers, unchangedServer,
      unconfirmedRevoke' = unconfirmedRevoke, revokeAnswered' = revokeAnswered, unavailableAnswered' = unavailableAnswered, publishSent' = publishSent,
      unavailableFromTransient' = unavailableFromTransient, transientLoadFailed' = transientLoadFailed,
      unchangedCopy, publishesShown' = publishesShown,
      statusRead' = statusRead, newerShown' = newerShown, check' = check, endedToken' = endedToken, corrected' = corrected, unchangedKilled,
      cancelRechecked' = (cancelRechecked or match after { | Checking(_) => b == CancelButton and ctl != after | _ => false }),
    }
  }

  action press = {
    nondet b = BUTTONS.oneOf()
    pressButton(b)
  }

  /** One of `press`'s and `mount`'s steps by itself, for the guided search: the one that moves the state on. */
  action pressOn = {
    val b = match ctl {
      | Public(_) => RevokeButton
      | Checking(k) => if (k.url == 0) PublishButton else RevokeButton
      | Confirming(_) => ConfirmButton
      | Failed(r) => match r { | RetryPublish(_) => PublishButton | RetryRevoke(_) => ConfirmButton }
      | _ => PublishButton
    }
    all { pressed(ctl, b) != ctl, pressButton(b) }
  }
  action pressCancel = all { pressed(ctl, CancelButton) != ctl, pressButton(CancelButton) }
  action firstMount = all { ctl == Idle, mount }

  /** A write waits for the one of an earlier visit (the mutations of a thread share a scope); the page shows it as pending meanwhile. */
  action issue = all {
    requestOf(ctl).length() > 0,
    val req = requestOf(ctl).head()
    all {
      not(isWrite(req) and WRITES_SERIAL) or earlier == NoEarlier or earlier == EarlierOver,
      inflight' = inflight.append(req),
      ctl' = acknowledged(ctl),
      confirmed' = if (isRevoke(req)) false else confirmed,
      unconfirmedRevoke' = (unconfirmedRevoke or (isRevoke(req) and not(confirmed))),
      publishSent' = if (req == PublishReq) publishSent + 1 else publishSent,
      answers' = answers, unchangedServer, revokeAnswered' = revokeAnswered, unavailableAnswered' = unavailableAnswered,
      unavailableFromTransient' = unavailableFromTransient, transientLoadFailed' = transientLoadFailed,
      unchangedCopy, publishesShown' = publishesShown,
      statusRead' = statusRead, newerShown' = newerShown, endedToken' = endedToken, corrected' = corrected, unchangedRecheck,
      check' = if ((isRevoke(req) and REVOKE_DROPS_CHECK) or (req == PublishReq and PUBLISH_DROPS_CHECK)) NoCheck else check,
    }
  }

  /** The request never reaches the server (offline): the fetch rejects. */
  action dropRequest = all {
    inflight.length() > 0,
    inflight' = inflight.tail(),
    answers' = answers.append(lostAnswer(inflight.head())),
    ctl' = ctl, unchangedServer, unchangedGhosts,
  }

  /** The write guard refuses a publish or a revoke before it does anything. */
  action refuse = all {
    inflight.length() > 0,
    isWrite(inflight.head()),
    inflight' = inflight.tail(),
    answers' = answers.append(Rejected(FailRefused)),
    ctl' = ctl, unchangedServer, unchangedGhosts,
  }

  /** share.status / publish / revoke; the answer may then be lost on the way back. */
  action serverHandle = all {
    inflight.length() > 0,
    val req = inflight.head()
    val gone = not(hostConfigured) or not(threadLive)
    val publishedToken = if (liveToken != 0) liveToken else nextToken
    nondet lost = BOOLS.oneOf()
    val answer = match req {
      | LoadReq => if (gone) LoadFailed(FailUnavailable) else Loaded(liveToken)
      | PublishReq => if (gone) Rejected(FailUnavailable) else Published(publishedToken)
      | RevokeReq(_) => if (gone) Rejected(FailUnavailable) else Revoked
    }
    all {
      inflight' = inflight.tail(),
      answers' = answers.append(if (lost) lostAnswer(req) else answer),
      liveToken' = if (gone) liveToken else match req { | LoadReq => liveToken | PublishReq => publishedToken | RevokeReq(url) => if (url == liveToken) 0 else liveToken },
      nextToken' = if (not(gone) and req == PublishReq and liveToken == 0) nextToken + 1 else nextToken,
      hostConfigured' = hostConfigured, threadLive' = threadLive,
      ctl' = ctl,
      confirmed' = confirmed, unconfirmedRevoke' = unconfirmedRevoke, revokeAnswered' = revokeAnswered, unavailableAnswered' = unavailableAnswered, publishSent' = publishSent,
      unavailableFromTransient' = unavailableFromTransient, transientLoadFailed' = transientLoadFailed, unchangedCopy, publishesShown' = publishesShown,
      statusRead' = statusRead, newerShown' = newerShown, check' = check, endedToken' = endedToken, corrected' = corrected,
      cancelRechecked' = cancelRechecked, checkResent' = checkResent,
      killedToken' = match req { | RevokeReq(url) => if (not(gone) and url == liveToken) url else killedToken | _ => killedToken },
      ownLink' = if (not(gone) and req == PublishReq) publishedToken else ownLink,
      unchangedEarlier, lostPublishSeen' = lostPublishSeen, focusedWith' = focusedWith,
    }
  }

  action receive = all {
    answers.length() > 0,
    val a = answers.head()
    val after = answered(ctl, a)
    all {
      answers' = answers.tail(),
      ctl' = after,
      revokeAnswered' = match a {
        | Revoked => match ctl { | Revoking(_) => true | _ => revokeAnswered }
        | _ => if (modeOf(after) == ModePublic and modeOf(ctl) != ModePublic) false else revokeAnswered
      },
      unavailableAnswered' = (unavailableAnswered or (ctl != after and (a == LoadFailed(FailUnavailable) or a == Rejected(FailUnavailable)))),
      unavailableFromTransient' = (unavailableFromTransient or (a == LoadFailed(FailRetryable) and after == Unavailable)),
      transientLoadFailed' = (transientLoadFailed or (ctl != after and a == LoadFailed(FailRetryable))),
      inflight' = inflight, unchangedServer,
      confirmed' = confirmed, unconfirmedRevoke' = unconfirmedRevoke, publishSent' = publishSent,
      copies' = match a { | Published(t) => if (ctl != after) copies.append(t) else copies | _ => copies },
      publishesShown' = match a { | Published(_) => if (ctl != after) publishesShown + 1 else publishesShown | _ => publishesShown },
      reports' = reports, reportedOtherURL' = reportedOtherURL, reportedFailure' = reportedFailure,
      statusRead' = match a { | Loaded(_) => true | Published(_) => true | Revoked => false | _ => statusRead },
      endedToken' = match a { | Revoked => match ctl { | Revoking(r) => r.url | _ => endedToken } | _ => endedToken },
      check' = check, corrected' = corrected, unchangedRecheck,
      newerShown' = (newerShown or match ctl { | Refreshing(_) => modeOf(after) == ModePublic | _ => false }),
    }
  }

  /** fx(checking{requested} or failed{publish, requested}) = check, then `issued`. One still out is joined (fetchQuery shares the fetch in flight). */
  action issueCheck = all {
    checkOf(ctl) == CheckRequested,
    ctl' = withCheck(ctl, if (ACK_REQUEST) CheckSent else CheckRequested),
    check' = if (check == NoCheck) CheckOut else check, unchangedRecheck,
    endedToken' = endedToken, corrected' = corrected, statusRead' = statusRead, newerShown' = newerShown,
    inflight' = inflight, answers' = answers, unchangedServer,
    confirmed' = confirmed, unconfirmedRevoke' = unconfirmedRevoke, revokeAnswered' = revokeAnswered, unavailableAnswered' = unavailableAnswered, publishSent' = publishSent,
    unavailableFromTransient' = unavailableFromTransient, transientLoadFailed' = transientLoadFailed, unchangedCopy, publishesShown' = publishesShown,
  }

  /** The server answers the check, or the request or its answer is lost. */
  action serveCheck = all {
    check == CheckOut,
    nondet lost = BOOLS.oneOf()
    check' = CheckAnswered(if (lost) LoadFailed(FailRetryable) else if (not(hostConfigured) or not(threadLive)) LoadFailed(FailUnavailable) else Loaded(liveToken)), unchangedRecheck,
    endedToken' = endedToken, corrected' = corrected, statusRead' = statusRead, newerShown' = newerShown,
    ctl' = ctl, inflight' = inflight, answers' = answers, unchangedServer,
    confirmed' = confirmed, unconfirmedRevoke' = unconfirmedRevoke, revokeAnswered' = revokeAnswered, unavailableAnswered' = unavailableAnswered, publishSent' = publishSent,
    unavailableFromTransient' = unavailableFromTransient, transientLoadFailed' = transientLoadFailed, unchangedCopy, publishesShown' = publishesShown,
  }

  /** `answered{checked / checkFailed}`, whatever the page does by then. */
  action receiveCheck = {
    val a = match check { | CheckAnswered(answer) => answer | _ => Loaded(0) }
    val after = checked(ctl, a)
    all {
      match check { | CheckAnswered(_) => true | _ => false },
      check' = NoCheck,
      ctl' = after,
      cancelRechecked' = cancelRechecked, checkResent' = checkResent, killedToken' = killedToken,
      unchangedEarlier, ownLink' = ownLink, focusedWith' = focusedWith,
      lostPublishSeen' = (lostPublishSeen or (isFailedPublish(ctl) and modeOf(after) == ModePublic)),
      corrected' = (corrected or (modeOf(ctl) != modeOf(after) and modeOf(after) != Hidden)),
      statusRead' = match a { | Loaded(_) => (statusRead or ctl != after) | _ => statusRead },
      unavailableAnswered' = (unavailableAnswered or (ctl != after and a == LoadFailed(FailUnavailable))),
      endedToken' = endedToken, newerShown' = newerShown,
      revokeAnswered' = if (modeOf(after) == ModePublic and modeOf(ctl) != ModePublic) false else revokeAnswered,
      inflight' = inflight, answers' = answers, unchangedServer,
      confirmed' = confirmed, unconfirmedRevoke' = unconfirmedRevoke, publishSent' = publishSent,
      unavailableFromTransient' = unavailableFromTransient, transientLoadFailed' = transientLoadFailed, unchangedCopy, publishesShown' = publishesShown,
    }
  }

  /** Another control of the thread (one left behind by an earlier visit) hears its publish or revoke answered and cancels the check. */
  action cancelCheck = all {
    check != NoCheck,
    check' = NoCheck,
    ctl' = if (CANCELLED_READ_RESENDS) readCancelled(ctl) else match ctl { | Checking(k) => statusAs(k.url) | _ => ctl },
    checkResent' = (checkResent or match ctl { | Checking(_) => CANCELLED_READ_RESENDS | _ => false }),
    cancelRechecked' = cancelRechecked, killedToken' = killedToken, unchangedWrites,
    endedToken' = endedToken, corrected' = corrected, statusRead' = statusRead, newerShown' = newerShown,
    inflight' = inflight, answers' = answers, unchangedServer,
    confirmed' = confirmed, unconfirmedRevoke' = unconfirmedRevoke, revokeAnswered' = revokeAnswered, unavailableAnswered' = unavailableAnswered, publishSent' = publishSent,
    unavailableFromTransient' = unavailableFromTransient, transientLoadFailed' = transientLoadFailed, unchangedCopy, publishesShown' = publishesShown,
  }

  /** The same for the first read of the status, or the one after a revoke. */
  action cancelLoad = all {
    match ctl { | Loading(sent) => sent | Refreshing(sent) => sent | _ => false },
    inflight.length() + answers.length() > 0,
    inflight' = List(), answers' = List(),
    ctl' = match ctl { | Loading(_) => Loading(false) | Refreshing(_) => Refreshing(false) | _ => ctl },
    unchangedServer, unchangedGhosts,
  }

  /** The server handles the write of an earlier visit, or the request never reaches it; the answer may be lost on the way back. */
  action earlierHandle = all {
    match earlier { | EarlierOut(_) => true | _ => false },
    nondet reached = BOOLS.oneOf()
    nondet heard = BOOLS.oneOf()
    val req = match earlier { | EarlierOut(sent) => sent | _ => LoadReq }
    val works = reached and hostConfigured and threadLive
    val publishedToken = if (liveToken != 0) liveToken else nextToken
    all {
      earlier' = EarlierHandled,
      liveToken' = if (not(works)) liveToken else match req { | PublishReq => publishedToken | RevokeReq(url) => if (url == liveToken) 0 else liveToken | _ => liveToken },
      nextToken' = if (works and req == PublishReq and liveToken == 0) nextToken + 1 else nextToken,
      earlierLink' = if (works and req == PublishReq) publishedToken else earlierLink,
      earlierAnswered' = if (works and heard and req == PublishReq) publishedToken else earlierAnswered,
      earlierEnded' = if (works and heard) match req { | RevokeReq(url) => url | _ => earlierEnded } else earlierEnded,
      earlierKilled' = if (works and req == RevokeReq(liveToken)) liveToken else earlierKilled,
      hostConfigured' = hostConfigured, threadLive' = threadLive, heardStale' = heardStale, ownLink' = ownLink, lostPublishSeen' = lostPublishSeen, focusedWith' = focusedWith,
      checkResent' = checkResent, killedToken' = killedToken, cancelRechecked' = cancelRechecked,
      check' = check, endedToken' = endedToken, corrected' = corrected, statusRead' = statusRead, newerShown' = newerShown,
      ctl' = ctl, inflight' = inflight, answers' = answers,
      confirmed' = confirmed, unconfirmedRevoke' = unconfirmedRevoke, revokeAnswered' = revokeAnswered, unavailableAnswered' = unavailableAnswered, publishSent' = publishSent,
      unavailableFromTransient' = unavailableFromTransient, transientLoadFailed' = transientLoadFailed, unchangedCopy, publishesShown' = publishesShown,
    }
  }

  /**
   * That write is over, answered or not: it cancels the reads that are out, which are sent again, and the mounted control hears `written`.
   * No control receives the answer itself.
   */
  action earlierSettles = {
    val isReading = match ctl { | Loading(_) => true | Refreshing(_) => true | _ => false }
    all {
      earlier == EarlierHandled,
      earlier' = EarlierOver,
      check' = NoCheck,
      inflight' = if (isReading) List() else inflight,
      answers' = if (isReading) List() else answers,
      ctl' = if (WRITTEN_HEARD) writtenTo(readCancelled(ctl), if (WRITTEN_NAMES_LINK) earlierAnswered else 0, if (WRITTEN_ENDS_LINK) earlierEnded else 0) else readCancelled(ctl),
      heardStale' = (WRITTEN_HEARD and ((ctl == Private and earlierLink != 0 and liveToken == earlierLink) or match ctl { | Public(p) => p.url == earlierKilled | _ => false })),
      earlierLink' = earlierLink, earlierKilled' = earlierKilled, earlierAnswered' = earlierAnswered, earlierEnded' = earlierEnded, ownLink' = ownLink, lostPublishSeen' = lostPublishSeen, focusedWith' = focusedWith,
      checkResent' = checkResent, killedToken' = killedToken, cancelRechecked' = cancelRechecked,
      endedToken' = endedToken, corrected' = corrected, statusRead' = statusRead, newerShown' = newerShown, unchangedServer,
      confirmed' = confirmed, unconfirmedRevoke' = unconfirmedRevoke, revokeAnswered' = revokeAnswered, unavailableAnswered' = unavailableAnswered, publishSent' = publishSent,
      unavailableFromTransient' = unavailableFromTransient, transientLoadFailed' = transientLoadFailed, unchangedCopy, publishesShown' = publishesShown,
    }
  }

  /** The clipboard write of an answered publish ends, whatever the page shows by then. */
  action copySettles = all {
    copies.length() > 0,
    nondet ok = BOOLS.oneOf()
    val url = copies.head()
    val after = copied(ctl, url, ok)
    all {
      ctl' = after,
      copies' = copies.tail(),
      reportedOtherURL' = (reportedOtherURL or match after { | Public(p) => ctl != after and p.url != url | _ => false }),
      reports' = reports, reportedFailure' = reportedFailure, publishesShown' = publishesShown,
      inflight' = inflight, answers' = answers, unchangedServer,
      confirmed' = confirmed, unconfirmedRevoke' = unconfirmedRevoke, revokeAnswered' = revokeAnswered, unavailableAnswered' = unavailableAnswered, publishSent' = publishSent,
      unavailableFromTransient' = unavailableFromTransient, transientLoadFailed' = transientLoadFailed, unchangedReads,
    }
  }

  /** One of `copySettles`'s steps by itself, for the guided search: the copy of a link revoked since, over once a second publish answered. */
  action lateCopySettles = all { copies.length() > 1, copySettles }

  action reportCopy = all {
    hasReport(ctl),
    ctl' = if (ACK_REQUEST) match ctl { | Public(p) => shown(p.url) | _ => ctl } else ctl,
    reports' = reports + 1,
    reportedFailure' = (reportedFailure or match ctl { | Public(p) => p.copy == CopyFailed | _ => false }),
    copies' = copies, reportedOtherURL' = reportedOtherURL, publishesShown' = publishesShown,
    inflight' = inflight, answers' = answers, unchangedServer,
    confirmed' = confirmed, unconfirmedRevoke' = unconfirmedRevoke, revokeAnswered' = revokeAnswered, unavailableAnswered' = unavailableAnswered, publishSent' = publishSent,
    unavailableFromTransient' = unavailableFromTransient, transientLoadFailed' = transientLoadFailed, unchangedReads,
  }

  action otherTabPublish = all {
    hostConfigured, threadLive, liveToken == 0,
    liveToken' = nextToken, nextToken' = nextToken + 1,
    hostConfigured' = hostConfigured, threadLive' = threadLive,
    ctl' = ctl, inflight' = inflight, answers' = answers, unchangedGhosts,
  }

  action otherTabRevoke = all {
    liveToken != 0, liveToken' = 0,
    nextToken' = nextToken, hostConfigured' = hostConfigured, threadLive' = threadLive,
    ctl' = ctl, inflight' = inflight, answers' = answers, unchangedGhosts,
  }

  action deleteThread = all {
    threadLive, threadLive' = false,
    liveToken' = liveToken, nextToken' = nextToken, hostConfigured' = hostConfigured,
    ctl' = ctl, inflight' = inflight, answers' = answers, unchangedGhosts,
  }

  action step = any { mount, firstMount, focus, press, pressOn, issue, dropRequest, serverHandle, receive, copySettles, lateCopySettles, reportCopy, otherTabPublish, otherTabRevoke, deleteThread, issueCheck, serveCheck, receiveCheck, pressCancel, cancelCheck, cancelLoad, refuse, earlierHandle, earlierSettles }
  /**
   * A guided search over this page's own request path, added to (never replacing) the runs over step: a revoke or a
   * retried publish needs ten or so specific steps in a row, which the other tab's actions and dropped requests often
   * cut off. A subset of step (the gate checks it), so its traces are traces of the model.
   */
  action requestStep = any { mount, focus, press, issue, serverHandle, receive, copySettles, reportCopy }

  /** Publish, revoke and publish again with the first copy still out: seventeen specific steps, over the presses that move on. */
  action republishStep = any { firstMount, pressOn, issue, serverHandle, receive, lateCopySettles }

  /** Another reader replaces the link this page shows, over the presses that move on. */
  action staleStep = any { firstMount, pressOn, issue, serverHandle, receive, otherTabPublish, otherTabRevoke }

  /** A cached start and its check beside a revoke, over the presses that move on. */
  action checkStep = any { focus, pressOn, issue, serverHandle, receive, issueCheck, serveCheck, receiveCheck }

  /** A cached start whose dialog is cancelled, or whose check another control cancels. */
  action recheckStep = any { focus, pressOn, pressCancel, issue, serverHandle, receive, otherTabRevoke, issueCheck, serveCheck, receiveCheck, cancelCheck }

  /** A revoke whose answer is lost, then a cancel, while the check of the cached start is still out: ten specific steps. */
  action lostRevokeStep = any { pressOn, pressCancel, issue, serverHandle, receive, issueCheck, serveCheck, receiveCheck }

  /** A write of an earlier visit beside this page's reads and presses. */
  action earlierStep = any { firstMount, pressOn, pressCancel, issue, serverHandle, receive, issueCheck, serveCheck, receiveCheck, earlierHandle, earlierSettles }

  /** Publishes that are lost or refused, and the reads after them. */
  action lostPublishStep = any { firstMount, focus, pressOn, issue, dropRequest, serverHandle, refuse, receive, issueCheck, serveCheck, receiveCheck }

  /** A page at rest on 外部に公開 while a link lands: a publish given up on, or another reader's. */
  action lateLinkStep = any { focus, issueCheck, serveCheck, receiveCheck, otherTabPublish }

  /** The revoke of an earlier visit beside the check of a cached start, its dialog and a revoke of its own that fails. */
  action earlierRevokeStep = any { pressOn, pressCancel, issue, dropRequest, receive, issueCheck, serveCheck, receiveCheck, earlierHandle, earlierSettles }

  /** The publish of an earlier visit beside the reads of a cached start; earlierStep keeps its own rates. */
  action earlierPublishStep = any { issueCheck, serveCheck, receiveCheck, earlierHandle, earlierSettles }

  // --- invariants ---
  /** One request out at a time, beside the check of a cached start (so at most one per kind): sent and not answered, or answered and not received. */
  val atMostOneRequest = inflight.length() + answers.length() <= 1
  /** 公開をやめる only sends the revoke after the dialog's confirm (a retry needs another confirm). */
  val revokeOnlyAfterConfirm = not(unconfirmedRevoke)
  /** Once the page received `revoked`, it does not say 公開中 until it reads a share again. */
  val notPublicAfterRevoke = revokeAnswered implies modeOf(ctl) != ModePublic
  /** No share host or a gone thread: no button, ever after. */
  val unavailableShowsNoButton = (ctl == Unavailable implies modeOf(ctl) == Hidden) and (unavailableAnswered implies modeOf(ctl) == Hidden)
  /** A transient failure of the status read never hides the control for good (it reads again on focus). */
  val transientLoadRetries = not(unavailableFromTransient)
  /** A copy is told only for a publish that made the page public, once each: a failed publish never reports a copy. */
  val reportsOnlyPublished = reports <= publishesShown
  /** コピーしました is about the URL on the page, never a link revoked since. */
  val reportNamesShownURL = not(reportedOtherURL)
  /** The page offers 外部に公開 only when a read since its last revoke found no link: another reader may have published. */
  val privateWasRead = ctl == Private implies statusRead
  /** 公開中 rests only on a link the server named to this page (a read or a publish): a cached one is read again, whatever the reader pressed meanwhile. */
  val publicWasRead = match ctl { | Public(_) => statusRead | _ => true }
  /** A link this page ended is never shown again, whichever read answers late (tokens are never reused). */
  val endedLinkStaysGone = endedToken != 0 implies linkOf(ctl) != endedToken
  /** 公開中 never rests on a link this page's own revoke ended on the server, whether or not the answer arrived. */
  val restsOnNoEndedLink = match ctl { | Public(p) => killedToken == 0 or p.url != killedToken | _ => true }
  /** Once the revoke of an earlier visit is over, 公開中 does not rest on the link it ended (#109, 1). What other readers do later may go unseen. */
  val seesEarlierRevoke = (earlier == EarlierOver and earlierKilled != 0) implies match ctl { | Public(p) => p.url != earlierKilled | _ => true }
  /** Once the publish of an earlier visit is over, the page does not rest on 外部に公開 while that link is live (#109, 2). */
  val seesEarlierPublish = (earlier == EarlierOver and earlierLink != 0 and liveToken == earlierLink) implies not(restsPrivate)
  /** The page does not rest on 外部に公開 while a link its own publish made is live, whether or not the answer arrived (#109, 3). */
  val seesOwnPublish = (ownLink != 0 and liveToken == ownLink) implies not(restsPrivate)
  /** A focus on a page resting on 外部に公開 finds the link that is live by then (#120, 1 and 4). */
  val seesLinkOnFocus = (focusedWith != 0 and liveToken == focusedWith) implies not(restsPrivate)
  /** Once the publish of an earlier visit was answered, the page does not offer 外部に公開 while that link is live, even when its read fails (#120, 2). */
  val showsAnsweredPublish = (earlier == EarlierOver and earlierAnswered != 0 and liveToken == earlierAnswered)
    implies match ctl { | Private => false | Checking(k) => k.url != 0 | _ => true }
  /** Once the revoke of an earlier visit was answered, the page does not offer the link it ended, even when its read fails (#167).
      A dialog open on it stays, and is cancelled to a page without it. */
  val offersNoEndedLink = (earlier == EarlierOver and earlierEnded != 0)
    implies match ctl { | Public(p) => p.url != earlierEnded | Checking(k) => k.url != earlierEnded | _ => true }
  val safety = offersNoEndedLink and seesLinkOnFocus and showsAnsweredPublish and seesEarlierRevoke and seesEarlierPublish and seesOwnPublish and restsOnNoEndedLink and endedLinkStaysGone and privateWasRead and publicWasRead and atMostOneRequest and revokeOnlyAfterConfirm and notPublicAfterRevoke and unavailableShowsNoButton and transientLoadRetries and reportsOnlyPublished and reportNamesShownURL

  // --- reachability witnesses (violated by design) ---
  val neverReported = reports == 0
  /** The publish worked and the copy did not: the page is public and says so. */
  val neverCopyFailed = not(reportedFailure and modeOf(ctl) == ModePublic)
  val neverPublic = modeOf(ctl) != ModePublic
  /** The link the page stopped was replaced meanwhile: the newer one shows up. */
  val neverNewerAfterRevoke = not(newerShown)
  /** The cached status was old: the check put the other buttons there. */
  val neverCorrected = not(corrected)
  /** The dialog of an old cached link was cancelled, and the check sent then put the other buttons there. */
  val neverCorrectedAfterCancel = not(corrected and cancelRechecked)
  /** A revoke ended the link and its answer was lost, the dialog was cancelled, and the check put 外部に公開 there. */
  val neverCorrectedAfterLostRevoke = not(killedToken != 0 and not(revokeAnswered) and cancelRechecked and corrected and ctl == Private)
  /** The same after another control cancelled the check. */
  val neverCorrectedAfterResend = not(corrected and checkResent)
  val neverRevoked = not(revokeAnswered)
  /** `written` found 外部に公開 on a thread an earlier visit had published, and the check put 公開中 there. */
  val neverSeesEarlierPublish = not(heardStale and earlierLink != 0 and ctl == shown(earlierLink))
  /** `written` found 公開中 on a link an earlier visit had ended, and the check put 外部に公開 there. */
  val neverSeesEarlierRevoke = not(heardStale and earlierKilled != 0 and ctl == Private)
  /** A focus found the link that landed while the page rested on 外部に公開. */
  val neverSeesLinkOnFocus = not(focusedWith != 0 and ctl == shown(focusedWith))
  /** The page shows the link an earlier publish answered although the read of it failed; 3 and up are links made since, which no cached start names. */
  val neverShowsUnreadPublish = not(earlierAnswered >= 3 and ctl == Checking({ url: earlierAnswered, request: CheckLost }))
  /** The page forgot the link an earlier revoke ended although the read of it failed. */
  val neverForgetsUnreadRevoke = not(earlier == EarlierOver and earlierEnded != 0 and ctl == Checking({ url: 0, request: CheckLost }))
  /** The page's own revoke of a link that an earlier one had ended failed: its dialog still knows. */
  val neverFailsOnEndedLink = not(earlierEnded != 0 and ctl == Failed(RetryRevoke({ url: earlierEnded, checked: false, ended: true })))
  /** The read after a failed publish found the thread public. */
  val neverSeesLostPublish = not(lostPublishSeen)
  /** The read after a failed publish found no link: the words stay. */
  val neverKeepsWords = ctl != Failed(RetryPublish(CheckDone))
  /** A lost publish, a second press, and the share shown: the retry path. */
  val neverRetriedPublish = not(publishSent >= 2 and modeOf(ctl) == ModePublic)
  /** A transient load failure, a focus, and a button again: the control comes back without a reload. */
  val neverRecoveredLoad = not(transientLoadFailed and modeOf(ctl) != Hidden)
  /** The control hides on a 404 answer (the thread deleted under it), not only on a deployment without a share host. */
  val neverUnavailableAfterAnswer = not(unavailableAnswered and ctl == Unavailable and hostConfigured)
}

module correct {
  import shareControl(ACK_REQUEST = true, CONFIRM_FIRST = true, REVOKED_ENDS = true, UNAVAILABLE_HIDES = true, TRANSIENT_RETRIES = true, COPY_NAMES_URL = true, REREAD_AFTER_REVOKE = true, RECHECK_CACHED = true, CHECK_HAS_OWN_ANSWER = true, CANCEL_RECHECKS = true, CANCELLED_READ_RESENDS = true, REVOKE_DROPS_CHECK = true, LOST_REVOKE_UNCHECKS = true, WRITTEN_HEARD = true, LOST_PUBLISH_CHECKS = true, REFUSED_PUBLISH_CHECKS = true, PUBLISH_DROPS_CHECK = true, WRITES_SERIAL = true, FOCUS_READS_PRIVATE = true, WRITTEN_NAMES_LINK = true, WRITTEN_ENDS_LINK = true).*
}

module bugNoIssued {
  import shareControl(ACK_REQUEST = false, CONFIRM_FIRST = true, REVOKED_ENDS = true, UNAVAILABLE_HIDES = true, TRANSIENT_RETRIES = true, COPY_NAMES_URL = true, REREAD_AFTER_REVOKE = true, RECHECK_CACHED = true, CHECK_HAS_OWN_ANSWER = true, CANCEL_RECHECKS = true, CANCELLED_READ_RESENDS = true, REVOKE_DROPS_CHECK = true, LOST_REVOKE_UNCHECKS = true, WRITTEN_HEARD = true, LOST_PUBLISH_CHECKS = true, REFUSED_PUBLISH_CHECKS = true, PUBLISH_DROPS_CHECK = true, WRITES_SERIAL = true, FOCUS_READS_PRIVATE = true, WRITTEN_NAMES_LINK = true, WRITTEN_ENDS_LINK = true).*
}

module bugRevokeWithoutConfirm {
  import shareControl(ACK_REQUEST = true, CONFIRM_FIRST = false, REVOKED_ENDS = true, UNAVAILABLE_HIDES = true, TRANSIENT_RETRIES = true, COPY_NAMES_URL = true, REREAD_AFTER_REVOKE = true, RECHECK_CACHED = true, CHECK_HAS_OWN_ANSWER = true, CANCEL_RECHECKS = true, CANCELLED_READ_RESENDS = true, REVOKE_DROPS_CHECK = true, LOST_REVOKE_UNCHECKS = true, WRITTEN_HEARD = true, LOST_PUBLISH_CHECKS = true, REFUSED_PUBLISH_CHECKS = true, PUBLISH_DROPS_CHECK = true, WRITES_SERIAL = true, FOCUS_READS_PRIVATE = true, WRITTEN_NAMES_LINK = true, WRITTEN_ENDS_LINK = true).*
}

module bugRevokedStaysPublic {
  import shareControl(ACK_REQUEST = true, CONFIRM_FIRST = true, REVOKED_ENDS = false, UNAVAILABLE_HIDES = true, TRANSIENT_RETRIES = true, COPY_NAMES_URL = true, REREAD_AFTER_REVOKE = true, RECHECK_CACHED = true, CHECK_HAS_OWN_ANSWER = true, CANCEL_RECHECKS = true, CANCELLED_READ_RESENDS = true, REVOKE_DROPS_CHECK = true, LOST_REVOKE_UNCHECKS = true, WRITTEN_HEARD = true, LOST_PUBLISH_CHECKS = true, REFUSED_PUBLISH_CHECKS = true, PUBLISH_DROPS_CHECK = true, WRITES_SERIAL = true, FOCUS_READS_PRIVATE = true, WRITTEN_NAMES_LINK = true, WRITTEN_ENDS_LINK = true).*
}

module bugUnavailableRetries {
  import shareControl(ACK_REQUEST = true, CONFIRM_FIRST = true, REVOKED_ENDS = true, UNAVAILABLE_HIDES = false, TRANSIENT_RETRIES = true, COPY_NAMES_URL = true, REREAD_AFTER_REVOKE = true, RECHECK_CACHED = true, CHECK_HAS_OWN_ANSWER = true, CANCEL_RECHECKS = true, CANCELLED_READ_RESENDS = true, REVOKE_DROPS_CHECK = true, LOST_REVOKE_UNCHECKS = true, WRITTEN_HEARD = true, LOST_PUBLISH_CHECKS = true, REFUSED_PUBLISH_CHECKS = true, PUBLISH_DROPS_CHECK = true, WRITES_SERIAL = true, FOCUS_READS_PRIVATE = true, WRITTEN_NAMES_LINK = true, WRITTEN_ENDS_LINK = true).*
}

module bugTransientHides {
  import shareControl(ACK_REQUEST = true, CONFIRM_FIRST = true, REVOKED_ENDS = true, UNAVAILABLE_HIDES = true, TRANSIENT_RETRIES = false, COPY_NAMES_URL = true, REREAD_AFTER_REVOKE = true, RECHECK_CACHED = true, CHECK_HAS_OWN_ANSWER = true, CANCEL_RECHECKS = true, CANCELLED_READ_RESENDS = true, REVOKE_DROPS_CHECK = true, LOST_REVOKE_UNCHECKS = true, WRITTEN_HEARD = true, LOST_PUBLISH_CHECKS = true, REFUSED_PUBLISH_CHECKS = true, PUBLISH_DROPS_CHECK = true, WRITES_SERIAL = true, FOCUS_READS_PRIVATE = true, WRITTEN_NAMES_LINK = true, WRITTEN_ENDS_LINK = true).*
}

module bugCopyOfAnotherURL {
  import shareControl(ACK_REQUEST = true, CONFIRM_FIRST = true, REVOKED_ENDS = true, UNAVAILABLE_HIDES = true, TRANSIENT_RETRIES = true, COPY_NAMES_URL = false, REREAD_AFTER_REVOKE = true, RECHECK_CACHED = true, CHECK_HAS_OWN_ANSWER = true, CANCEL_RECHECKS = true, CANCELLED_READ_RESENDS = true, REVOKE_DROPS_CHECK = true, LOST_REVOKE_UNCHECKS = true, WRITTEN_HEARD = true, LOST_PUBLISH_CHECKS = true, REFUSED_PUBLISH_CHECKS = true, PUBLISH_DROPS_CHECK = true, WRITES_SERIAL = true, FOCUS_READS_PRIVATE = true, WRITTEN_NAMES_LINK = true, WRITTEN_ENDS_LINK = true).*
}

module bugNoRereadAfterRevoke {
  import shareControl(ACK_REQUEST = true, CONFIRM_FIRST = true, REVOKED_ENDS = true, UNAVAILABLE_HIDES = true, TRANSIENT_RETRIES = true, COPY_NAMES_URL = true, REREAD_AFTER_REVOKE = false, RECHECK_CACHED = true, CHECK_HAS_OWN_ANSWER = true, CANCEL_RECHECKS = true, CANCELLED_READ_RESENDS = true, REVOKE_DROPS_CHECK = true, LOST_REVOKE_UNCHECKS = true, WRITTEN_HEARD = true, LOST_PUBLISH_CHECKS = true, REFUSED_PUBLISH_CHECKS = true, PUBLISH_DROPS_CHECK = true, WRITES_SERIAL = true, FOCUS_READS_PRIVATE = true, WRITTEN_NAMES_LINK = true, WRITTEN_ENDS_LINK = true).*
}

module bugTrustsCache {
  import shareControl(ACK_REQUEST = true, CONFIRM_FIRST = true, REVOKED_ENDS = true, UNAVAILABLE_HIDES = true, TRANSIENT_RETRIES = true, COPY_NAMES_URL = true, REREAD_AFTER_REVOKE = true, RECHECK_CACHED = false, CHECK_HAS_OWN_ANSWER = true, CANCEL_RECHECKS = true, CANCELLED_READ_RESENDS = true, REVOKE_DROPS_CHECK = true, LOST_REVOKE_UNCHECKS = true, WRITTEN_HEARD = true, LOST_PUBLISH_CHECKS = true, REFUSED_PUBLISH_CHECKS = true, PUBLISH_DROPS_CHECK = true, WRITES_SERIAL = true, FOCUS_READS_PRIVATE = true, WRITTEN_NAMES_LINK = true, WRITTEN_ENDS_LINK = true).*
}

/** Its revoke leaves the check out too: dropping it hides the mix-up. */
module bugLateCheckTaken {
  import shareControl(ACK_REQUEST = true, CONFIRM_FIRST = true, REVOKED_ENDS = true, UNAVAILABLE_HIDES = true, TRANSIENT_RETRIES = true, COPY_NAMES_URL = true, REREAD_AFTER_REVOKE = true, RECHECK_CACHED = true, CHECK_HAS_OWN_ANSWER = false, CANCEL_RECHECKS = true, CANCELLED_READ_RESENDS = true, REVOKE_DROPS_CHECK = false, LOST_REVOKE_UNCHECKS = true, WRITTEN_HEARD = true, LOST_PUBLISH_CHECKS = true, REFUSED_PUBLISH_CHECKS = true, PUBLISH_DROPS_CHECK = true, WRITES_SERIAL = true, FOCUS_READS_PRIVATE = true, WRITTEN_NAMES_LINK = true, WRITTEN_ENDS_LINK = true).*
}

module bugCancelKeepsCache {
  import shareControl(ACK_REQUEST = true, CONFIRM_FIRST = true, REVOKED_ENDS = true, UNAVAILABLE_HIDES = true, TRANSIENT_RETRIES = true, COPY_NAMES_URL = true, REREAD_AFTER_REVOKE = true, RECHECK_CACHED = true, CHECK_HAS_OWN_ANSWER = true, CANCEL_RECHECKS = false, CANCELLED_READ_RESENDS = true, REVOKE_DROPS_CHECK = true, LOST_REVOKE_UNCHECKS = true, WRITTEN_HEARD = true, LOST_PUBLISH_CHECKS = true, REFUSED_PUBLISH_CHECKS = true, PUBLISH_DROPS_CHECK = true, WRITES_SERIAL = true, FOCUS_READS_PRIVATE = true, WRITTEN_NAMES_LINK = true, WRITTEN_ENDS_LINK = true).*
}

module bugCancelledReadTaken {
  import shareControl(ACK_REQUEST = true, CONFIRM_FIRST = true, REVOKED_ENDS = true, UNAVAILABLE_HIDES = true, TRANSIENT_RETRIES = true, COPY_NAMES_URL = true, REREAD_AFTER_REVOKE = true, RECHECK_CACHED = true, CHECK_HAS_OWN_ANSWER = true, CANCEL_RECHECKS = true, CANCELLED_READ_RESENDS = false, REVOKE_DROPS_CHECK = true, LOST_REVOKE_UNCHECKS = true, WRITTEN_HEARD = true, LOST_PUBLISH_CHECKS = true, REFUSED_PUBLISH_CHECKS = true, PUBLISH_DROPS_CHECK = true, WRITES_SERIAL = true, FOCUS_READS_PRIVATE = true, WRITTEN_NAMES_LINK = true, WRITTEN_ENDS_LINK = true).*
}

module bugStaleCheckJoined {
  import shareControl(ACK_REQUEST = true, CONFIRM_FIRST = true, REVOKED_ENDS = true, UNAVAILABLE_HIDES = true, TRANSIENT_RETRIES = true, COPY_NAMES_URL = true, REREAD_AFTER_REVOKE = true, RECHECK_CACHED = true, CHECK_HAS_OWN_ANSWER = true, CANCEL_RECHECKS = true, CANCELLED_READ_RESENDS = true, REVOKE_DROPS_CHECK = false, LOST_REVOKE_UNCHECKS = true, WRITTEN_HEARD = true, LOST_PUBLISH_CHECKS = true, REFUSED_PUBLISH_CHECKS = true, PUBLISH_DROPS_CHECK = true, WRITES_SERIAL = true, FOCUS_READS_PRIVATE = true, WRITTEN_NAMES_LINK = true, WRITTEN_ENDS_LINK = true).*
}

module bugLostRevokeKeepsLink {
  import shareControl(ACK_REQUEST = true, CONFIRM_FIRST = true, REVOKED_ENDS = true, UNAVAILABLE_HIDES = true, TRANSIENT_RETRIES = true, COPY_NAMES_URL = true, REREAD_AFTER_REVOKE = true, RECHECK_CACHED = true, CHECK_HAS_OWN_ANSWER = true, CANCEL_RECHECKS = true, CANCELLED_READ_RESENDS = true, REVOKE_DROPS_CHECK = true, LOST_REVOKE_UNCHECKS = false, WRITTEN_HEARD = true, LOST_PUBLISH_CHECKS = true, REFUSED_PUBLISH_CHECKS = true, PUBLISH_DROPS_CHECK = true, WRITES_SERIAL = true, FOCUS_READS_PRIVATE = true, WRITTEN_NAMES_LINK = true, WRITTEN_ENDS_LINK = true).*
}

/** #109, 1 and 2: the control before `written`. */
module bugWrittenUnheard {
  import shareControl(ACK_REQUEST = true, CONFIRM_FIRST = true, REVOKED_ENDS = true, UNAVAILABLE_HIDES = true, TRANSIENT_RETRIES = true, COPY_NAMES_URL = true, REREAD_AFTER_REVOKE = true, RECHECK_CACHED = true, CHECK_HAS_OWN_ANSWER = true, CANCEL_RECHECKS = true, CANCELLED_READ_RESENDS = true, REVOKE_DROPS_CHECK = true, LOST_REVOKE_UNCHECKS = true, WRITTEN_HEARD = false, LOST_PUBLISH_CHECKS = true, REFUSED_PUBLISH_CHECKS = true, PUBLISH_DROPS_CHECK = true, WRITES_SERIAL = true, FOCUS_READS_PRIVATE = true, WRITTEN_NAMES_LINK = true, WRITTEN_ENDS_LINK = true).*
}

/** #109, 3. */
module bugLostPublishRests {
  import shareControl(ACK_REQUEST = true, CONFIRM_FIRST = true, REVOKED_ENDS = true, UNAVAILABLE_HIDES = true, TRANSIENT_RETRIES = true, COPY_NAMES_URL = true, REREAD_AFTER_REVOKE = true, RECHECK_CACHED = true, CHECK_HAS_OWN_ANSWER = true, CANCEL_RECHECKS = true, CANCELLED_READ_RESENDS = true, REVOKE_DROPS_CHECK = true, LOST_REVOKE_UNCHECKS = true, WRITTEN_HEARD = true, LOST_PUBLISH_CHECKS = false, REFUSED_PUBLISH_CHECKS = true, PUBLISH_DROPS_CHECK = true, WRITES_SERIAL = true, FOCUS_READS_PRIVATE = true, WRITTEN_NAMES_LINK = true, WRITTEN_ENDS_LINK = true).*
}

/** A refusal proves only that this publish did nothing, not that the thread is private. */
module bugRefusedPublishRests {
  import shareControl(ACK_REQUEST = true, CONFIRM_FIRST = true, REVOKED_ENDS = true, UNAVAILABLE_HIDES = true, TRANSIENT_RETRIES = true, COPY_NAMES_URL = true, REREAD_AFTER_REVOKE = true, RECHECK_CACHED = true, CHECK_HAS_OWN_ANSWER = true, CANCEL_RECHECKS = true, CANCELLED_READ_RESENDS = true, REVOKE_DROPS_CHECK = true, LOST_REVOKE_UNCHECKS = true, WRITTEN_HEARD = true, LOST_PUBLISH_CHECKS = true, REFUSED_PUBLISH_CHECKS = false, PUBLISH_DROPS_CHECK = true, WRITES_SERIAL = true, FOCUS_READS_PRIVATE = true, WRITTEN_NAMES_LINK = true, WRITTEN_ENDS_LINK = true).*
}

/** The read after a lost publish joins one that left before it. */
module bugPublishJoinsOldCheck {
  import shareControl(ACK_REQUEST = true, CONFIRM_FIRST = true, REVOKED_ENDS = true, UNAVAILABLE_HIDES = true, TRANSIENT_RETRIES = true, COPY_NAMES_URL = true, REREAD_AFTER_REVOKE = true, RECHECK_CACHED = true, CHECK_HAS_OWN_ANSWER = true, CANCEL_RECHECKS = true, CANCELLED_READ_RESENDS = true, REVOKE_DROPS_CHECK = true, LOST_REVOKE_UNCHECKS = true, WRITTEN_HEARD = true, LOST_PUBLISH_CHECKS = true, REFUSED_PUBLISH_CHECKS = true, PUBLISH_DROPS_CHECK = false, WRITES_SERIAL = true, FOCUS_READS_PRIVATE = true, WRITTEN_NAMES_LINK = true, WRITTEN_ENDS_LINK = true).*
}

/** `written` comes while this page waits for its own publish, whose answer is older than the revoke. */
module bugWritesOverlap {
  import shareControl(ACK_REQUEST = true, CONFIRM_FIRST = true, REVOKED_ENDS = true, UNAVAILABLE_HIDES = true, TRANSIENT_RETRIES = true, COPY_NAMES_URL = true, REREAD_AFTER_REVOKE = true, RECHECK_CACHED = true, CHECK_HAS_OWN_ANSWER = true, CANCEL_RECHECKS = true, CANCELLED_READ_RESENDS = true, REVOKE_DROPS_CHECK = true, LOST_REVOKE_UNCHECKS = true, WRITTEN_HEARD = true, LOST_PUBLISH_CHECKS = true, REFUSED_PUBLISH_CHECKS = true, PUBLISH_DROPS_CHECK = true, WRITES_SERIAL = false, FOCUS_READS_PRIVATE = true, WRITTEN_NAMES_LINK = true, WRITTEN_ENDS_LINK = true).*
}

/** #120, 1 and 4: a page that calls the thread private until it is left. */
module bugPrivateIgnoresFocus {
  import shareControl(ACK_REQUEST = true, CONFIRM_FIRST = true, REVOKED_ENDS = true, UNAVAILABLE_HIDES = true, TRANSIENT_RETRIES = true, COPY_NAMES_URL = true, REREAD_AFTER_REVOKE = true, RECHECK_CACHED = true, CHECK_HAS_OWN_ANSWER = true, CANCEL_RECHECKS = true, CANCELLED_READ_RESENDS = true, REVOKE_DROPS_CHECK = true, LOST_REVOKE_UNCHECKS = true, WRITTEN_HEARD = true, LOST_PUBLISH_CHECKS = true, REFUSED_PUBLISH_CHECKS = true, PUBLISH_DROPS_CHECK = true, WRITES_SERIAL = true, FOCUS_READS_PRIVATE = false, WRITTEN_NAMES_LINK = true, WRITTEN_ENDS_LINK = true).*
}

/** #120, 2. */
module bugWrittenNamesNoLink {
  import shareControl(ACK_REQUEST = true, CONFIRM_FIRST = true, REVOKED_ENDS = true, UNAVAILABLE_HIDES = true, TRANSIENT_RETRIES = true, COPY_NAMES_URL = true, REREAD_AFTER_REVOKE = true, RECHECK_CACHED = true, CHECK_HAS_OWN_ANSWER = true, CANCEL_RECHECKS = true, CANCELLED_READ_RESENDS = true, REVOKE_DROPS_CHECK = true, LOST_REVOKE_UNCHECKS = true, WRITTEN_HEARD = true, LOST_PUBLISH_CHECKS = true, REFUSED_PUBLISH_CHECKS = true, PUBLISH_DROPS_CHECK = true, WRITES_SERIAL = true, FOCUS_READS_PRIVATE = true, WRITTEN_NAMES_LINK = false, WRITTEN_ENDS_LINK = true).*
}

module bugWrittenEndsNoLink {
  import shareControl(ACK_REQUEST = true, CONFIRM_FIRST = true, REVOKED_ENDS = true, UNAVAILABLE_HIDES = true, TRANSIENT_RETRIES = true, COPY_NAMES_URL = true, REREAD_AFTER_REVOKE = true, RECHECK_CACHED = true, CHECK_HAS_OWN_ANSWER = true, CANCEL_RECHECKS = true, CANCELLED_READ_RESENDS = true, REVOKE_DROPS_CHECK = true, LOST_REVOKE_UNCHECKS = true, WRITTEN_HEARD = true, LOST_PUBLISH_CHECKS = true, REFUSED_PUBLISH_CHECKS = true, PUBLISH_DROPS_CHECK = true, WRITES_SERIAL = true, FOCUS_READS_PRIVATE = true, WRITTEN_NAMES_LINK = true, WRITTEN_ENDS_LINK = false).*
}
