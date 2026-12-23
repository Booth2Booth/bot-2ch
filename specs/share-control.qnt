// -*- mode: Bluespec; -*-
/**
 * The thread header's public link control (docs/superpowers/plans/2026-12-21-public-share.md §D).
 *
 * The route loader reads GET /api/threads/:id/share for the server HTML, and the control starts from that answer
 * (Private / Public). When the loader could not read it, the page reads it once after hydration (again when the window
 * regains focus after a transient failure of that read). It then offers 外部に公開 (POST, answers the live share
 * when there is one) or 公開URLをコピー / 公開をやめる (DELETE behind a confirm dialog, a no-op when already revoked).
 * One request is out at a time. A request can be lost before the server or its answer lost after it, which the control
 * sees as a failure it may retry; the server's idempotency makes the retry safe. Another tab can publish or revoke, and
 * the thread can be deleted, at any time; the share host may be missing for the whole deployment (503).
 *
 * Mirrors apps/web/src/features/thread/share-control/machine.ts (and run.ts's failureOf):
 *   Ctl variants             <-> ShareControlState (idle / loading{request} / unavailable / private / publishing{request}
 *                                / public{url} / confirming{url} / revoking{url, request} / failed{retry} / unknown); bool = request sent
 *   init                     <-> index.tsx startOf: Idle, or shareControlFrom(the loader's answer)
 *   action mount             <-> `mounted` (StrictMode may dispatch it twice)
 *   action focus             <-> `focused` (the window regains focus; index.tsx listens to it)
 *   action press             <-> `pressed{button}` for any button in any state (double presses included)
 *   action issue             <-> the driver: fx(state) while `requested`, then `issued`
 *   actions dropRequest / serverHandle / receive <-> the request on the wire, the server's answer, `answered{answer}`
 *   actions otherTabPublish / otherTabRevoke / deleteThread <-> what happens to the share outside this page
 *   def modeOf               <-> index.tsx modeOf: Hidden (nothing), ModePrivate (外部に公開), ModePublic (■公開中 + buttons)
 *
 * Commands (from the repo root, MISE_EXEC_AUTO_INSTALL=0):
 *   mise exec -- quint typecheck specs/share-control.qnt
 *   mise exec -- quint run specs/share-control.qnt --main=correct --invariant=safety --max-samples 2000000 --max-steps 40                  # holds (the budget neverRetriedPublish needs over step)
 *   mise exec -- quint run specs/share-control.qnt --main=correct --step=requestStep --invariant=safety --max-samples 50000 --max-steps 30 # holds (guided: this page's requests, retries included)
 *   mise exec -- quint run specs/share-control.qnt --main=bugNoIssued --invariant=atMostOneRequest --max-samples 50000 --max-steps 30      # violated (bug instance)
 *   mise exec -- quint run specs/share-control.qnt --main=bugRevokeWithoutConfirm --invariant=revokeOnlyAfterConfirm --max-samples 50000 --max-steps 30 # violated (bug instance)
 *   mise exec -- quint run specs/share-control.qnt --main=bugRevokedStaysPublic --invariant=notPublicAfterRevoke --max-samples 500000 --max-steps 40 # violated (bug instance)
 *   mise exec -- quint run specs/share-control.qnt --main=bugRevokedStaysPublic --step=requestStep --invariant=notPublicAfterRevoke --max-samples 20000 --max-steps 30 # violated (bug instance, guided)
 *   mise exec -- quint run specs/share-control.qnt --main=bugUnavailableRetries --invariant=unavailableShowsNoButton --max-samples 50000 --max-steps 30 # violated (bug instance)
 *   mise exec -- quint run specs/share-control.qnt --main=bugTransientHides --invariant=transientLoadRetries --max-samples 50000 --max-steps 30 # violated (bug instance)
 *   mise exec -- quint run specs/share-control.qnt --main=correct --invariant=neverRecoveredLoad --max-samples 200000 --max-steps 30        # violated by design (witness)
 *   mise exec -- quint run specs/share-control.qnt --main=correct --invariant=neverPublic --max-samples 10000 --max-steps 20                # violated by design (witness)
 *   mise exec -- quint run specs/share-control.qnt --main=correct --invariant=neverRevoked --max-samples 500000 --max-steps 40              # violated by design (witness)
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

  type Retry = RetryPublish | RetryRevoke(int)
  /** url = the share token the page shows; the bool of a request state = the request was sent (`issued`). */
  type Ctl =
    | Idle
    | Loading(bool)
    | Unavailable
    | Private
    | Publishing(bool)
    | Public(int)
    | Confirming(int)
    | Revoking({ url: int, sent: bool })
    | Failed(Retry)
    | Unknown
  type Button = PublishButton | RevokeButton | ConfirmButton | CancelButton
  type Failure = FailUnavailable | FailRetryable
  /** Loaded(0) = no live share. */
  type Answer = Loaded(int) | LoadFailed(Failure) | Published(int) | Revoked | Rejected(Failure)
  type Req = LoadReq | PublishReq | RevokeReq
  type Mode = Hidden | ModePrivate | ModePublic

  var ctl: Ctl
  /** Requests on the wire the server has not handled; answers on the wire the page has not received. */
  var inflight: List[Req]
  var answers: List[Answer]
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

  pure val BOOLS = Set(false, true)
  pure val BUTTONS = Set(PublishButton, RevokeButton, ConfirmButton, CancelButton)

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
    | Failed(r) => match r { | RetryPublish => ModePrivate | RetryRevoke(_) => ModePublic }
  }

  /** privatePress / publicPress / confirmPress of machine.ts. */
  pure def pressed(c: Ctl, b: Button): Ctl = match c {
    | Private => if (b == PublishButton) Publishing(false) else c
    | Public(url) => if (b == RevokeButton) (if (CONFIRM_FIRST) Confirming(url) else Revoking({ url: url, sent: false })) else c
    | Confirming(url) => if (b == ConfirmButton) Revoking({ url: url, sent: false }) else if (b == CancelButton) Public(url) else c
    | Failed(r) => match r {
        | RetryPublish => if (b == PublishButton) Publishing(false) else c
        | RetryRevoke(url) => if (b == ConfirmButton) Revoking({ url: url, sent: false }) else if (b == CancelButton) Public(url) else c
      }
    | _ => c
  }

  /** A transient load failure leaves the status unknown (hidden, read again on focus); 503 / 404 hides for good. */
  pure def loadFailedTo(f: Failure): Ctl = if (f == FailUnavailable or not(TRANSIENT_RETRIES)) Unavailable else Unknown

  pure def rejectedTo(f: Failure, r: Retry): Ctl = if (f == FailUnavailable and UNAVAILABLE_HIDES) Unavailable else Failed(r)

  /** loadAnswer / publishAnswer / revokeAnswer of machine.ts; any other state ignores an answer. */
  pure def answered(c: Ctl, a: Answer): Ctl = match c {
    | Loading(_) => match a { | Loaded(t) => if (t == 0) Private else Public(t) | LoadFailed(f) => loadFailedTo(f) | _ => c }
    | Publishing(_) => match a { | Published(t) => Public(t) | Rejected(f) => rejectedTo(f, RetryPublish) | _ => c }
    | Revoking(r) => match a { | Revoked => if (REVOKED_ENDS) Private else Failed(RetryRevoke(r.url)) | Rejected(f) => rejectedTo(f, RetryRevoke(r.url)) | _ => c }
    | _ => c
  }

  /** The effect fx(state) produces while `requested`. */
  pure def requestOf(c: Ctl): List[Req] = match c {
    | Loading(sent) => if (sent) List() else List(LoadReq)
    | Publishing(sent) => if (sent) List() else List(PublishReq)
    | Revoking(r) => if (r.sent) List() else List(RevokeReq)
    | _ => List()
  }

  pure def acknowledged(c: Ctl): Ctl = match c {
    | Loading(_) => Loading(ACK_REQUEST)
    | Publishing(_) => Publishing(ACK_REQUEST)
    | Revoking(r) => Revoking({ ...r, sent: ACK_REQUEST })
    | _ => c
  }

  /** What the page gets when the request or its answer is lost (run.ts: a network failure is retryable). */
  pure def lostAnswer(r: Req): Answer = match r { | LoadReq => LoadFailed(FailRetryable) | PublishReq => Rejected(FailRetryable) | RevokeReq => Rejected(FailRetryable) }

  action unchangedServer = all { hostConfigured' = hostConfigured, liveToken' = liveToken, nextToken' = nextToken, threadLive' = threadLive }
  action unchangedGhosts = all {
    confirmed' = confirmed, unconfirmedRevoke' = unconfirmedRevoke, revokeAnswered' = revokeAnswered,
    unavailableAnswered' = unavailableAnswered, publishSent' = publishSent,
    unavailableFromTransient' = unavailableFromTransient, transientLoadFailed' = transientLoadFailed,
  }

  action init = all {
    inflight' = List(), answers' = List(),
    nondet host = BOOLS.oneOf()
    nondet shared = BOOLS.oneOf()
    nondet loaderRead = BOOLS.oneOf()
    all {
      hostConfigured' = host,
      liveToken' = if (shared) 1 else 0,
      ctl' = if (loaderRead and host) (if (shared) Public(1) else Private) else Idle,
    },
    nextToken' = 2, threadLive' = true,
    confirmed' = false, unconfirmedRevoke' = false, revokeAnswered' = false, unavailableAnswered' = false, publishSent' = 0,
    unavailableFromTransient' = false, transientLoadFailed' = false,
  }

  /** `mounted`: only idle moves (a second one from StrictMode is ignored). */
  action mount = all {
    ctl' = if (ctl == Idle) Loading(false) else ctl,
    inflight' = inflight, answers' = answers, unchangedServer, unchangedGhosts,
  }

  /** `focused`: only unknown moves (the status read failed transiently), to read it again. */
  action focus = all {
    ctl' = if (ctl == Unknown) Loading(false) else ctl,
    inflight' = inflight, answers' = answers, unchangedServer, unchangedGhosts,
  }

  action press = {
    nondet b = BUTTONS.oneOf()
    val after = pressed(ctl, b)
    all {
      ctl' = after,
      confirmed' = match after { | Revoking(_) => ((ctl != after and b == ConfirmButton) or confirmed) | _ => confirmed },
      inflight' = inflight, answers' = answers, unchangedServer,
      unconfirmedRevoke' = unconfirmedRevoke, revokeAnswered' = revokeAnswered, unavailableAnswered' = unavailableAnswered, publishSent' = publishSent,
      unavailableFromTransient' = unavailableFromTransient, transientLoadFailed' = transientLoadFailed,
    }
  }

  action issue = all {
    requestOf(ctl).length() > 0,
    val req = requestOf(ctl).head()
    all {
      inflight' = inflight.append(req),
      ctl' = acknowledged(ctl),
      confirmed' = if (req == RevokeReq) false else confirmed,
      unconfirmedRevoke' = (unconfirmedRevoke or (req == RevokeReq and not(confirmed))),
      publishSent' = if (req == PublishReq) publishSent + 1 else publishSent,
      answers' = answers, unchangedServer, revokeAnswered' = revokeAnswered, unavailableAnswered' = unavailableAnswered,
      unavailableFromTransient' = unavailableFromTransient, transientLoadFailed' = transientLoadFailed,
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
      | RevokeReq => if (gone) Rejected(FailUnavailable) else Revoked
    }
    all {
      inflight' = inflight.tail(),
      answers' = answers.append(if (lost) lostAnswer(req) else answer),
      liveToken' = if (gone) liveToken else match req { | LoadReq => liveToken | PublishReq => publishedToken | RevokeReq => 0 },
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
    }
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

  action step = any { mount, focus, press, issue, dropRequest, serverHandle, receive, otherTabPublish, otherTabRevoke, deleteThread }
  /**
   * A guided search over this page's own request path, added to (never replacing) the runs over step: a revoke or a
   * retried publish needs ten or so specific steps in a row, which the other tab's actions and dropped requests often
   * cut off. A subset of step (the gate checks it), so its traces are traces of the model.
   */
  action requestStep = any { mount, focus, press, issue, serverHandle, receive }

  // --- invariants ---
  /** One request out at a time (so at most one per kind): sent and not answered, or answered and not received. */
  val atMostOneRequest = inflight.length() + answers.length() <= 1
  /** 公開をやめる only sends the revoke after the dialog's confirm (a retry needs another confirm). */
  val revokeOnlyAfterConfirm = not(unconfirmedRevoke)
  /** Once the page received `revoked`, it does not say 公開中 until it reads a share again. */
  val notPublicAfterRevoke = revokeAnswered implies modeOf(ctl) != ModePublic
  /** No share host or a gone thread: no button, ever after. */
  val unavailableShowsNoButton = (ctl == Unavailable implies modeOf(ctl) == Hidden) and (unavailableAnswered implies modeOf(ctl) == Hidden)
  /** A transient failure of the status read never hides the control for good (it reads again on focus). */
  val transientLoadRetries = not(unavailableFromTransient)
  val safety = atMostOneRequest and revokeOnlyAfterConfirm and notPublicAfterRevoke and unavailableShowsNoButton and transientLoadRetries

  // --- reachability witnesses (violated by design) ---
  val neverPublic = modeOf(ctl) != ModePublic
  val neverRevoked = not(revokeAnswered)
  /** A lost publish, a second press, and the share shown: the retry path. */
  val neverRetriedPublish = not(publishSent >= 2 and modeOf(ctl) == ModePublic)
  /** A transient load failure, a focus, and a button again: the control comes back without a reload. */
  val neverRecoveredLoad = not(transientLoadFailed and modeOf(ctl) != Hidden)
  /** The control hides on a 404 answer (the thread deleted under it), not only on a deployment without a share host. */
  val neverUnavailableAfterAnswer = not(unavailableAnswered and ctl == Unavailable and hostConfigured)
}

module correct {
  import shareControl(ACK_REQUEST = true, CONFIRM_FIRST = true, REVOKED_ENDS = true, UNAVAILABLE_HIDES = true, TRANSIENT_RETRIES = true).*
}

module bugNoIssued {
  import shareControl(ACK_REQUEST = false, CONFIRM_FIRST = true, REVOKED_ENDS = true, UNAVAILABLE_HIDES = true, TRANSIENT_RETRIES = true).*
}

module bugRevokeWithoutConfirm {
  import shareControl(ACK_REQUEST = true, CONFIRM_FIRST = false, REVOKED_ENDS = true, UNAVAILABLE_HIDES = true, TRANSIENT_RETRIES = true).*
}

module bugRevokedStaysPublic {
  import shareControl(ACK_REQUEST = true, CONFIRM_FIRST = true, REVOKED_ENDS = false, UNAVAILABLE_HIDES = true, TRANSIENT_RETRIES = true).*
}

module bugUnavailableRetries {
  import shareControl(ACK_REQUEST = true, CONFIRM_FIRST = true, REVOKED_ENDS = true, UNAVAILABLE_HIDES = false, TRANSIENT_RETRIES = true).*
}

module bugTransientHides {
  import shareControl(ACK_REQUEST = true, CONFIRM_FIRST = true, REVOKED_ENDS = true, UNAVAILABLE_HIDES = true, TRANSIENT_RETRIES = false).*
}
