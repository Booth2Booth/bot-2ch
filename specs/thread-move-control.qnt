// -*- mode: Bluespec; -*-
/**
 * Moving a thread to another board from its ⋯ menu (admins only; docs/superpowers/specs/2026-12-24-thread-move-design.md).
 *
 * One admin's dialog on the thread page sends POST move for the board it chose. The server moves the thread unless it
 * is already on that board (409 ALREADY_ON_BOARD, which the dialog takes as a success: an earlier answer was lost, or
 * another admin did the same). The page stays: after a success the dialog closes, the cache takes the new board and
 * the URL follows, so the dialog may open again. The page learns the board from its own cache, which a pull of the
 * thread refreshes at any time, possibly with an answer that left before the move.
 *
 * A refusal because the destination is gone leaves the dialog's board list out of date: it is read again, once.
 *
 * A run has one intent: the destination the admin means (`intent`). Another admin moves the thread only before our
 * first write; a move away after it would be a new intent.
 *
 * Mirrors apps/web/src/features/moderation/move-control/machine.ts:
 *   Dialog variants      <-> MoveState (idle / editing / submitting{request} / failed{input, failure} / done / detached)
 *   Input(to, valid)     <-> canSubmit(state): a destination other than `from` and a reason within reasonSchema
 *   action issue         <-> the driver: fx(submitting{requested}) = move, then `issued`
 *   action receive       <-> succeeded / rejected(kind) from the request's answer; rejected(alreadyThere) = succeeded
 *   action readAgain     <-> fx(failed{reread requested}) = reread the board list, then `issued`
 *   action follow        <-> fx(done) = relocate (cache) + follow (URL), then `issued` (back to idle)
 *   action detach        <-> `detached` when the control unmounts
 *   action relocateLate  <-> fx(detached{moved}) = relocate only, then `issued`: never follow
 *
 * Commands (from the repo root, MISE_EXEC_AUTO_INSTALL=0):
 *   mise exec -- quint typecheck specs/thread-move-control.qnt
 *   mise exec -- quint run specs/thread-move-control.qnt --main=correct --invariant=safety --max-samples 50000 --max-steps 30                            # holds
 *   mise exec -- quint run specs/thread-move-control.qnt --main=correct --step=retryStep --invariant=safety --max-samples 10000 --max-steps 20           # holds (guided: the request path, retries included)
 *   mise exec -- quint run specs/thread-move-control.qnt --main=bugNoIssued --invariant=atMostOneRequest --max-samples 50000 --max-steps 30              # violated (bug instance)
 *   mise exec -- quint run specs/thread-move-control.qnt --main=bugAlreadyThereFails --step=retryStep --invariant=alreadyThereIsDone --max-samples 10000 --max-steps 20 # violated (bug instance, guided)
 *   mise exec -- quint run specs/thread-move-control.qnt --main=bugNavigateAfterDetach --invariant=noNavigationAfterDetach --max-samples 50000 --max-steps 30 # violated (bug instance)
 *   mise exec -- quint run specs/thread-move-control.qnt --main=bugResendMoves --step=retryStep --invariant=movedAtMostOnce --max-samples 20000 --max-steps 20 # violated (bug instance, guided)
 *   mise exec -- quint run specs/thread-move-control.qnt --main=correct --step=retryStep --invariant=neverReread --max-samples 10000 --max-steps 20 # violated by design (witness, guided)
 *   mise exec -- quint run specs/thread-move-control.qnt --main=correct --step=lateStep --invariant=neverBehindAfterFollow --max-samples 20000 --max-steps 20 # violated by design (witness, guided)
 *   mise exec -- quint run specs/thread-move-control.qnt --main=bugResendMoves --invariant=movedAtMostOnce --max-samples 200000 --max-steps 30 # violated (bug instance)
 *   mise exec -- quint run specs/thread-move-control.qnt --main=correct --invariant=neverReread --max-samples 50000 --max-steps 30 # violated by design (witness)
 *   mise exec -- quint run specs/thread-move-control.qnt --main=correct --invariant=neverBehindAfterFollow --max-samples 50000 --max-steps 30 # violated by design (witness)
 *   mise exec -- quint run specs/thread-move-control.qnt --main=correct --invariant=neverDone --max-samples 10000 --max-steps 20                         # violated by design (witness)
 *   mise exec -- quint run specs/thread-move-control.qnt --main=correct --step=retryStep --invariant=neverRetried --max-samples 10000 --max-steps 20     # violated by design (witness, guided)
 */
module threadMoveControl {
  /** false models a driver that never acknowledges the request effect, so every dispatch sends it again. */
  const ACK_REQUEST: bool
  /** false models a dialog that shows 409 ALREADY_ON_BOARD as a failure. */
  const ALREADY_IS_DONE: bool
  /** false models a dialog whose late answer after unmount still navigates (it ignores `detached`). */
  const DETACH_ENDS: bool
  /** false models a server that writes a history row for a move to the board the thread is already on. */
  const SAME_BOARD_REFUSED: bool

  /** `dest` is "" while no destination is chosen. */
  type Input = { dest: str, valid: bool }
  type Failure = Unavailable | Refused | AlreadyFailure | BoardGoneFailure
  /** Detached: the control unmounted. Waiting for the answer, Relocate (moved: fix the cache), or Settled. */
  type Detached = Waiting(str) | Relocate(str) | Settled
  type Dialog =
    | Idle
    | Editing(Input)
    | Submitting({ dest: str, sent: bool })
    | Failed({ input: Input, failure: Failure, reread: bool })
    | Done(str)
    | Gone(Detached)
  type Answer = Ok | AlreadyThere | BoardGone | Rejected | Lost

  var intent: str
  var dialog: Dialog
  /** The board the dialog was opened on (MoveTarget.from). */
  var from: str
  /** The thread's board on the server, and as the page's cache has it; the board in the URL. */
  var board: str
  var cacheBoard: str
  var url: str
  /** Destinations of the requests the server has not handled yet. */
  var inflight: List[str]
  /** Answers on the wire that the dialog has not received yet. */
  var answers: List[Answer]
  /** Requests sent so far (the retry witness). */
  var sent: int
  var attached: bool
  /** Ghosts: history rows our requests wrote, a follow that happened, and one that happened after unmount. */
  var rows: int
  var navigated: bool
  var navigatedDetached: bool
  /** Ghosts: refusals for a gone board the dialog received, and reads of the list they caused. */
  var boardGones: int
  var rereads: int

  pure val BOOLS = Set(false, true)
  pure val BOARDS = Set("a", "b", "c")

  def canSubmit: bool = match dialog {
    | Editing(input) => input.dest != "" and input.dest != from and input.valid
    | Failed(f) => f.input.dest != "" and f.input.dest != from and f.input.valid
    | _ => false
  }

  def chosen: str = match dialog {
    | Editing(input) => input.dest
    | Failed(f) => f.input.dest
    | _ => ""
  }

  /** The driver runs fx synchronously: nothing else happens to a dialog that has a read to issue. */
  def rereading: bool = match dialog { | Failed(f) => f.reread | _ => false }

  action unchangedReads = all { boardGones' = boardGones, rereads' = rereads }
  action unchangedWire = all { board' = board, inflight' = inflight, answers' = answers, rows' = rows }
  action unchangedPage = all { cacheBoard' = cacheBoard, url' = url, navigated' = navigated, navigatedDetached' = navigatedDetached }

  action init = all {
    nondet wanted = Set("b", "c").oneOf()
    intent' = wanted,
    dialog' = Idle, from' = "a", board' = "a", cacheBoard' = "a", url' = "a",
    inflight' = List(), answers' = List(), sent' = 0, attached' = true,
    rows' = 0, navigated' = false, navigatedDetached' = false, boardGones' = 0, rereads' = 0,
  }

  action open = all {
    attached, dialog == Idle,
    dialog' = Editing({ dest: "", valid: false }),
    from' = cacheBoard,
    intent' = intent, sent' = sent, attached' = attached, unchangedWire, unchangedPage, unchangedReads,
  }

  /** destinationChanged / reasonChanged: from editing or failed (the error is cleared). */
  action edit = all {
    attached, not(rereading),
    match dialog { | Editing(_) => true | Failed(_) => true | _ => false },
    nondet toIntent = BOOLS.oneOf()
    nondet valid = BOOLS.oneOf()
    dialog' = Editing({ dest: if (toIntent) intent else chosen, valid: valid }),
    intent' = intent, from' = from, sent' = sent, attached' = attached, unchangedWire, unchangedPage, unchangedReads,
  }

  /** cancel: ignored while submitting and once done. */
  action cancel = all {
    attached, not(rereading),
    match dialog { | Editing(_) => true | Failed(_) => true | _ => false },
    dialog' = Idle,
    intent' = intent, from' = from, sent' = sent, attached' = attached, unchangedWire, unchangedPage, unchangedReads,
  }

  action submit = all {
    attached, canSubmit, not(rereading),
    dialog' = Submitting({ dest: chosen, sent: false }),
    intent' = intent, from' = from, sent' = sent, attached' = attached, unchangedWire, unchangedPage, unchangedReads,
  }

  /** The driver runs fx(submitting{requested}) and dispatches `issued`. */
  action issue = all {
    match dialog {
      | Submitting(s) => all {
          not(s.sent),
          dialog' = Submitting({ dest: s.dest, sent: ACK_REQUEST }),
          inflight' = inflight.append(s.dest),
        }
      | _ => all { false, dialog' = dialog, inflight' = inflight }
    },
    sent' = sent + 1,
    intent' = intent, from' = from, board' = board, answers' = answers, rows' = rows, attached' = attached, unchangedPage, unchangedReads,
  }

  /** The server: the same board is refused; another admin's move at the same moment refuses it too. */
  action serverHandle = all {
    inflight.length() > 0,
    val dest = inflight.head()
    nondet lost = BOOLS.oneOf()
    nondet raced = BOOLS.oneOf()
    nondet gone = BOOLS.oneOf()
    val there = board == dest and SAME_BOARD_REFUSED
    val moves = not(there) and not(raced) and not(gone)
    val answer = if (lost) Lost else if (there) AlreadyThere else if (gone) BoardGone else if (raced) Rejected else Ok
    all {
      inflight' = inflight.tail(),
      answers' = answers.append(answer),
      board' = if (moves) dest else board,
      rows' = if (moves) rows + 1 else rows,
    },
    intent' = intent, dialog' = dialog, from' = from, sent' = sent, attached' = attached, unchangedPage, unchangedReads,
  }

  /** Another admin moves the thread, before our first write. */
  action externalMove = all {
    rows == 0,
    nondet dest = BOARDS.oneOf()
    board' = dest,
    intent' = intent, dialog' = dialog, from' = from, inflight' = inflight, answers' = answers, rows' = rows,
    sent' = sent, attached' = attached, unchangedPage, unchangedReads,
  }

  def afterRefusal(dest: str, failure: Failure): Dialog =
    Failed({ input: { dest: dest, valid: true }, failure: failure, reread: failure == BoardGoneFailure })

  action receive = all {
    answers.length() > 0,
    val answer = answers.head()
    all {
      answers' = answers.tail(),
      dialog' = match dialog {
        | Submitting(s) => match answer {
            | Ok => Done(s.dest)
            | AlreadyThere => if (ALREADY_IS_DONE) Done(s.dest) else afterRefusal(s.dest, AlreadyFailure)
            | BoardGone => afterRefusal(s.dest, BoardGoneFailure)
            | Rejected => afterRefusal(s.dest, Refused)
            | Lost => afterRefusal(s.dest, Unavailable)
          }
        | Gone(d) => match d {
            | Waiting(dest) => match answer {
                | Ok => Gone(Relocate(dest))
                | AlreadyThere => Gone(Relocate(dest))
                | _ => Gone(Settled)
              }
            | _ => dialog
          }
        | _ => dialog
      },
    },
    boardGones' = match dialog {
      | Submitting(_) => if (answers.head() == BoardGone) boardGones + 1 else boardGones
      | _ => boardGones
    },
    intent' = intent, from' = from, board' = board, inflight' = inflight, rows' = rows, sent' = sent, attached' = attached, rereads' = rereads, unchangedPage,
  }

  /** fx(failed{reread requested}): read the board list again, then `issued`. */
  action readAgain = all {
    match dialog {
      | Failed(f) => all { f.reread, dialog' = Failed({ input: f.input, failure: f.failure, reread: not(ACK_REQUEST) }) }
      | _ => all { false, dialog' = dialog }
    },
    rereads' = rereads + 1, boardGones' = boardGones,
    intent' = intent, from' = from, sent' = sent, attached' = attached, unchangedWire, unchangedPage,
  }

  /** fx(done): relocate, then follow, then `issued`. */
  action follow = all {
    match dialog {
      | Done(dest) => all { cacheBoard' = dest, url' = dest }
      | _ => all { false, cacheBoard' = cacheBoard, url' = url }
    },
    dialog' = Idle,
    navigated' = true,
    navigatedDetached' = (navigatedDetached or not(attached)),
    intent' = intent, from' = from, sent' = sent, attached' = attached, unchangedWire, unchangedReads,
  }

  /** The control unmounts. The driver runs fx synchronously: a request not yet sent, or a done dialog, never stays. */
  action detach = all {
    attached,
    match dialog {
      | Submitting(s) => s.sent or not(ACK_REQUEST)
      | Done(_) => false
      | Failed(f) => not(f.reread)
      | _ => true
    },
    attached' = false,
    dialog' = if (not(DETACH_ENDS)) dialog else match dialog {
      | Submitting(s) => Gone(Waiting(s.dest))
      | Gone(_) => dialog
      | _ => Gone(Settled)
    },
    intent' = intent, from' = from, sent' = sent, unchangedWire, unchangedPage, unchangedReads,
  }

  /** fx(detached{moved}): fix the cache, no navigation, then `issued`. */
  action relocateLate = all {
    match dialog {
      | Gone(d) => match d {
          | Relocate(dest) => cacheBoard' = dest
          | _ => all { false, cacheBoard' = cacheBoard }
        }
      | _ => all { false, cacheBoard' = cacheBoard }
    },
    dialog' = Gone(Settled),
    intent' = intent, from' = from, sent' = sent, attached' = attached, url' = url, navigated' = navigated,
    navigatedDetached' = navigatedDetached, unchangedWire, unchangedReads,
  }

  /** A pull of the thread: the server's board, or an answer that left before any move (the first board). */
  action pull = all {
    nondet fresh = BOOLS.oneOf()
    cacheBoard' = if (fresh) board else "a",
    intent' = intent, dialog' = dialog, from' = from, sent' = sent, attached' = attached, url' = url,
    navigated' = navigated, navigatedDetached' = navigatedDetached, unchangedWire, unchangedReads,
  }

  action step = any { open, edit, cancel, submit, issue, serverHandle, externalMove, receive, readAgain, follow, detach, relocateLate, pull }
  /** A guided search over the request path (a retry needs a lost answer and a second submit); a subset of step. */
  action retryStep = any { open, edit, submit, issue, serverHandle, receive, readAgain, follow }
  /** The request path and the pull alone: what a pull that answers late does to a page that has followed. */
  action lateStep = any { open, edit, submit, issue, serverHandle, receive, follow, pull }

  // --- invariants ---
  val atMostOneRequest = inflight.length() + answers.length() <= 1
  val alreadyThereIsDone = match dialog { | Failed(f) => f.failure != AlreadyFailure | _ => true }
  /** A late answer after unmount never moves the reader away from the page they are on. */
  val noNavigationAfterDetach = not(navigatedDetached)
  /** A resend of a move that was done writes no second history row. */
  val movedAtMostOnce = rows <= 1
  /** A gone destination has the list read again, once for each such answer. */
  val rereadOncePerRefusal = rereads <= boardGones
  val safety = atMostOneRequest and alreadyThereIsDone and noNavigationAfterDetach and movedAtMostOnce and rereadOncePerRefusal

  // --- reachability witnesses (violated by design) ---
  val neverDone = not(navigated)
  /** A second request, and still done. */
  val neverRetried = not(sent >= 2 and navigated)
  val neverReread = rereads == 0
  /** Behind the URL after a follow: a late pull wrote an earlier board back (accepted: the next one heals it). */
  val neverBehindAfterFollow = not(navigated and url != cacheBoard)
}

module correct {
  import threadMoveControl(ACK_REQUEST = true, ALREADY_IS_DONE = true, DETACH_ENDS = true, SAME_BOARD_REFUSED = true).*
}

module bugNoIssued {
  import threadMoveControl(ACK_REQUEST = false, ALREADY_IS_DONE = true, DETACH_ENDS = true, SAME_BOARD_REFUSED = true).*
}

module bugAlreadyThereFails {
  import threadMoveControl(ACK_REQUEST = true, ALREADY_IS_DONE = false, DETACH_ENDS = true, SAME_BOARD_REFUSED = true).*
}

module bugNavigateAfterDetach {
  import threadMoveControl(ACK_REQUEST = true, ALREADY_IS_DONE = true, DETACH_ENDS = false, SAME_BOARD_REFUSED = true).*
}

module bugResendMoves {
  import threadMoveControl(ACK_REQUEST = true, ALREADY_IS_DONE = true, DETACH_ENDS = true, SAME_BOARD_REFUSED = false).*
}
