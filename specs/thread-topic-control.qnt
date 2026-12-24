// -*- mode: Bluespec; -*-
/**
 * An admin's topic dialog on a thread page and its one request (docs/superpowers/specs/2026-12-24-current-topic-design.md).
 *
 * The dialog either sets a topic (an ask and a number of days) or ends one (nothing to fill in). The server applies the
 * request or refuses it, and the answer may be lost either way: a lost answer may have been a success, so the topics are
 * read again after it as after a success, also when the control has unmounted meanwhile. A refusal changes nothing.
 * What the server does with two sets on one thread is specs/thread-topic.qnt.
 *
 * Mirrors apps/web/src/features/moderation/topic-control/machine.ts:
 *   Dialog variants      <-> TopicState (idle / editing / submitting{request} / failed{input, failure, reread} / done / detached)
 *   canSubmit            <-> canSubmit(state): an end as it is, a set with an ask ("" stands for one topicAskSchema refuses)
 *   action issue         <-> the driver: fx(submitting{requested}) = request, then `issued`
 *   action receive       <-> succeeded / rejected(failure) from the request's answer; Rejected stands for every failure
 *                            but `unavailable`, which is Lost. end's TOPIC_NOT_FOUND is Ok
 *   action refresh       <-> fx(done | failed{reread requested} | detached{arrived}) = refresh, then `issued`
 *   action detach        <-> `detached` when the control unmounts
 *
 * Commands (from the repo root, MISE_EXEC_AUTO_INSTALL=0):
 *   mise exec -- quint typecheck specs/thread-topic-control.qnt
 *   mise exec -- quint run specs/thread-topic-control.qnt --main=correct --invariant=safety --max-samples 50000 --max-steps 20                              # holds
 *   mise exec -- quint run specs/thread-topic-control.qnt --main=bugNoIssued --invariant=atMostOneRequest --max-samples 10000 --max-steps 20                 # violated (bug instance)
 *   mise exec -- quint run specs/thread-topic-control.qnt --main=bugLateLostSettles --step=leaveStep --invariant=changeIsReread --max-samples 10000 --max-steps 20 # violated (bug instance, guided)
 *   mise exec -- quint run specs/thread-topic-control.qnt --main=bugFailureDropsInput --step=leaveStep --invariant=inputKept --max-samples 10000 --max-steps 20     # violated (bug instance, guided)
 */
module threadTopicControl {
  /** false models a driver that never acknowledges the request effect, so every dispatch sends it again. */
  const ACK_REQUEST: bool
  /** false models a dialog that drops a lost answer arriving after unmount. */
  const LATE_LOST_REFRESHES: bool
  /** false models a failure that opens the form again empty. */
  const FAILURE_KEEPS_INPUT: bool

  type Input = { ask: str, days: int }
  type Failure = Unavailable | Refused
  /** The control unmounted: waiting for the answer, the topics to be read again, or over. */
  type Detached = Waiting | Arrived | Settled
  /** `ends`: the dialog asks whether to end a topic, not what to set. */
  type Dialog =
    | Idle
    | Editing({ ends: bool, input: Input })
    | Submitting({ ends: bool, input: Input, sent: bool })
    | Failed({ ends: bool, input: Input, failure: Failure, reread: bool })
    | Done
    | Gone(Detached)
  type Answer = Ok | Rejected | Lost

  var dialog: Dialog
  /** Requests the server has not handled, and answers the dialog has not received. */
  var inflight: int
  var answers: List[Answer]
  var attached: bool
  /** Ghost: the input of the last submit. */
  var submitted: Input
  /** Ghost: an answer that may have changed the topics arrived, and they were not read since. */
  var stale: bool

  pure val BOOLS = Set(false, true)
  pure val BLANK = { ask: "", days: 3 }

  def canSubmit: bool = match dialog {
    | Editing(e) => e.ends or e.input.ask != ""
    | Failed(f) => f.ends or f.input.ask != ""
    | _ => false
  }

  /** fx(state) has a refresh to run. The driver runs it at once, so nothing else happens to the dialog before. */
  def refreshDue: bool = match dialog {
    | Done => true
    | Failed(f) => f.reread
    | Gone(d) => d == Arrived
    | _ => false
  }

  action unchangedWire = all { inflight' = inflight, answers' = answers }
  action unchangedGhosts = all { submitted' = submitted, stale' = stale }

  action init = all {
    dialog' = Idle, inflight' = 0, answers' = List(), attached' = true, submitted' = BLANK, stale' = false,
  }

  action open = all {
    attached, dialog == Idle,
    nondet ends = BOOLS.oneOf()
    dialog' = Editing({ ends: ends, input: BLANK }),
    attached' = attached, unchangedWire, unchangedGhosts,
  }

  def edited(ends: bool, input: Input): Dialog = Editing({ ends: ends, input: input })

  /** askChanged / daysChanged: from editing or failed (the error is cleared). The end dialog has no field. */
  action edit = all {
    attached, not(refreshDue),
    nondet ask = Set("", "x", "y").oneOf()
    nondet days = Set(1, 3, 7).oneOf()
    all {
      match dialog { | Editing(e) => not(e.ends) | Failed(f) => not(f.ends) | _ => false },
      dialog' = edited(false, { ask: ask, days: days }),
    },
    attached' = attached, unchangedWire, unchangedGhosts,
  }

  action cancel = all {
    attached, not(refreshDue),
    match dialog { | Editing(_) => true | Failed(_) => true | _ => false },
    dialog' = Idle,
    attached' = attached, unchangedWire, unchangedGhosts,
  }

  action submit = all {
    attached, canSubmit, not(refreshDue),
    match dialog {
      | Editing(e) => all { dialog' = Submitting({ ends: e.ends, input: e.input, sent: false }), submitted' = e.input }
      | Failed(f) => all { dialog' = Submitting({ ends: f.ends, input: f.input, sent: false }), submitted' = f.input }
      | _ => all { false, dialog' = dialog, submitted' = submitted }
    },
    attached' = attached, stale' = stale, unchangedWire,
  }

  /** The driver runs fx(submitting{requested}) and dispatches `issued`. */
  action issue = all {
    match dialog {
      | Submitting(s) => all {
          not(s.sent),
          dialog' = Submitting({ ends: s.ends, input: s.input, sent: ACK_REQUEST }),
        }
      | _ => all { false, dialog' = dialog }
    },
    inflight' = inflight + 1,
    answers' = answers, attached' = attached, unchangedGhosts,
  }

  action serverHandle = all {
    inflight > 0,
    nondet answer = Set(Ok, Rejected, Lost).oneOf()
    answers' = answers.append(answer),
    inflight' = inflight - 1,
    dialog' = dialog, attached' = attached, unchangedGhosts,
  }

  def refused(ends: bool, input: Input, failure: Failure): Dialog = Failed({
    ends: ends,
    input: if (FAILURE_KEEPS_INPUT) input else BLANK,
    failure: failure,
    reread: failure == Unavailable,
  })

  def late(answer: Answer): Detached = match answer {
    | Ok => Arrived
    | Lost => if (LATE_LOST_REFRESHES) Arrived else Settled
    | Rejected => Settled
  }

  def mayHaveChanged(answer: Answer): bool = match answer {
    | Ok => true
    | Lost => true
    | Rejected => false
  }

  def lateGone(detached: Detached, answer: Answer): Dialog = match detached {
    | Waiting => Gone(late(answer))
    | Arrived => Gone(Arrived)
    | Settled => Gone(Settled)
  }

  action receive = all {
    answers.length() > 0,
    val answer = answers.head()
    all {
      answers' = answers.tail(),
      dialog' = match dialog {
        | Submitting(s) => match answer {
            | Ok => Done
            | Rejected => refused(s.ends, s.input, Refused)
            | Lost => refused(s.ends, s.input, Unavailable)
          }
        | Gone(d) => lateGone(d, answer)
        | _ => dialog
      },
      stale' = (stale or mayHaveChanged(answer)),
    },
    inflight' = inflight, attached' = attached, submitted' = submitted,
  }

  /** The topics are read again, then `issued`. */
  action refresh = all {
    refreshDue,
    dialog' = match dialog {
      | Done => Idle
      | Failed(f) => Failed({ ends: f.ends, input: f.input, failure: f.failure, reread: false })
      | Gone(_) => Gone(Settled)
      | _ => dialog
    },
    stale' = false,
    attached' = attached, submitted' = submitted, unchangedWire,
  }

  /** The control unmounts. A request not yet sent, or a refresh not yet run, never stays behind (fx runs at once). */
  action detach = all {
    attached, not(refreshDue),
    match dialog { | Submitting(s) => s.sent or not(ACK_REQUEST) | _ => true },
    attached' = false,
    dialog' = match dialog {
      | Submitting(_) => Gone(Waiting)
      | Gone(_) => dialog
      | _ => Gone(Settled)
    },
    unchangedWire, unchangedGhosts,
  }

  action step = any { open, edit, cancel, submit, issue, serverHandle, receive, refresh, detach }
  /** A guided search over the request path and leaving the page; a subset of step. */
  action leaveStep = any { open, edit, submit, issue, serverHandle, receive, refresh, detach }

  // --- invariants ---
  val atMostOneRequest = inflight + answers.length() <= 1
  /** Every answer that may have changed the topics leads to a refresh, also after the page is left. */
  val changeIsReread = stale implies refreshDue
  val inputKept = match dialog { | Failed(f) => f.input == submitted | _ => true }
  val safety = atMostOneRequest and changeIsReread and inputKept
}

module correct {
  import threadTopicControl(ACK_REQUEST = true, LATE_LOST_REFRESHES = true, FAILURE_KEEPS_INPUT = true).*
}

module bugNoIssued {
  import threadTopicControl(ACK_REQUEST = false, LATE_LOST_REFRESHES = true, FAILURE_KEEPS_INPUT = true).*
}

module bugLateLostSettles {
  import threadTopicControl(ACK_REQUEST = true, LATE_LOST_REFRESHES = false, FAILURE_KEEPS_INPUT = true).*
}

module bugFailureDropsInput {
  import threadTopicControl(ACK_REQUEST = true, LATE_LOST_REFRESHES = true, FAILURE_KEEPS_INPUT = false).*
}
