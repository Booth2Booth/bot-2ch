// -*- mode: Bluespec; -*-
/**
 * The mod's flush scheduler (plugins/bot-2ch-memory/scripts/mod-flush.ts).
 *
 * Claude Code runs the mod in its own process, so one module instance holds the flush: turn.complete asks for one
 * after every main-loop turn, and a turn can end while the previous flush still runs (a short turn, a slow board).
 * The scheduler runs one flush at a time; a request that comes in while one runs is queued (the latest wins: it
 * names the session that spooled last), and starts when the running one has written its last-flush record.
 * A queued request must never be dropped, or the turn it spooled waits until some later turn asks again.
 *
 *   QUEUE_WHILE_BUSY  <-> true: a request during a run is queued; false: it is dropped (bug instance)
 *   phase             <-> ModFlushState kind (idle / gating / flushing / logging)
 *   queued            <-> the state's queued request (none / the latest request)
 *   running           <-> the state's work ('due' false / 'running' true): the driver starts a busy state's effect once,
 *                         then 'started' marks it running, so a request queued meanwhile starts no second one
 *   request           <-> the 'requested' event; start <-> 'started'; gate / flush / log <-> 'gated' / 'flushed' / 'logged'
 *   launches          <-> how many effects the driver started for the current phase (fx answers one only while due)
 *   requested/started <-> the numbers of the latest request and of the latest request a run started for
 *
 * Commands (from the repo root, MISE_EXEC_AUTO_INSTALL=0):
 *   mise exec -- quint typecheck specs/memory-mod-flush.qnt
 *   mise exec -- quint run specs/memory-mod-flush.qnt --main=modFlushCorrect --invariant=safety --max-samples 10000 --max-steps 20   # holds
 *   mise exec -- quint run specs/memory-mod-flush.qnt --main=modFlushDrop --invariant=noLostRequest --max-samples 10000 --max-steps 20 # violated (bug instance)
 *   mise exec -- quint run specs/memory-mod-flush.qnt --main=modFlushCorrect --invariant=neverQueued --max-samples 10000 --max-steps 20 # violated by design (witness)
 */
module memoryModFlush {
  const QUEUE_WHILE_BUSY: bool

  pure val MAX_REQUESTS = 6

  type Phase = Idle | Gating | Flushing | Logging

  var phase: Phase
  // 0 is no request; a queued request is named by its number.
  var queued: int
  var requested: int
  var started: int
  var running: bool
  var launches: int

  action init = all {
    phase' = Idle,
    queued' = 0,
    requested' = 0,
    started' = 0,
    running' = false,
    launches' = 0,
  }

  pure def isBusy(p: Phase): bool = p != Idle

  // transition(state, requested): idle starts a run; a busy one queues the request (or drops it in the bug), its work as it was.
  action request = all {
    requested < MAX_REQUESTS,
    requested' = requested + 1,
    if (isBusy(phase)) all {
      phase' = phase,
      queued' = if (QUEUE_WHILE_BUSY) requested + 1 else queued,
      started' = started,
      running' = running,
      launches' = launches,
    } else all {
      phase' = Gating,
      queued' = queued,
      started' = requested + 1,
      running' = false,
      launches' = 0,
    },
  }

  // started: the driver ran fx's effect for a due busy state, which is now running.
  action start = all {
    isBusy(phase),
    not(running),
    running' = true,
    launches' = launches + 1,
    phase' = phase,
    queued' = queued,
    requested' = requested,
    started' = started,
  }

  // gated: a recorded gate flushes; any other gate goes straight to its record.
  action gate = all {
    phase == Gating,
    running,
    nondet recorded = Set(true, false).oneOf()
    phase' = if (recorded) Flushing else Logging,
    queued' = queued,
    requested' = requested,
    started' = started,
    running' = false,
    launches' = 0,
  }

  action flush = all {
    phase == Flushing,
    running,
    phase' = Logging,
    queued' = queued,
    requested' = requested,
    started' = started,
    running' = false,
    launches' = 0,
  }

  // logged: the queued request starts the next run, else the scheduler is idle.
  action log = all {
    phase == Logging,
    running,
    running' = false,
    launches' = 0,
    if (queued > 0) all {
      phase' = Gating,
      started' = queued,
    } else all {
      phase' = Idle,
      started' = started,
    },
    queued' = 0,
    requested' = requested,
  }

  action step = any { request, start, gate, flush, log }

  /** Once the scheduler is idle, a run has started for the latest request: none was lost. */
  val noLostRequest = phase == Idle implies started == requested

  /** Only a busy scheduler queues, and only a request newer than the run it waits behind. */
  val queueOnlyWhileBusy = queued > 0 implies (isBusy(phase) and queued > started)

  /** Each phase's effect starts at most once, however many requests come in while it runs. */
  val oneEffectPerPhase = launches <= 1

  val safety = noLostRequest and queueOnlyWhileBusy and oneEffectPerPhase

  /** Witness: some trace queues a request behind a running flush. */
  val neverQueued = queued == 0
}

module modFlushCorrect {
  import memoryModFlush(QUEUE_WHILE_BUSY = true).*
}

module modFlushDrop {
  import memoryModFlush(QUEUE_WHILE_BUSY = false).*
}
