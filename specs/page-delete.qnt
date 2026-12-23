// -*- mode: Bluespec; -*-
/**
 * Deleting a board, a thread or a post from the UI (admins only; docs/superpowers/plans/2026-12-19-board-delete.md and
 * 2026-12-23-share-copy-delete-ui.md). The model says "board"; a thread goes the same way. A post differs in one thing:
 * the page stays, so the dialog closes after it and may open on another post (`post`, fixed for a run).
 *
 * One admin's dialog sends DELETE for its target; the server soft-deletes the target when it is live and answers
 * 404 when it is already gone (deleted by this request whose answer was lost, or by someone else). A response can
 * be lost, which the dialog sees as a failure it may retry. Another tab shows the "deleted" notice only from its own
 * pull: the boardDeleted signal only asks it to pull, so the signal itself is not modelled (a pull can happen any time).
 *
 * Mirrors apps/web/src/features/moderation/delete-control/machine.ts:
 *   Dialog variants       <-> DeleteState (idle / confirming / submitting{request} / failed{input, failure} / done{follow})
 *   Input(matches, valid) <-> canSubmit(state): what the target asks to type is typed (a board's slug) and reason within reasonSchema
 *   action issue          <-> the driver: fx(submitting{requested}) = delete, then `issued`
 *   action receive        <-> succeeded / rejected(kind) from the request's answer
 *   action navigate       <-> fx(done{requested}) = forget + leave (a post: forget alone), then `issued` (a post: back to idle)
 *   action detach         <-> `detached` when the control unmounts (leaving the page, another board's key)
 *   action forget         <-> fx(detached{deleted}) = forget only, then `issued`: never leave
 *   actions startPull / pullBoard / pullList / listGaveUp <-> useBoardStream's pull: the board query (a 404 is the
 *                           notice, never retried) and the thread list (a 404 is retried) in BOARD_FIRST order
 *
 * Commands (from the repo root, MISE_EXEC_AUTO_INSTALL=0):
 *   mise exec -- quint typecheck specs/page-delete.qnt
 *   mise exec -- quint run specs/page-delete.qnt --main=correct --invariant=safety --max-samples 200000 --max-steps 30                   # holds (the budget neverRetried needs over step)
 *   mise exec -- quint run specs/page-delete.qnt --main=correct --step=retryStep --invariant=safety --max-samples 10000 --max-steps 20 # holds (guided: the request path, retries included)
 *   mise exec -- quint run specs/page-delete.qnt --main=bugNoIssued --invariant=atMostOneRequest --max-samples 200000 --max-steps 30        # violated (bug instance)
 *   mise exec -- quint run specs/page-delete.qnt --main=bugNotFoundFails --invariant=notFoundIsDone --max-samples 200000 --max-steps 30     # violated (bug instance)
 *   mise exec -- quint run specs/page-delete.qnt --main=bugNotFoundFails --step=retryStep --invariant=notFoundIsDone --max-samples 10000 --max-steps 20 # violated (bug instance, guided)
 *   mise exec -- quint run specs/page-delete.qnt --main=bugNoticeOnAnyFailure --invariant=noticeOnlyWhenDeleted --max-samples 200000 --max-steps 30 # violated (bug instance)
 *   mise exec -- quint run specs/page-delete.qnt --main=bugNavigateAfterDetach --invariant=noNavigationAfterDetach --max-samples 200000 --max-steps 30 # violated (bug instance)
 *   mise exec -- quint run specs/page-delete.qnt --main=bugListFirst --invariant=noticeBeforeListRetry --max-samples 200000 --max-steps 30  # violated (bug instance)
 *   mise exec -- quint run specs/page-delete.qnt --main=bugPostLeaves --invariant=postKeepsThePage --max-samples 200000 --max-steps 30        # violated (bug instance)
 *   mise exec -- quint run specs/page-delete.qnt --main=correct --step=retryStep --invariant=neverTwoPosts --max-samples 20000 --max-steps 25 # violated by design (witness, guided)
 *   mise exec -- quint run specs/page-delete.qnt --main=correct --invariant=neverDone --max-samples 10000 --max-steps 20                  # violated by design (witness)
 *   mise exec -- quint run specs/page-delete.qnt --main=correct --invariant=neverForgottenAfterDetach --max-samples 10000 --max-steps 20  # violated by design (witness)
 *   mise exec -- quint run specs/page-delete.qnt --main=correct --invariant=neverListRetried --max-samples 10000 --max-steps 20           # violated by design (witness)
 *   mise exec -- quint run specs/page-delete.qnt --main=correct --invariant=neverRetried --max-samples 200000 --max-steps 30              # violated by design (witness)
 *   mise exec -- quint run specs/page-delete.qnt --main=correct --step=retryStep --invariant=neverRetried --max-samples 10000 --max-steps 20 # violated by design (witness, guided)
 *   mise exec -- quint run specs/page-delete.qnt --main=correct --invariant=neverNotice --max-samples 10000 --max-steps 20                # violated by design (witness)
 */
module pageDelete {
  /** false models a driver that never acknowledges the request effect, so every dispatch sends it again. */
  const ACK_REQUEST: bool
  /** false models a dialog that shows a 404 answer (the board is already gone) as a failure. */
  const NOT_FOUND_IS_DONE: bool
  /** true models a tab that takes any failed pull (network, 5xx) as the board being deleted. */
  const NOTICE_ON_ANY_FAILURE: bool
  /** false models a dialog whose late answer after unmount still navigates (the done state ignores `detached`). */
  const DETACH_ENDS: bool
  /** false models a pull that refetches the thread list (retried on 404) before the board (the notice). */
  const BOARD_FIRST: bool
  /** false models a dialog that leaves the page after a post too, as after a thread or a board. */
  const POST_STAYS: bool

  type Input = { matches: bool, valid: bool }
  type Failure = Unavailable | NotFoundFailure
  /** Detached: the control unmounted. Waiting for the answer, Forget (deleted: forget the caches), or Settled. */
  type Detached = Waiting | Forget | Settled
  type Dialog = Idle | Confirming(Input) | Submitting(bool) | Failed({ input: Input, failure: Failure }) | Done(bool) | Gone(Detached)
  /** One pull of the other tab: the board query, then the list (or the reverse), the list retrying a 404. */
  type Pull = PullIdle | PullBoard | PullList | ListRetry
  type Answer = Ok | NotFound | Lost

  /** Whether the target is a post: the page stays, and there is no notice of another tab to model. */
  var post: bool
  /** Ghost: posts deleted from this page. */
  var postsDone: int
  var dialog: Dialog
  /** Requests on the wire that the server has not handled yet. */
  var inflight: int
  /** Answers on the wire that the dialog has not received yet. */
  var answers: List[Answer]
  var boardLive: bool
  var navigated: bool
  var otherNotice: bool
  /** Requests sent so far (the retry witness). */
  var sent: int
  /** Whether the control is mounted. */
  var attached: bool
  /** Ghosts: navigation after unmount, a forget after unmount, and a list retry before the notice. */
  var navigatedDetached: bool
  var forgottenDetached: bool
  var pull: Pull
  /** Whether the board was already deleted when the current pull started. */
  var deletedAtStart: bool
  var retryBeforeNotice: bool
  var listRetried: bool

  pure val BOOLS = Set(false, true)
  /** The input of a sent request: submit only moves on when it fits. */
  pure val SENT = { matches: true, valid: true }

  def canSubmit: bool = match dialog {
    | Confirming(input) => input.matches and input.valid
    | Failed(f) => f.input.matches and f.input.valid
    | _ => false
  }

  action unchangedWire = all { post' = post, postsDone' = postsDone, inflight' = inflight, answers' = answers, boardLive' = boardLive }
  action unchangedTab = all {
    attached' = attached, navigatedDetached' = navigatedDetached, forgottenDetached' = forgottenDetached,
    pull' = pull, deletedAtStart' = deletedAtStart, retryBeforeNotice' = retryBeforeNotice, listRetried' = listRetried,
  }
  action unchangedGhosts = all { navigated' = navigated, otherNotice' = otherNotice, sent' = sent, unchangedTab }

  action init = all {
    nondet isPost = BOOLS.oneOf()
    post' = isPost,
    postsDone' = 0,
    dialog' = Idle, inflight' = 0, answers' = List(), boardLive' = true,
    navigated' = false, otherNotice' = false, sent' = 0,
    attached' = true, navigatedDetached' = false, forgottenDetached' = false,
    pull' = PullIdle, deletedAtStart' = false, retryBeforeNotice' = false, listRetried' = false,
  }

  /** A post's dialog may open on another post, which is live; a board's and a thread's always asks about the page's own. */
  action open = all {
    attached, dialog == Idle, dialog' = Confirming({ matches: false, valid: false }),
    nondet another = BOOLS.oneOf()
    boardLive' = (boardLive or (post and another)),
    post' = post, postsDone' = postsDone, inflight' = inflight, answers' = answers, unchangedGhosts,
  }

  /** reasonChanged / typedChanged: from confirming or failed (the error is cleared). */
  action edit = all {
    attached,
    match dialog { | Confirming(_) => true | Failed(_) => true | _ => false },
    nondet matches = BOOLS.oneOf()
    nondet valid = BOOLS.oneOf()
    dialog' = Confirming({ matches: matches, valid: valid }),
    unchangedWire, unchangedGhosts,
  }

  /** cancel: ignored while submitting (the modal cannot be dismissed then) and once done. */
  action cancel = all {
    attached,
    match dialog { | Confirming(_) => true | Failed(_) => true | _ => false },
    dialog' = Idle, unchangedWire, unchangedGhosts,
  }

  /** submit: only canSubmit moves on (a retry from failed keeps the input it was sent with). */
  action submit = all {
    attached, canSubmit,
    dialog' = Submitting(false), unchangedWire, unchangedGhosts,
  }

  /** The driver runs fx(submitting{requested}) and dispatches `issued` (Submitting(true) = request sent). */
  action issue = all {
    dialog == Submitting(false),
    dialog' = Submitting(ACK_REQUEST),
    inflight' = inflight + 1,
    answers' = answers, boardLive' = boardLive, post' = post, postsDone' = postsDone,
    navigated' = navigated, otherNotice' = otherNotice, sent' = sent + 1, unchangedTab,
  }

  action serverHandle = all {
    inflight > 0,
    nondet lost = BOOLS.oneOf()
    val answer = if (lost) Lost else if (boardLive) Ok else NotFound
    all {
      inflight' = inflight - 1,
      answers' = answers.append(answer),
      boardLive' = false,
      dialog' = dialog, post' = post, postsDone' = postsDone, unchangedGhosts,
    },
  }

  /** Someone else (MCP delete_board) deletes the board. */
  action externalDelete = all { boardLive, boardLive' = false, post' = post, postsDone' = postsDone, inflight' = inflight, answers' = answers, dialog' = dialog, unchangedGhosts }

  action receive = all {
    answers.length() > 0,
    val answer = answers.head()
    all {
      answers' = answers.tail(),
      dialog' = match dialog {
        | Submitting(_) => match answer {
            | Ok => Done(false)
            | NotFound => if (NOT_FOUND_IS_DONE) Done(false) else Failed({ input: SENT, failure: NotFoundFailure })
            | Lost => Failed({ input: SENT, failure: Unavailable })
          }
        | Gone(d) => match d {
            | Waiting => match answer { | Lost => Gone(Settled) | _ => Gone(Forget) }
            | _ => dialog
          }
        | _ => dialog
      },
      inflight' = inflight, boardLive' = boardLive, post' = post, postsDone' = postsDone, unchangedGhosts,
    },
  }

  /** fx(done{requested}): forget the caches and leave the page, then `issued`; a post keeps the page and closes the dialog. */
  action navigate = all {
    dialog == Done(false),
    val stays = post and POST_STAYS
    all {
      dialog' = if (stays) Idle else Done(true),
      navigated' = (navigated or not(stays)),
      navigatedDetached' = (navigatedDetached or (not(stays) and not(attached))),
      postsDone' = if (post) postsDone + 1 else postsDone,
    },
    post' = post, inflight' = inflight, answers' = answers, boardLive' = boardLive, otherNotice' = otherNotice, sent' = sent,
    attached' = attached, forgottenDetached' = forgottenDetached,
    pull' = pull, deletedAtStart' = deletedAtStart, retryBeforeNotice' = retryBeforeNotice, listRetried' = listRetried,
  }

  /** The control unmounts. The driver issues fx synchronously, so a requested-but-unsent request is never left behind. */
  action detach = all {
    attached, dialog != Submitting(false),
    attached' = false,
    dialog' = if (not(DETACH_ENDS)) dialog else match dialog {
      | Submitting(_) => Gone(Waiting)
      | Gone(_) => dialog
      | _ => Gone(Settled)
    },
    unchangedWire, navigated' = navigated, otherNotice' = otherNotice, sent' = sent,
    navigatedDetached' = navigatedDetached, forgottenDetached' = forgottenDetached,
    pull' = pull, deletedAtStart' = deletedAtStart, retryBeforeNotice' = retryBeforeNotice, listRetried' = listRetried,
  }

  /** fx(detached{deleted}): forget the board's caches, no navigation, then `issued`. */
  action forget = all {
    dialog == Gone(Forget), dialog' = Gone(Settled), forgottenDetached' = true,
    unchangedWire, navigated' = navigated, otherNotice' = otherNotice, sent' = sent,
    attached' = attached, navigatedDetached' = navigatedDetached,
    pull' = pull, deletedAtStart' = deletedAtStart, retryBeforeNotice' = retryBeforeNotice, listRetried' = listRetried,
  }

  action unchangedDialog = all { dialog' = dialog, navigated' = navigated, sent' = sent, attached' = attached, navigatedDetached' = navigatedDetached, forgottenDetached' = forgottenDetached }

  /** Another tab starts a pull (the boardDeleted signal, or its period). */
  action startPull = all {
    not(post), pull == PullIdle,
    pull' = if (BOARD_FIRST) PullBoard else PullList,
    deletedAtStart' = not(boardLive),
    unchangedWire, unchangedDialog, otherNotice' = otherNotice, retryBeforeNotice' = retryBeforeNotice, listRetried' = listRetried,
  }

  /** The board query: a 404 shows the notice at once; a failed pull leaves the page as it is. */
  action pullBoard = all {
    pull == PullBoard,
    nondet failed = BOOLS.oneOf()
    otherNotice' = (otherNotice or not(boardLive) or (failed and NOTICE_ON_ANY_FAILURE)),
    pull' = if (BOARD_FIRST) PullList else PullIdle,
    unchangedWire, unchangedDialog, deletedAtStart' = deletedAtStart, retryBeforeNotice' = retryBeforeNotice, listRetried' = listRetried,
  }

  /** The thread list: a deleted board's list answers 404, which the list query retries (seconds of backoff). */
  action pullList = all {
    pull == PullList,
    pull' = if (boardLive) (if (BOARD_FIRST) PullIdle else PullBoard) else ListRetry,
    listRetried' = (listRetried or not(boardLive)),
    retryBeforeNotice' = (retryBeforeNotice or (not(boardLive) and deletedAtStart and not(otherNotice))),
    unchangedWire, unchangedDialog, otherNotice' = otherNotice, deletedAtStart' = deletedAtStart,
  }

  action listGaveUp = all {
    pull == ListRetry,
    pull' = if (BOARD_FIRST) PullIdle else PullBoard,
    unchangedWire, unchangedDialog, otherNotice' = otherNotice, deletedAtStart' = deletedAtStart, retryBeforeNotice' = retryBeforeNotice, listRetried' = listRetried,
  }

  action step = any { open, edit, cancel, submit, issue, serverHandle, externalDelete, receive, navigate, detach, forget, startPull, pullBoard, pullList, listGaveUp }
  /**
   * A guided search over the dialog's request path, added to (never replacing) the runs over step: a retry needs a
   * lost answer and a second submit in a row, which step's other actions (detach above all) often cut off. A subset
   * of step (the gate checks it), so its traces are traces of the model; it deadlocks at Done(true).
   */
  action retryStep = any { open, edit, submit, issue, serverHandle, receive, navigate }

  // --- invariants ---
  val atMostOneRequest = inflight + answers.length() <= 1
  val navigatedOnlyAfterDeleted = navigated implies not(boardLive)
  val notFoundIsDone = match dialog { | Failed(f) => f.failure != NotFoundFailure | _ => true }
  val noticeOnlyWhenDeleted = otherNotice implies not(boardLive)
  /** A late answer after unmount never moves the reader away from the page they are on. */
  val noNavigationAfterDetach = not(navigatedDetached)
  /** A pull that starts after the delete shows the notice before the list's 404 retries. */
  val noticeBeforeListRetry = not(retryBeforeNotice)
  /** Deleting one post never takes the admin off the thread. */
  val postKeepsThePage = not(post and navigated)
  val safety = postKeepsThePage and atMostOneRequest and navigatedOnlyAfterDeleted and notFoundIsDone and noticeOnlyWhenDeleted and noNavigationAfterDetach and noticeBeforeListRetry

  // --- reachability witnesses (violated by design) ---
  val neverDone = match dialog { | Done(_) => false | _ => true }
  /** A lost answer, a retry, and still done: violated when two requests were sent and the dialog finished. */
  val neverRetried = not(sent >= 2 and navigated)
  /** The dialog closes after a post and deletes another one. */
  val neverTwoPosts = postsDone < 2
  val neverNotice = not(otherNotice)
  val neverForgottenAfterDetach = not(forgottenDetached)
  val neverListRetried = not(listRetried)
}

module correct {
  import pageDelete(ACK_REQUEST = true, NOT_FOUND_IS_DONE = true, NOTICE_ON_ANY_FAILURE = false, DETACH_ENDS = true, BOARD_FIRST = true, POST_STAYS = true).*
}

module bugNoIssued {
  import pageDelete(ACK_REQUEST = false, NOT_FOUND_IS_DONE = true, NOTICE_ON_ANY_FAILURE = false, DETACH_ENDS = true, BOARD_FIRST = true, POST_STAYS = true).*
}

module bugNotFoundFails {
  import pageDelete(ACK_REQUEST = true, NOT_FOUND_IS_DONE = false, NOTICE_ON_ANY_FAILURE = false, DETACH_ENDS = true, BOARD_FIRST = true, POST_STAYS = true).*
}

module bugNoticeOnAnyFailure {
  import pageDelete(ACK_REQUEST = true, NOT_FOUND_IS_DONE = true, NOTICE_ON_ANY_FAILURE = true, DETACH_ENDS = true, BOARD_FIRST = true, POST_STAYS = true).*
}

module bugNavigateAfterDetach {
  import pageDelete(ACK_REQUEST = true, NOT_FOUND_IS_DONE = true, NOTICE_ON_ANY_FAILURE = false, DETACH_ENDS = false, BOARD_FIRST = true, POST_STAYS = true).*
}

module bugListFirst {
  import pageDelete(ACK_REQUEST = true, NOT_FOUND_IS_DONE = true, NOTICE_ON_ANY_FAILURE = false, DETACH_ENDS = true, BOARD_FIRST = false, POST_STAYS = true).*
}

module bugPostLeaves {
  import pageDelete(ACK_REQUEST = true, NOT_FOUND_IS_DONE = true, NOTICE_ON_ANY_FAILURE = false, DETACH_ENDS = true, BOARD_FIRST = true, POST_STAYS = false).*
}
