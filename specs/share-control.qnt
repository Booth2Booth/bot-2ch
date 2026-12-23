// -*- mode: Bluespec; -*-
/**
 * The thread header's public link control (docs/superpowers/plans/2026-12-21-public-share.md §D).
 *
 * The route loader reads GET /api/threads/:id/share for the server HTML, and the control starts from the cached answer
 * (Checking), which may be old on a later visit: the page shows it at once, with its buttons working, and reads it once
 * more. A press leaves that read behind, and its late answer is ignored. When the loader could not read it, the page reads it once after hydration (again when the window
 * regains focus after a transient failure of that read). It then offers 外部に公開 (POST, answers the live share
 * when there is one) or 公開URLをコピー / 公開をやめる (DELETE behind a confirm dialog, naming the link shown: a no-op when that one is
 * already revoked or replaced). After a revoke the status is read again, so a newer link another reader published shows up.
 * One request is out at a time. A request can be lost before the server or its answer lost after it, which the control
 * sees as a failure it may retry; the server's idempotency makes the retry safe. The publish press also starts a
 * clipboard write that waits for the URL; its outcome is reported once the thread is public, and only then. Another tab can publish or revoke, and
 * the thread can be deleted, at any time; the share host may be missing for the whole deployment (503).
 *
 * Mirrors apps/web/src/features/thread/share-control/machine.ts (and run.ts's failureOf):
 *   Ctl variants             <-> ShareControlState (idle / loading{request} / unavailable / private / publishing{request}
 *                                / public{url, copy} / confirming{url} / revoking{url, request} / refreshing{request}
 *                                / checking{url or null, request} / failed{retry} / unknown); bool = request sent
 *   init                     <-> index.tsx startOf: Idle, or shareControlFrom(the loader's answer)
 *   actions issueCheck / serveCheck / receiveCheck <-> effect check, its request, `answered{checked or checkFailed}`
 *   action mount             <-> `mounted` (StrictMode may dispatch it twice)
 *   action focus             <-> `focused` (the window regains focus; index.tsx listens to it)
 *   action press             <-> `pressed{button}` for any button in any state (double presses included)
 *   Copy                     <-> public.copy (settled / waiting / copied / failed)
 *   action copySettles       <-> `copied{url, outcome}`: run.ts sends it only after `published`
 *   action reportCopy        <-> fx(public{copied or failed}) = report{outcome} (the notice), then `issued`
 *   action issue             <-> the driver: fx(state) while `requested`, then `issued`
 *   actions dropRequest / serverHandle / receive <-> the request on the wire, the server's answer, `answered{answer}`
 *   actions otherTabPublish / otherTabRevoke / deleteThread <-> what happens to the share outside this page
 *   def modeOf               <-> index.tsx modeOf: Hidden (nothing), ModePrivate (外部に公開), ModePublic (■公開中 + buttons)
 *
 * Commands (from the repo root, MISE_EXEC_AUTO_INSTALL=0):
 *   mise exec -- quint typecheck specs/share-control.qnt
 *   mise exec -- quint run specs/share-control.qnt --main=correct --invariant=safety --max-samples 2000000 --max-steps 40                  # holds (the budget neverRetriedPublish needs over step)
 *   mise exec -- quint run specs/share-control.qnt --main=correct --step=requestStep --invariant=safety --max-samples 50000 --max-steps 30 # holds (guided: this page's requests, retries included)
 *   mise exec -- quint run specs/share-control.qnt --main=correct --step=republishStep --invariant=safety --max-samples 500000 --max-steps 25 # holds (guided: publish, revoke, publish again)
 *   mise exec -- quint run specs/share-control.qnt --main=bugNoIssued --invariant=atMostOneRequest --max-samples 50000 --max-steps 30      # violated (bug instance)
 *   mise exec -- quint run specs/share-control.qnt --main=bugRevokeWithoutConfirm --invariant=revokeOnlyAfterConfirm --max-samples 50000 --max-steps 30 # violated (bug instance)
 *   mise exec -- quint run specs/share-control.qnt --main=bugRevokedStaysPublic --invariant=notPublicAfterRevoke --max-samples 2000000 --max-steps 40 # violated (bug instance)
 *   mise exec -- quint run specs/share-control.qnt --main=bugRevokedStaysPublic --step=requestStep --invariant=notPublicAfterRevoke --max-samples 20000 --max-steps 30 # violated (bug instance, guided)
 *   mise exec -- quint run specs/share-control.qnt --main=bugUnavailableRetries --invariant=unavailableShowsNoButton --max-samples 50000 --max-steps 30 # violated (bug instance)
 *   mise exec -- quint run specs/share-control.qnt --main=bugTransientHides --invariant=transientLoadRetries --max-samples 50000 --max-steps 30 # violated (bug instance)
 *   mise exec -- quint run specs/share-control.qnt --main=bugNoIssued --invariant=reportsOnlyPublished --max-samples 2000000 --max-steps 30   # violated (bug instance)
 *   mise exec -- quint run specs/share-control.qnt --main=bugCopyOfAnotherURL --step=republishStep --invariant=reportNamesShownURL --max-samples 2000000 --max-steps 25 # violated (bug instance, guided)
 *   mise exec -- quint run specs/share-control.qnt --main=bugNoRereadAfterRevoke --invariant=privateWasRead --max-samples 500000 --max-steps 40 # violated (bug instance)
 *   mise exec -- quint run specs/share-control.qnt --main=correct --step=staleStep --invariant=safety --max-samples 500000 --max-steps 25  # holds (guided: another reader replaces the link shown)
 *   mise exec -- quint run specs/share-control.qnt --main=correct --step=staleStep --invariant=neverNewerAfterRevoke --max-samples 100000 --max-steps 25 # violated by design (witness, guided)
 *   mise exec -- quint run specs/share-control.qnt --main=correct --step=checkStep --invariant=safety --max-samples 500000 --max-steps 25  # holds (guided: a cached start, its check and a revoke)
 *   mise exec -- quint run specs/share-control.qnt --main=bugTrustsCache --invariant=privateWasRead --max-samples 10000 --max-steps 10     # violated (bug instance)
 *   mise exec -- quint run specs/share-control.qnt --main=bugLateCheckTaken --step=checkStep --invariant=endedLinkStaysGone --max-samples 500000 --max-steps 25 # violated (bug instance, guided)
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

  type Retry = RetryPublish | RetryRevoke(int)
  /** The clipboard write of the publish press: none to tell, not over yet, or its outcome to report once. */
  type Copy = Settled | Waiting | Copied | CopyFailed
  /** The read that checks a cached status: to send, sent, or failed on the way (sent again on focus). */
  type CheckRequest = CheckRequested | CheckSent | CheckLost
  /** url = the share token the page shows; the bool of a request state = the request was sent (`issued`). */
  type Ctl =
    | Idle
    | Loading(bool)
    | Unavailable
    | Private
    | Publishing(bool)
    | Public({ url: int, copy: Copy })
    | Confirming(int)
    | Revoking({ url: int, sent: bool })
    | Refreshing(bool)
    | Checking({ url: int, request: CheckRequest })
    | Failed(Retry)
    | Unknown
  type Button = PublishButton | RevokeButton | ConfirmButton | CancelButton
  type Failure = FailUnavailable | FailRetryable
  /** Loaded(0) = no live share. */
  type Answer = Loaded(int) | LoadFailed(Failure) | Published(int) | Revoked | Rejected(Failure)
  /** A revoke carries the link the page shows. */
  type Req = LoadReq | PublishReq | RevokeReq(int)
  /** The check has a wire of its own: a press does not wait for it. */
  type CheckWire = NoCheck | CheckOut | CheckAnswered(Answer)
  type Mode = Hidden | ModePrivate | ModePublic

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
  /** Ghosts: the status was read since the last answered revoke; the read after a revoke found a newer link. */
  var statusRead: bool
  var newerShown: bool
  /** The check of a cached start on the wire. Ghosts: the last link this page ended; a check that changed the buttons. */
  var check: CheckWire
  var endedToken: int
  var corrected: bool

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
    | Failed(r) => match r { | RetryPublish => ModePrivate | RetryRevoke(_) => ModePublic }
  }

  pure def statusAs(url: int): Ctl = if (url == 0) Private else shown(url)

  /** The link the page shows; 0 = none. */
  pure def linkOf(c: Ctl): int = match c {
    | Public(p) => p.url
    | Confirming(url) => url
    | Revoking(r) => r.url
    | Checking(k) => k.url
    | Failed(r) => match r { | RetryPublish => 0 | RetryRevoke(url) => url }
    | _ => 0
  }

  /** privatePress / publicPress / confirmPress of machine.ts. */
  pure def pressed(c: Ctl, b: Button): Ctl = match c {
    | Private => if (b == PublishButton) Publishing(false) else c
    | Public(p) => if (b == RevokeButton) (if (CONFIRM_FIRST) Confirming(p.url) else Revoking({ url: p.url, sent: false })) else c
    | Checking(k) =>
        if (k.url == 0) (if (b == PublishButton) Publishing(false) else c)
        else if (b == RevokeButton) (if (CONFIRM_FIRST) Confirming(k.url) else Revoking({ url: k.url, sent: false })) else c
    | Confirming(url) => if (b == ConfirmButton) Revoking({ url: url, sent: false }) else if (b == CancelButton) shown(url) else c
    | Failed(r) => match r {
        | RetryPublish => if (b == PublishButton) Publishing(false) else c
        | RetryRevoke(url) => if (b == ConfirmButton) Revoking({ url: url, sent: false }) else if (b == CancelButton) shown(url) else c
      }
    | _ => c
  }

  /** A transient load failure leaves the status unknown (hidden, read again on focus); 503 / 404 hides for good. */
  pure def loadFailedTo(f: Failure): Ctl = if (f == FailUnavailable or not(TRANSIENT_RETRIES)) Unavailable else Unknown

  pure def rejectedTo(f: Failure, r: Retry): Ctl = if (f == FailUnavailable and UNAVAILABLE_HIDES) Unavailable else Failed(r)

  pure def loadedTo(c: Ctl, a: Answer): Ctl = match a { | Loaded(t) => if (t == 0) Private else shown(t) | LoadFailed(f) => loadFailedTo(f) | _ => c }

  pure def revokedTo(url: int): Ctl = if (not(REVOKED_ENDS)) Failed(RetryRevoke(url)) else if (REREAD_AFTER_REVOKE) Refreshing(false) else Private

  /** loadAnswer / publishAnswer / revokeAnswer of machine.ts; any other state ignores an answer. */
  pure def answered(c: Ctl, a: Answer): Ctl = match c {
    | Loading(_) => loadedTo(c, a)
    | Refreshing(_) => loadedTo(c, a)
    | Publishing(_) => match a { | Published(t) => Public({ url: t, copy: Waiting }) | Rejected(f) => rejectedTo(f, RetryPublish) | _ => c }
    | Revoking(r) => match a { | Revoked => revokedTo(r.url) | Rejected(f) => rejectedTo(f, RetryRevoke(r.url)) | _ => c }
    | _ => c
  }

  /** checkAnswer of machine.ts: only the cached start takes it; a transient failure keeps what is shown. */
  pure def checked(c: Ctl, a: Answer): Ctl = match c {
    | Checking(k) => match a {
        | Loaded(t) => statusAs(t)
        | LoadFailed(f) => if (f == FailUnavailable) Unavailable else Checking({ ...k, request: CheckLost })
        | _ => c
      }
    | _ => if (CHECK_HAS_OWN_ANSWER) c else answered(c, a)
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

  action unchangedServer = all { hostConfigured' = hostConfigured, liveToken' = liveToken, nextToken' = nextToken, threadLive' = threadLive }
  action unchangedGhosts = all {
    confirmed' = confirmed, unconfirmedRevoke' = unconfirmedRevoke, revokeAnswered' = revokeAnswered,
    unavailableAnswered' = unavailableAnswered, publishSent' = publishSent,
    unavailableFromTransient' = unavailableFromTransient, transientLoadFailed' = transientLoadFailed,
    unchangedCopy, publishesShown' = publishesShown, unchangedReads,
  }
  action unchangedReads = all { statusRead' = statusRead, newerShown' = newerShown, unchangedCheck }
  action unchangedCheck = all { check' = check, endedToken' = endedToken, corrected' = corrected }
  action unchangedCopy = all { copies' = copies, reports' = reports, reportedOtherURL' = reportedOtherURL, reportedFailure' = reportedFailure }

  action init = all {
    inflight' = List(), answers' = List(),
    nondet host = BOOLS.oneOf()
    nondet live = Set(0, 1, 2).oneOf()
    // What the loader left in the cache may be older than the server's status by now.
    nondet cached = Set(0, 1).oneOf()
    nondet loaderRead = BOOLS.oneOf()
    all {
      hostConfigured' = host,
      liveToken' = live,
      ctl' = if (not(loaderRead and host)) Idle else if (RECHECK_CACHED) Checking({ url: cached, request: CheckRequested }) else statusAs(cached),
    },
    statusRead' = false, check' = NoCheck, endedToken' = 0, corrected' = false,
    nextToken' = 3, threadLive' = true,
    confirmed' = false, unconfirmedRevoke' = false, revokeAnswered' = false, unavailableAnswered' = false, publishSent' = 0,
    unavailableFromTransient' = false, transientLoadFailed' = false,
    copies' = List(), publishesShown' = 0, reports' = 0, reportedOtherURL' = false, reportedFailure' = false,
    newerShown' = false,
  }

  /** `mounted`: only idle moves (a second one from StrictMode is ignored). */
  action mount = all {
    ctl' = if (ctl == Idle) Loading(false) else ctl,
    inflight' = inflight, answers' = answers, unchangedServer, unchangedGhosts,
  }

  /** `focused`: only a failed status read moves (unknown, or a lost check), to read it again. */
  action focus = all {
    ctl' = match ctl {
      | Unknown => Loading(false)
      | Checking(k) => if (k.request == CheckLost) Checking({ ...k, request: CheckRequested }) else ctl
      | _ => ctl
    },
    inflight' = inflight, answers' = answers, unchangedServer, unchangedGhosts,
  }

  action pressButton(b: Button): bool = {
    val after = pressed(ctl, b)
    all {
      ctl' = after,
      confirmed' = match after { | Revoking(_) => ((ctl != after and b == ConfirmButton) or confirmed) | _ => confirmed },
      inflight' = inflight, answers' = answers, unchangedServer,
      unconfirmedRevoke' = unconfirmedRevoke, revokeAnswered' = revokeAnswered, unavailableAnswered' = unavailableAnswered, publishSent' = publishSent,
      unavailableFromTransient' = unavailableFromTransient, transientLoadFailed' = transientLoadFailed,
      unchangedCopy, publishesShown' = publishesShown, unchangedReads,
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
      | Failed(r) => match r { | RetryPublish => PublishButton | RetryRevoke(_) => ConfirmButton }
      | _ => PublishButton
    }
    all { pressed(ctl, b) != ctl, pressButton(b) }
  }
  action firstMount = all { ctl == Idle, mount }

  action issue = all {
    requestOf(ctl).length() > 0,
    val req = requestOf(ctl).head()
    all {
      inflight' = inflight.append(req),
      ctl' = acknowledged(ctl),
      confirmed' = if (isRevoke(req)) false else confirmed,
      unconfirmedRevoke' = (unconfirmedRevoke or (isRevoke(req) and not(confirmed))),
      publishSent' = if (req == PublishReq) publishSent + 1 else publishSent,
      answers' = answers, unchangedServer, revokeAnswered' = revokeAnswered, unavailableAnswered' = unavailableAnswered,
      unavailableFromTransient' = unavailableFromTransient, transientLoadFailed' = transientLoadFailed,
      unchangedCopy, publishesShown' = publishesShown, unchangedReads,
    }
  }

  /** The request never reaches the server (offline): the fetch rejects. */
  action dropRequest = all {
    inflight.length() > 0,
    inflight' = inflight.tail(),
    answers' = answers.append(lostAnswer(inflight.head())),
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
      ctl' = ctl, unchangedGhosts,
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
      statusRead' = match a { | Loaded(_) => true | Revoked => false | _ => statusRead },
      endedToken' = match a { | Revoked => match ctl { | Revoking(r) => r.url | _ => endedToken } | _ => endedToken },
      check' = check, corrected' = corrected,
      newerShown' = (newerShown or match ctl { | Refreshing(_) => modeOf(after) == ModePublic | _ => false }),
    }
  }

  /** fx(checking{requested}) = check, then `issued`. */
  action issueCheck = all {
    match ctl { | Checking(k) => k.request == CheckRequested | _ => false },
    ctl' = match ctl { | Checking(k) => Checking({ ...k, request: if (ACK_REQUEST) CheckSent else CheckRequested }) | _ => ctl },
    check' = CheckOut,
    endedToken' = endedToken, corrected' = corrected, statusRead' = statusRead, newerShown' = newerShown,
    inflight' = inflight, answers' = answers, unchangedServer,
    confirmed' = confirmed, unconfirmedRevoke' = unconfirmedRevoke, revokeAnswered' = revokeAnswered, unavailableAnswered' = unavailableAnswered, publishSent' = publishSent,
    unavailableFromTransient' = unavailableFromTransient, transientLoadFailed' = transientLoadFailed, unchangedCopy, publishesShown' = publishesShown,
  }

  /** The server answers the check, or the request or its answer is lost. */
  action serveCheck = all {
    check == CheckOut,
    nondet lost = BOOLS.oneOf()
    check' = CheckAnswered(if (lost) LoadFailed(FailRetryable) else if (not(hostConfigured) or not(threadLive)) LoadFailed(FailUnavailable) else Loaded(liveToken)),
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
      corrected' = (corrected or (modeOf(ctl) != modeOf(after) and modeOf(after) != Hidden)),
      statusRead' = match a { | Loaded(_) => (statusRead or ctl != after) | _ => statusRead },
      unavailableAnswered' = (unavailableAnswered or (ctl != after and a == LoadFailed(FailUnavailable))),
      endedToken' = endedToken, newerShown' = newerShown, revokeAnswered' = revokeAnswered,
      inflight' = inflight, answers' = answers, unchangedServer,
      confirmed' = confirmed, unconfirmedRevoke' = unconfirmedRevoke, publishSent' = publishSent,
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

  action step = any { mount, firstMount, focus, press, pressOn, issue, dropRequest, serverHandle, receive, copySettles, reportCopy, otherTabPublish, otherTabRevoke, deleteThread, issueCheck, serveCheck, receiveCheck }
  /**
   * A guided search over this page's own request path, added to (never replacing) the runs over step: a revoke or a
   * retried publish needs ten or so specific steps in a row, which the other tab's actions and dropped requests often
   * cut off. A subset of step (the gate checks it), so its traces are traces of the model.
   */
  action requestStep = any { mount, focus, press, issue, serverHandle, receive, copySettles, reportCopy }

  /** Publish, revoke and publish again with the first copy still out: fifteen specific steps, over the presses that move on. */
  action republishStep = any { firstMount, pressOn, issue, serverHandle, receive, copySettles }

  /** Another reader replaces the link this page shows, over the presses that move on. */
  action staleStep = any { firstMount, pressOn, issue, serverHandle, receive, otherTabPublish, otherTabRevoke }

  /** A cached start and its check beside a revoke, over the presses that move on. */
  action checkStep = any { focus, pressOn, issue, serverHandle, receive, issueCheck, serveCheck, receiveCheck }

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
  /** A link this page ended is never shown again, whichever read answers late (tokens are never reused). */
  val endedLinkStaysGone = endedToken != 0 implies linkOf(ctl) != endedToken
  val safety = endedLinkStaysGone and privateWasRead and atMostOneRequest and revokeOnlyAfterConfirm and notPublicAfterRevoke and unavailableShowsNoButton and transientLoadRetries and reportsOnlyPublished and reportNamesShownURL

  // --- reachability witnesses (violated by design) ---
  val neverReported = reports == 0
  /** The publish worked and the copy did not: the page is public and says so. */
  val neverCopyFailed = not(reportedFailure and modeOf(ctl) == ModePublic)
  val neverPublic = modeOf(ctl) != ModePublic
  /** The link the page stopped was replaced meanwhile: the newer one shows up. */
  val neverNewerAfterRevoke = not(newerShown)
  /** The cached status was old: the check put the other buttons there. */
  val neverCorrected = not(corrected)
  val neverRevoked = not(revokeAnswered)
  /** A lost publish, a second press, and the share shown: the retry path. */
  val neverRetriedPublish = not(publishSent >= 2 and modeOf(ctl) == ModePublic)
  /** A transient load failure, a focus, and a button again: the control comes back without a reload. */
  val neverRecoveredLoad = not(transientLoadFailed and modeOf(ctl) != Hidden)
  /** The control hides on a 404 answer (the thread deleted under it), not only on a deployment without a share host. */
  val neverUnavailableAfterAnswer = not(unavailableAnswered and ctl == Unavailable and hostConfigured)
}

module correct {
  import shareControl(ACK_REQUEST = true, CONFIRM_FIRST = true, REVOKED_ENDS = true, UNAVAILABLE_HIDES = true, TRANSIENT_RETRIES = true, COPY_NAMES_URL = true, REREAD_AFTER_REVOKE = true, RECHECK_CACHED = true, CHECK_HAS_OWN_ANSWER = true).*
}

module bugNoIssued {
  import shareControl(ACK_REQUEST = false, CONFIRM_FIRST = true, REVOKED_ENDS = true, UNAVAILABLE_HIDES = true, TRANSIENT_RETRIES = true, COPY_NAMES_URL = true, REREAD_AFTER_REVOKE = true, RECHECK_CACHED = true, CHECK_HAS_OWN_ANSWER = true).*
}

module bugRevokeWithoutConfirm {
  import shareControl(ACK_REQUEST = true, CONFIRM_FIRST = false, REVOKED_ENDS = true, UNAVAILABLE_HIDES = true, TRANSIENT_RETRIES = true, COPY_NAMES_URL = true, REREAD_AFTER_REVOKE = true, RECHECK_CACHED = true, CHECK_HAS_OWN_ANSWER = true).*
}

module bugRevokedStaysPublic {
  import shareControl(ACK_REQUEST = true, CONFIRM_FIRST = true, REVOKED_ENDS = false, UNAVAILABLE_HIDES = true, TRANSIENT_RETRIES = true, COPY_NAMES_URL = true, REREAD_AFTER_REVOKE = true, RECHECK_CACHED = true, CHECK_HAS_OWN_ANSWER = true).*
}

module bugUnavailableRetries {
  import shareControl(ACK_REQUEST = true, CONFIRM_FIRST = true, REVOKED_ENDS = true, UNAVAILABLE_HIDES = false, TRANSIENT_RETRIES = true, COPY_NAMES_URL = true, REREAD_AFTER_REVOKE = true, RECHECK_CACHED = true, CHECK_HAS_OWN_ANSWER = true).*
}

module bugTransientHides {
  import shareControl(ACK_REQUEST = true, CONFIRM_FIRST = true, REVOKED_ENDS = true, UNAVAILABLE_HIDES = true, TRANSIENT_RETRIES = false, COPY_NAMES_URL = true, REREAD_AFTER_REVOKE = true, RECHECK_CACHED = true, CHECK_HAS_OWN_ANSWER = true).*
}

module bugCopyOfAnotherURL {
  import shareControl(ACK_REQUEST = true, CONFIRM_FIRST = true, REVOKED_ENDS = true, UNAVAILABLE_HIDES = true, TRANSIENT_RETRIES = true, COPY_NAMES_URL = false, REREAD_AFTER_REVOKE = true, RECHECK_CACHED = true, CHECK_HAS_OWN_ANSWER = true).*
}

module bugNoRereadAfterRevoke {
  import shareControl(ACK_REQUEST = true, CONFIRM_FIRST = true, REVOKED_ENDS = true, UNAVAILABLE_HIDES = true, TRANSIENT_RETRIES = true, COPY_NAMES_URL = true, REREAD_AFTER_REVOKE = false, RECHECK_CACHED = true, CHECK_HAS_OWN_ANSWER = true).*
}

module bugTrustsCache {
  import shareControl(ACK_REQUEST = true, CONFIRM_FIRST = true, REVOKED_ENDS = true, UNAVAILABLE_HIDES = true, TRANSIENT_RETRIES = true, COPY_NAMES_URL = true, REREAD_AFTER_REVOKE = true, RECHECK_CACHED = false, CHECK_HAS_OWN_ANSWER = true).*
}

module bugLateCheckTaken {
  import shareControl(ACK_REQUEST = true, CONFIRM_FIRST = true, REVOKED_ENDS = true, UNAVAILABLE_HIDES = true, TRANSIENT_RETRIES = true, COPY_NAMES_URL = true, REREAD_AFTER_REVOKE = true, RECHECK_CACHED = true, CHECK_HAS_OWN_ANSWER = false).*
}
