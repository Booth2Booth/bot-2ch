// -*- mode: Bluespec; -*-
/**
 * The login's one-shot listener on 127.0.0.1 (plugins/bot-2ch-memory/scripts/oauth-callback.ts).
 *
 * Any program or page on the machine can reach the port, and only the browser that was sent to the login knows the state.
 * An answer without that state is refused and changes nothing; the first answer with it is taken once its page is out.
 * The timeout set at the start ends the wait whatever came before it.
 *
 *   STRAY_ENDS  <-> false: a wrong or missing state changes nothing; true: it ends the login (bug instance)
 *   phase       <-> ListenerState kind (waiting / answering / closed)
 *   answer      <-> the state's answer: NoAnswer (null, or none yet) / Genuine / Stray / TimedOut
 *   stray       <-> 'strayed'; genuine <-> 'answered'; pageSent <-> 'pageSent'; tick at DEADLINE <-> 'timedOut'; close <-> 'closed'
 *
 * Commands (from the repo root, MISE_EXEC_AUTO_INSTALL=0):
 *   mise exec -- quint typecheck specs/memory-login-callback.qnt
 *   mise exec -- quint run specs/memory-login-callback.qnt --main=loginCallbackCorrect --invariant=safety --max-samples 10000 --max-steps 20       # holds
 *   mise exec -- quint run specs/memory-login-callback.qnt --main=loginCallbackStrayEnds --invariant=noStrayAnswer --max-samples 10000 --max-steps 20 # violated (bug instance)
 *   mise exec -- quint run specs/memory-login-callback.qnt --main=loginCallbackCorrect --invariant=neverGenuineAfterStray --max-samples 10000 --max-steps 20 # violated by design (witness)
 */
module memoryLoginCallback {
  const STRAY_ENDS: bool

  pure val DEADLINE = 5

  type Phase = Waiting | Answering | Closed
  type Answer = NoAnswer | Genuine | Stray | TimedOut

  var phase: Phase
  var answer: Answer
  var clock: int
  var strays: int
  // The clock when a genuine answer first came; -1 for never.
  var genuineAt: int
  var cancelled: bool

  action init = all {
    phase' = Waiting,
    answer' = NoAnswer,
    clock' = 0,
    strays' = 0,
    genuineAt' = -1,
    cancelled' = false,
  }

  action stray = all {
    strays < 3,
    strays' = strays + 1,
    if (STRAY_ENDS and phase == Waiting) all {
      phase' = Closed,
      answer' = Stray,
    } else all {
      phase' = phase,
      answer' = answer,
    },
    clock' = clock,
    genuineAt' = genuineAt,
    cancelled' = cancelled,
  }

  action genuine = all {
    phase == Waiting,
    phase' = Answering,
    answer' = Genuine,
    genuineAt' = clock,
    clock' = clock,
    strays' = strays,
    cancelled' = cancelled,
  }

  action pageSent = all {
    phase == Answering,
    phase' = Closed,
    answer' = answer,
    clock' = clock,
    strays' = strays,
    genuineAt' = genuineAt,
    cancelled' = cancelled,
  }

  // The timer is set once and no request resets it: at DEADLINE a waiting listener times out, an answering one keeps its answer.
  action tick = all {
    clock < DEADLINE,
    clock' = clock + 1,
    if (clock + 1 == DEADLINE) all {
      phase' = Closed,
      answer' = if (phase == Waiting) TimedOut else answer,
    } else all {
      phase' = phase,
      answer' = answer,
    },
    strays' = strays,
    genuineAt' = genuineAt,
    cancelled' = cancelled,
  }

  action close = all {
    phase != Closed,
    phase' = Closed,
    answer' = answer,
    cancelled' = true,
    clock' = clock,
    strays' = strays,
    genuineAt' = genuineAt,
  }

  action step = any { stray, genuine, pageSent, tick, close }

  val noStrayAnswer = answer != Stray
  val genuineKept = genuineAt >= 0 implies answer == Genuine
  val endsByDeadline = clock == DEADLINE implies phase == Closed
  val closedForAReason = phase == Closed implies (cancelled or answer != NoAnswer)

  val safety = all { noStrayAnswer, genuineKept, endsByDeadline, closedForAReason }

  val neverGenuineAfterStray = not(strays > 0 and phase == Closed and answer == Genuine)
}

module loginCallbackCorrect {
  import memoryLoginCallback(STRAY_ENDS = false).*
}

module loginCallbackStrayEnds {
  import memoryLoginCallback(STRAY_ENDS = true).*
}
