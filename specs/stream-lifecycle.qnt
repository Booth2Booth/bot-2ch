// -*- mode: Bluespec; -*-
/**
 * The stream automaton's own timers and lifecycle (packages/domain/src/thread-stream.ts), beside the catch-up
 * in realtime-catchup.qnt. That spec abstracts the heartbeat as `halfOpenCloses` (the client finally drops a
 * socket the room lost); this one models how the drop is decided, plus the other state the driver used to hold
 * outside the automaton: the periodic tick, the StrictMode teardown, the board frames that arrive while the
 * list is refetched, and the re-read of a deleted post.
 *
 * Every timer the automaton asks for carries a sequence number (and the heartbeat its socket). The driver never
 * cancels a timer for correctness: a stale one fires late and the transition ignores it. A frame or signal while a
 * timer runs is only recorded (framed / delay) and the timer re-arms when it fires, so pending timers stay bounded
 * however many messages come.
 *
 *   module heartbeat   <-> StreamPhase open{socket, heartbeat: quiet{framed}|pinging{seq}}; events frame / heartbeatDue
 *   module ticker      <-> StreamState.ticker {seq, delay}; events signaled / framed / postDeleted (postpone) and tick
 *   module life        <-> StreamState.life running | terminating | terminated; terminateRequested /
 *                          terminateCancelled{visibility} / teardownDue (a microtask), runInPage's order
 *                          (hidden, cancelTerminate, start) and the tab's visibility
 *   module boardFrames <-> StreamPull inflight{since}, StreamState.frames; events framed / pulled
 *   module reread      <-> StreamState.rereads {retries, step, followUp}; events postDeleted / reread (200 or 404: the
 *                          read answered) / rereadFailed / rereadRetry
 *
 * Commands (from the repo root, MISE_EXEC_AUTO_INSTALL=0):
 *   mise exec -- quint typecheck specs/stream-lifecycle.qnt
 *   mise exec -- quint run specs/stream-lifecycle.qnt --main=heartbeatCorrect --invariant=safety --max-samples 10000 --max-steps 30        # holds
 *   mise exec -- quint run specs/stream-lifecycle.qnt --main=heartbeatBugNoSeq --invariant=noDropByStaleTimer --max-samples 10000 --max-steps 30 # violated (bug instance)
 *   mise exec -- quint run specs/stream-lifecycle.qnt --main=heartbeatBugTimerPerFrame --invariant=boundedTimers --max-samples 10000 --max-steps 30 # violated (bug instance)
 *   mise exec -- quint run specs/stream-lifecycle.qnt --main=heartbeatCorrect --invariant=neverDropped --max-samples 10000 --max-steps 30  # violated by design (witness)
 *   mise exec -- quint run specs/stream-lifecycle.qnt --main=heartbeatCorrect --invariant=neverRearmed --max-samples 10000 --max-steps 30  # violated by design (witness)
 *   mise exec -- quint run specs/stream-lifecycle.qnt --main=tickerCorrect --invariant=safety --max-samples 10000 --max-steps 30           # holds
 *   mise exec -- quint run specs/stream-lifecycle.qnt --main=tickerBugTimerPerSignal --invariant=boundedTimers --max-samples 10000 --max-steps 30 # violated (bug instance)
 *   mise exec -- quint run specs/stream-lifecycle.qnt --main=tickerBugNoLimit --invariant=pullsWithinTwoTicks --max-samples 10000 --max-steps 30 # violated (bug instance)
 *   mise exec -- quint run specs/stream-lifecycle.qnt --main=tickerCorrect --invariant=neverPulled --max-samples 10000 --max-steps 30      # violated by design (witness)
 *   mise exec -- quint run specs/stream-lifecycle.qnt --main=tickerCorrect --invariant=neverPostponed --max-samples 10000 --max-steps 30   # violated by design (witness)
 *   mise exec -- quint run specs/stream-lifecycle.qnt --main=lifeCorrect --invariant=safety --max-samples 10000 --max-steps 30             # holds
 *   mise exec -- quint run specs/stream-lifecycle.qnt --main=lifeBugTeardownIgnoresCancel --invariant=mountedIsLive --max-samples 10000 --max-steps 30 # violated (bug instance)
 *   mise exec -- quint run specs/stream-lifecycle.qnt --main=lifeBugStartDials --invariant=noRedial --max-samples 10000 --max-steps 30     # violated (bug instance)
 *   mise exec -- quint run specs/stream-lifecycle.qnt --main=lifeBugCancelBeforeHidden --invariant=hiddenNeverDials --max-samples 10000 --max-steps 30 # violated (bug instance)
 *   mise exec -- quint run specs/stream-lifecycle.qnt --main=lifeCorrect --invariant=neverRestarted --max-samples 10000 --max-steps 30     # violated by design (witness)
 *   mise exec -- quint run specs/stream-lifecycle.qnt --main=framesCorrect --invariant=safety --max-samples 10000 --max-steps 30           # holds
 *   mise exec -- quint run specs/stream-lifecycle.qnt --main=framesBugNoReapply --invariant=viewCoversDelivered --max-samples 10000 --max-steps 30 # violated (bug instance)
 *   mise exec -- quint run specs/stream-lifecycle.qnt --main=rereadCorrect --invariant=safety --max-samples 10000 --max-steps 30           # holds
 *   mise exec -- quint run specs/stream-lifecycle.qnt --main=rereadBugForgetOnFail --invariant=heardIsShownWhenSettled --max-samples 10000 --max-steps 30 # violated (bug instance)
 *   mise exec -- quint run specs/stream-lifecycle.qnt --main=rereadCorrect --invariant=alwaysShowsLatest --max-samples 10000 --max-steps 30 # violated by design (a dropped signal is not recovered until a reload)
 *   mise exec -- quint run specs/stream-lifecycle.qnt --main=rereadBugRetryGone --invariant=noEntryAfterGone --max-samples 10000 --max-steps 30 # violated (bug instance)
 *   mise exec -- quint run specs/stream-lifecycle.qnt --main=rereadBugGiveUpAtCap --invariant=heardIsShownWhenSettled --max-samples 10000 --max-steps 30 # violated (bug instance)
 *   mise exec -- quint run specs/stream-lifecycle.qnt --main=rereadBugNoFollowUp --invariant=heardIsShownWhenSettled --max-samples 10000 --max-steps 30 # violated (bug instance)
 *   mise exec -- quint run specs/stream-lifecycle.qnt --main=rereadCorrect --invariant=neverGaveUpOnGone --max-samples 10000 --max-steps 30 # violated by design (witness)
 *   mise exec -- quint run specs/stream-lifecycle.qnt --main=rereadCorrect --invariant=neverRetriedPastCap --max-samples 10000 --max-steps 30 # violated by design (witness)
 *   mise exec -- quint run specs/stream-lifecycle.qnt --main=rereadCorrect --invariant=neverFollowedUp --max-samples 10000 --max-steps 30 # violated by design (witness)
 */
module heartbeat {
  /** false models a transition that takes any heartbeat timer as the current one. */
  const CHECK_SEQ: bool
  /** true models asking for a new idle timer on every frame (one more pending timer per socket message). */
  const REARM_ON_FRAME: bool

  pure val MAX_SEQ = 8
  pure val MAX_FRAMES = 6

  /** Quiet(seq, framed): framed = a frame came after the idle timer was asked for; its firing re-arms, no ping. */
  type Beat = Quiet({ seq: int, framed: bool }) | Pinging(int)
  type Phase = Open(Beat) | Dropped

  var phase: Phase
  /** Timers asked for and not fired yet, by seq; a frame does not cancel them. */
  var timers: Set[int]
  /** Environment: the socket still answers (false once it went half-open). */
  var alive: bool
  /** Ghost: the seq of the latest ping's timeout timer, and whether a drop came from another timer. */
  var pingTimer: int
  var staleDrop: bool
  var frames: int
  /** Ghost: a quiet timer fired after a frame and asked for a new one instead of pinging. */
  var sawRearm: bool
  /** Ghost: pings sent so far. */
  var pings: int

  pure def seqOf(b: Beat): int = match b { | Quiet(q) => q.seq | Pinging(s) => s }

  // --- transition() ---
  pure def onFrame(p: Phase): Phase = match p {
    | Open(b) => match b {
      | Quiet(q) => if (REARM_ON_FRAME) Open(Quiet({ seq: q.seq + 1, framed: false })) else Open(Quiet({ ...q, framed: true }))
      | Pinging(s) => Open(Quiet({ seq: s + 1, framed: false }))
    }
    | Dropped => Dropped
  }

  pure def onDue(p: Phase, seq: int): Phase = match p {
    | Open(b) =>
      if (CHECK_SEQ and seq != seqOf(b)) p
      else match b {
        | Quiet(q) => if (q.framed) Open(Quiet({ seq: q.seq + 1, framed: false })) else Open(Pinging(q.seq + 1))
        | Pinging(_) => Dropped
      }
    | Dropped => Dropped
  }

  // --- fx(): the timer a new seq asks for (scheduleHeartbeat{seq}); pinging also sends the ping ---
  pure def asked(before: Phase, after: Phase): Set[int] = match after {
    | Open(b) => match before { | Open(x) => if (seqOf(x) == seqOf(b)) Set() else Set(seqOf(b)) | Dropped => Set(seqOf(b)) }
    | Dropped => Set()
  }

  action init = all { phase' = Open(Quiet({ seq: 0, framed: false })), timers' = Set(0), alive' = true, pingTimer' = -1, staleDrop' = false, frames' = 0, sawRearm' = false, pings' = 0 }

  /** Any frame on the socket: a signal, or the auto-response pong to our ping. */
  action frame = all {
    alive,
    phase != Dropped,
    frames < MAX_FRAMES,
    val after = onFrame(phase)
    all { seqOf(match after { | Open(b) => b | Dropped => Pinging(0) }) <= MAX_SEQ, phase' = after, timers' = timers.union(asked(phase, after)) },
    alive' = alive, pingTimer' = pingTimer, staleDrop' = staleDrop, frames' = frames + 1, sawRearm' = sawRearm, pings' = pings,
  }

  /** Any pending timer fires, possibly long after a newer one was asked for. */
  action fire = {
    nondet seq = timers.oneOf()
    val after = onDue(phase, seq)
    all {
      timers.size() > 0,
      phase' = after,
      timers' = timers.exclude(Set(seq)).union(asked(phase, after)),
      pingTimer' = match after { | Open(b) => match b { | Pinging(s) => if (after != phase) s else pingTimer | Quiet(_) => pingTimer } | Dropped => pingTimer },
      staleDrop' = (staleDrop or (after == Dropped and phase != Dropped and seq != pingTimer)),
      alive' = alive, frames' = frames,
      pings' = pings + match after { | Open(b) => match b { | Pinging(_) => if (after != phase) 1 else 0 | Quiet(_) => 0 } | Dropped => 0 },
      sawRearm' = (sawRearm or match phase { | Open(b) => match b { | Quiet(q) => q.framed and seq == q.seq | Pinging(_) => false } | Dropped => false }),
    }
  }

  action goHalfOpen = all { alive, alive' = false, phase' = phase, timers' = timers, pingTimer' = pingTimer, staleDrop' = staleDrop, frames' = frames, sawRearm' = sawRearm, pings' = pings }

  action step = any { frame, fire, goHalfOpen }

  /** A socket is dropped only by the timeout of its latest ping, so a pong that came in time always saves it. */
  val noDropByStaleTimer = not(staleDrop)
  /** While open, the automaton always has a live timer: a half-open socket cannot stay open for good. */
  val openHasTimer = match phase { | Open(b) => timers.contains(seqOf(b)) | Dropped => true }
  /** Frames ask for no timers: beside the current one, only a ping's timeout (gone within 10 s) can be pending. */
  val boundedTimers = timers.size() <= pings + 1
  val safety = noDropByStaleTimer and openHasTimer and boundedTimers

  val neverDropped = phase != Dropped
  /** Witness: a frame during a quiet timer makes its firing re-arm instead of ping. */
  val neverRearmed = not(sawRearm)
}

/**
 * The periodic pull's timer (StreamState.ticker {seq, timer, delay}): a signal, board frame or deletion notice
 * only marks the started timer; its firing then asks for a new one instead of pulling, but never twice in a row, so a
 * busy room still pulls. A tick of another seq is stale and ignored.
 */
module ticker {
  /** true models asking for a new tick timer on every signal (one more pending timer per message). */
  const RESTART_ON_SIGNAL: bool
  /** false models signals that postpone the pull again and again. */
  const POSTPONE_ONCE: bool

  pure val MAX_SIGNALS = 6
  pure val MAX_SEQ = 8

  type Delay = NotAsked | Asked | Spent

  pure def postpone(d: Delay): Delay = if (d == Spent and POSTPONE_ONCE) Spent else Asked

  var seq: int
  var delay: Delay
  var timers: Set[int]
  var signals: int
  var pulls: int
  /** Ghost: ticks in a row that did not pull. */
  var dry: int

  action init = all { seq' = 0, delay' = NotAsked, timers' = Set(0), signals' = 0, pulls' = 0, dry' = 0 }

  action signal = all {
    signals < MAX_SIGNALS,
    seq < MAX_SEQ,
    signals' = signals + 1,
    if (RESTART_ON_SIGNAL) all { seq' = seq + 1, delay' = NotAsked, timers' = timers.union(Set(seq + 1)) }
    else all { seq' = seq, delay' = postpone(delay), timers' = timers },
    pulls' = pulls, dry' = dry,
  }

  action fire = {
    nondet t = timers.oneOf()
    all {
      timers.size() > 0,
      seq < MAX_SEQ,
      signals' = signals,
      if (t != seq) all { seq' = seq, delay' = delay, timers' = timers.exclude(Set(t)), pulls' = pulls, dry' = dry }
      else all {
        seq' = seq + 1,
        timers' = timers.exclude(Set(t)).union(Set(seq + 1)),
        delay' = if (delay == Asked) Spent else NotAsked,
        pulls' = if (delay == Asked) pulls else pulls + 1,
        dry' = if (delay == Asked) dry + 1 else 0,
      },
    }
  }

  action step = any { signal, fire }

  /** The current seq always has a pending timer, so the periodic pull never stops. */
  val tickerHasTimer = timers.contains(seq)
  /** One pending tick timer however many signals came. */
  val boundedTimers = timers.size() <= 1
  /** However busy the room, one of any two ticks in a row pulls: at most two periods between pulls. */
  val pullsWithinTwoTicks = dry <= 1
  val safety = tickerHasTimer and boundedTimers and pullsWithinTwoTicks

  /** Witness: a quiet stream still pulls on the tick. */
  val neverPulled = pulls == 0
  val neverPostponed = dry == 0
}

module life {
  /** false models a teardown microtask that tears down whatever the state is (a remount is not seen). */
  const TEARDOWN_CHECKS: bool
  /** true models start() dialling every time it is called. */
  const START_DIALS: bool
  /** true models the first runInPage: cancelTerminate (which runs fx, so the requested dial) before `hidden`. */
  const CANCEL_BEFORE_HIDDEN: bool

  type Life = Running | Terminating | Terminated

  var life: Life
  var mounted: bool
  /** Teardown microtasks scheduled and not run yet. */
  var microtasks: int
  var tabVisible: bool
  /** The automaton still asks for a dial no fx has run yet (a fresh driver, a restart). */
  var dialRequested: bool
  /** A socket or dial of this driver is alive. */
  var connected: bool
  /** Ghosts: a dial while a socket was alive (StrictMode must reuse it), a dial from a hidden tab, a restart. */
  var redialed: bool
  var dialedHidden: bool
  var restarted: bool
  var everMounted: bool

  // --- transition() ---
  pure def onTerminateRequested(l: Life): Life = if (l == Running) Terminating else l
  /** A remount: cancel a pending teardown, or start again after one (React Activity remounts after a while). */
  pure def onTerminateCancelled(_l: Life): Life = Running
  pure def onTeardownDue(l: Life): Life = if (l == Terminating or not(TEARDOWN_CHECKS)) Terminated else l

  /** The driver runs fx: a requested dial dials (and `dialed` marks it taken). */
  type Run = { dialed: bool, connected: bool }
  pure def runFx(requested: bool, wasConnected: bool): Run = { dialed: requested, connected: wasConnected or requested }

  action init = all {
    nondet visible = Set(true, false).oneOf()
    all {
      life' = Running, mounted' = false, microtasks' = 0, tabVisible' = visible,
      dialRequested' = true, connected' = false, redialed' = false, dialedHidden' = false, restarted' = false,
      everMounted' = false,
    },
  }

  /**
   * runInPage: `hidden` first when the tab is hidden (it drops a requested dial and closes the socket), then
   * cancelTerminate(visibility) (a restart after the teardown starts hidden in a hidden tab), then start().
   * Every dispatch runs fx; start() runs it once more.
   */
  action mount = all {
    not(mounted),
    val restart = life == Terminated
    // hidden (correct order): nothing to dial, no socket
    val hiddenReq = if (tabVisible) dialRequested else false
    val hiddenConn = if (tabVisible) connected else false
    // the bug: cancelTerminate first, whose fx dials before `hidden` arrives
    val early = if (CANCEL_BEFORE_HIDDEN) runFx(if (restart) true else dialRequested, connected) else { dialed: false, connected: connected }
    val req = if (CANCEL_BEFORE_HIDDEN) false else if (restart) tabVisible else hiddenReq
    val conn = if (CANCEL_BEFORE_HIDDEN) (if (tabVisible) early.connected else false) else hiddenConn
    val started = runFx(req or START_DIALS, conn)
    all {
      life' = onTerminateCancelled(life),
      dialRequested' = false,
      connected' = started.connected,
      redialed' = (redialed or (started.dialed and conn) or (early.dialed and connected)),
      dialedHidden' = (dialedHidden or ((started.dialed or early.dialed) and not(tabVisible))),
      restarted' = (restarted or restart),
      mounted' = true, microtasks' = microtasks, tabVisible' = tabVisible, everMounted' = true,
    },
  }

  /** The effect cleanup: terminate(); fx(terminating) schedules teardownDue in a microtask. */
  action unmount = all {
    mounted,
    val after = onTerminateRequested(life)
    all { life' = after, microtasks' = if (after != life) microtasks + 1 else microtasks },
    mounted' = false, tabVisible' = tabVisible, dialRequested' = dialRequested, connected' = connected,
    redialed' = redialed, dialedHidden' = dialedHidden, restarted' = restarted, everMounted' = everMounted,
  }

  action runMicrotask = all {
    microtasks > 0,
    val after = onTeardownDue(life)
    all { life' = after, connected' = if (after == Terminated) false else connected },
    microtasks' = microtasks - 1,
    mounted' = mounted, tabVisible' = tabVisible, dialRequested' = dialRequested,
    redialed' = redialed, dialedHidden' = dialedHidden, restarted' = restarted, everMounted' = everMounted,
  }

  /** visibilitychange while mounted (the listener exists only then): hidden closes, visible dials. */
  action hide = all {
    mounted, tabVisible,
    tabVisible' = false, connected' = false,
    life' = life, mounted' = mounted, microtasks' = microtasks, dialRequested' = dialRequested,
    redialed' = redialed, dialedHidden' = dialedHidden, restarted' = restarted, everMounted' = everMounted,
  }

  action show = all {
    mounted, not(tabVisible), life != Terminated,
    tabVisible' = true, connected' = true,
    life' = life, mounted' = mounted, microtasks' = microtasks, dialRequested' = dialRequested,
    redialed' = redialed, dialedHidden' = dialedHidden, restarted' = restarted, everMounted' = everMounted,
  }

  /** A tab can be hidden or shown while unmounted too; nothing listens then. */
  action flipUnmounted = all {
    not(mounted),
    tabVisible' = not(tabVisible),
    life' = life, mounted' = mounted, microtasks' = microtasks, dialRequested' = dialRequested, connected' = connected,
    redialed' = redialed, dialedHidden' = dialedHidden, restarted' = restarted, everMounted' = everMounted,
  }

  action step = any { mount, unmount, runMicrotask, hide, show, flipUnmounted }

  /** A mounted view always has a live stream. */
  val mountedIsLive = mounted implies life != Terminated
  /** Unmounted with nothing pending means released. */
  val unmountedSettles = (everMounted and not(mounted) and microtasks == 0) implies (life == Terminated and not(connected))
  /** StrictMode's mount / unmount / mount reuses the socket: no second dial while one is alive. */
  val noRedial = not(redialed)
  /** A background tab never dials (design spec §2.3: no reconnect while hidden). */
  val hiddenNeverDials = not(dialedHidden)
  val safety = mountedIsLive and unmountedSettles and noRedial and hiddenNeverDials

  val neverRestarted = not(restarted)
}

module boardFrames {
  /** false models a refetch that replaces the list and forgets the frames that came while it ran. */
  const REAPPLY: bool

  pure val MAX_VERSION = 5

  type Pull = PIdle | PInflight({ minSnap: int, since: Set[int] })

  /** The server's newest version of the row, the cache's version, frames in flight from the room. */
  var latest: int
  var view: int
  var frames: Set[int]
  var pull: Pull
  /** Ghost: the newest frame the client applied. */
  var delivered: int

  pure def max(a: int, b: int): int = if (a > b) a else b
  pure def maxOf(s: Set[int]): int = s.fold(0, (acc, v) => max(acc, v))

  // --- transition(): framed (frames += frame, inflight.since += frame) and pulled (frames += since) ---
  pure def onFramed(p: Pull, v: int): Pull = match p { | PIdle => PIdle | PInflight(f) => PInflight({ ...f, since: f.since.union(Set(v)) }) }

  action init = all { latest' = 0, view' = 0, frames' = Set(), pull' = PIdle, delivered' = 0 }

  action commit = all {
    latest < MAX_VERSION,
    latest' = latest + 1,
    frames' = frames.union(Set(latest + 1)),
    view' = view, pull' = pull, delivered' = delivered,
  }

  /** A frame reaches the client: applyFrame merges it into the cache (larger version wins). */
  action deliverFrame = {
    nondet v = frames.oneOf()
    all {
      frames.size() > 0,
      view' = max(view, v),
      pull' = onFramed(pull, v),
      delivered' = max(delivered, v),
      frames' = frames.exclude(Set(v)),
      latest' = latest,
    }
  }

  /** Open, visible, online or a tick: the automaton asks for a refetch (single flight). */
  action startRefetch = all {
    pull == PIdle,
    pull' = PInflight({ minSnap: latest, since: Set() }),
    latest' = latest, view' = view, frames' = frames, delivered' = delivered,
  }

  /** invalidateQueries resolves with a snapshot read at some point since it began; the cache is replaced. */
  action finishRefetch = all {
    match pull { | PInflight(_) => true | PIdle => false },
    val f = match pull { | PInflight(x) => x | PIdle => { minSnap: 0, since: Set() } }
    nondet snap = f.minSnap.to(latest).oneOf()
    all { view' = if (REAPPLY) max(snap, maxOf(f.since)) else snap, pull' = PIdle },
    latest' = latest, frames' = frames, delivered' = delivered,
  }

  action step = any { commit, deliverFrame, startRefetch, finishRefetch }

  /** The list never goes back behind a frame the client already applied. */
  val viewCoversDelivered = pull == PIdle implies view >= delivered
  val viewWithinLatest = view <= latest
  val safety = viewCoversDelivered and viewWithinLatest
}

/**
 * StreamState.rereads: a `deleted` signal asks for GET /api/threads/:id/posts/:no. It says that the post changed: it
 * was deleted, or its question links changed, so one post can change more than once. A change heard while the read
 * runs asks for another read, because the running one may have read before it. A transient failure waits and retries
 * without a cap (the backoff tops out at 30 s), so the change is shown once an outage ends. A 404 (the post or its
 * thread is gone) ends the entry, unless another change was heard meanwhile.
 */
module reread {
  /** true models a failed re-read that is forgotten instead of retried. */
  const FORGET_ON_FAIL: bool
  /** false models a 404 taken as a transient failure (retried). */
  const DROP_ON_GONE: bool
  /** true models transient failures given up after MAX_RETRIES retries (the change then stays hidden until a reload). */
  const CAP_RETRIES: bool
  /** false models a change heard during the read that is taken as covered by it. */
  const FOLLOW_UP: bool

  pure val POSTS = Set(1, 2)
  pure val MAX_CHANGES = 3
  /** The cap the bug instance gives up at (the correct instance has none). */
  pure val MAX_RETRIES = 2

  type Step = Requested | Inflight | Waiting
  /** `got`: the version the running GET reads, at the worst the one of the moment it was sent. */
  type Entry = { step: Step, retries: int, followUp: bool, got: int }
  type Signal = { no: int, version: int }

  /** The server's version of each post: how often it changed. */
  var version: int -> int
  /** Environment: posts whose GET answers 404 (purged, or the thread was deleted). */
  var gone: Set[int]
  /** Signals on their way to this client (the room relays each; any may be dropped). The frame carries no version. */
  var signals: Set[Signal]
  var rereads: int -> Entry
  /** What the page shows: the version of each post. */
  var shown: int -> int
  /** Ghosts: the newest change this client heard of; entries ended by a 404; entries whose GET answered 404. */
  var heard: int -> int
  var droppedGone: Set[int]
  var told404: Set[int]
  /** Ghosts: the most retries any entry reached; a read was followed by another. */
  var maxRetries: int
  var followedUp: bool

  pure def max(a: int, b: int): int = if (a > b) a else b

  // --- transition() ---
  pure val FRESH: Entry = { step: Requested, retries: 0, followUp: false, got: 0 }
  pure def onPostDeleted(r: int -> Entry, no: int): int -> Entry =
    if (not(r.keys().contains(no))) r.put(no, FRESH)
    else if (r.get(no).step == Inflight and FOLLOW_UP) r.set(no, { ...r.get(no), followUp: true })
    else r
  pure def without(r: int -> Entry, no: int): int -> Entry = r.keys().exclude(Set(no)).mapBy(k => r.get(k))
  /** The read answered (200 or 404). */
  pure def done(r: int -> Entry, no: int): int -> Entry = if (r.get(no).followUp) r.set(no, FRESH) else without(r, no)
  pure def waiting(e: Entry): Entry = { step: Waiting, retries: e.retries + 1, followUp: false, got: 0 }

  action init = all {
    version' = POSTS.mapBy(_ => 0), gone' = Set(), signals' = Set(), rereads' = Map(), shown' = POSTS.mapBy(_ => 0), heard' = POSTS.mapBy(_ => 0),
    droppedGone' = Set(), told404' = Set(), maxRetries' = 0, followedUp' = false,
  }

  action unchangedServer = all { version' = version, gone' = gone }
  action unchangedGhosts = all { droppedGone' = droppedGone, told404' = told404, maxRetries' = maxRetries, followedUp' = followedUp }

  /** The post is deleted, or linked or unlinked as a question or an answer. */
  action changePost = {
    nondet no = POSTS.oneOf()
    val changed = version.get(no) + 1
    all {
      changed <= MAX_CHANGES,
      version' = version.set(no, changed), signals' = signals.union(Set({ no: no, version: changed })),
      gone' = gone, rereads' = rereads, shown' = shown, heard' = heard, unchangedGhosts,
    }
  }

  /** The post is purged or its thread deleted: its GET answers 404 from now on. */
  action goGone = {
    nondet no = POSTS.oneOf()
    all {
      not(gone.contains(no)),
      gone' = gone.union(Set(no)),
      version' = version, signals' = signals, rereads' = rereads, shown' = shown, heard' = heard, unchangedGhosts,
    }
  }

  action deliverSignal = {
    nondet signal = signals.oneOf()
    nondet keep = Set(true, false).oneOf()
    val no = signal.no
    val fresh = not(rereads.keys().contains(no))
    all {
      signals.size() > 0,
      rereads' = onPostDeleted(rereads, no),
      // A fresh entry starts a new read: how an earlier read of this no ended no longer speaks for it.
      told404' = if (fresh) told404.exclude(Set(no)) else told404,
      droppedGone' = if (fresh) droppedGone.exclude(Set(no)) else droppedGone,
      heard' = heard.set(no, max(heard.get(no), signal.version)),
      signals' = if (keep) signals else signals.exclude(Set(signal)),
      unchangedServer, shown' = shown, maxRetries' = maxRetries, followedUp' = followedUp,
    }
  }

  action dropSignal = {
    nondet signal = signals.oneOf()
    all {
      signals.size() > 0, signals' = signals.exclude(Set(signal)),
      unchangedServer, rereads' = rereads, shown' = shown, heard' = heard, unchangedGhosts,
    }
  }

  /** The driver runs fx: rereadPost for each requested entry, then `issued` marks it inflight. */
  action driverRun = {
    nondet no = rereads.keys().oneOf()
    all {
      rereads.keys().size() > 0,
      rereads.get(no).step == Requested,
      rereads' = rereads.set(no, { ...rereads.get(no), step: Inflight, got: version.get(no) }),
      unchangedServer, signals' = signals, shown' = shown, heard' = heard, unchangedGhosts,
    }
  }

  /** GET the post answers 200 (`reread`): the cache gets what the server had when it read. */
  action respond = {
    nondet no = rereads.keys().oneOf()
    all {
      rereads.keys().size() > 0,
      rereads.get(no).step == Inflight,
      not(gone.contains(no)),
      shown' = shown.set(no, rereads.get(no).got),
      rereads' = done(rereads, no),
      followedUp' = (followedUp or rereads.get(no).followUp),
      unchangedServer, signals' = signals, heard' = heard, droppedGone' = droppedGone, told404' = told404, maxRetries' = maxRetries,
    }
  }

  /** GET answers 404 (also `reread`: the hook settles a 404): nothing left to show, and the entry is done. */
  action respondGone = {
    nondet no = rereads.keys().oneOf()
    val entry = rereads.get(no)
    // Asked again for a change heard meanwhile: like a fresh entry, this answer does not speak for the next read.
    val again = DROP_ON_GONE and entry.followUp
    all {
      rereads.keys().size() > 0,
      entry.step == Inflight,
      gone.contains(no),
      rereads' = if (DROP_ON_GONE) done(rereads, no) else rereads.set(no, waiting(entry)),
      droppedGone' = if (DROP_ON_GONE and not(again)) droppedGone.union(Set(no)) else droppedGone,
      told404' = if (again) told404 else told404.union(Set(no)),
      maxRetries' = if (DROP_ON_GONE) maxRetries else max(maxRetries, entry.retries + 1),
      followedUp' = (followedUp or again),
      unchangedServer, signals' = signals, shown' = shown, heard' = heard,
    }
  }

  /** A transient failure (`rereadFailed`): wait with backoff and retry. The bug instances forget it, or give it up at the cap. */
  action rereadFails = {
    nondet no = rereads.keys().oneOf()
    val entry = rereads.get(no)
    val givenUp = FORGET_ON_FAIL or (CAP_RETRIES and entry.retries >= MAX_RETRIES)
    all {
      rereads.keys().size() > 0,
      entry.step == Inflight,
      rereads' = if (givenUp) without(rereads, no) else rereads.set(no, waiting(entry)),
      maxRetries' = if (givenUp) maxRetries else max(maxRetries, entry.retries + 1),
      unchangedServer, signals' = signals, shown' = shown, heard' = heard, droppedGone' = droppedGone, told404' = told404, followedUp' = followedUp,
    }
  }

  action retry = {
    nondet no = rereads.keys().oneOf()
    all {
      rereads.keys().size() > 0,
      rereads.get(no).step == Waiting,
      rereads' = rereads.set(no, { ...rereads.get(no), step: Requested }),
      unchangedServer, signals' = signals, shown' = shown, heard' = heard, unchangedGhosts,
    }
  }

  action step = any { changePost, goGone, deliverSignal, dropSignal, driverRun, respond, respondGone, rereadFails, retry }

  /** A change this client heard is shown once its re-read settles, unless the read answered 404 (nothing to show). */
  val heardIsShownWhenSettled = POSTS.forall(no => rereads.keys().contains(no) or shown.get(no) >= heard.get(no) or droppedGone.contains(no))
  /** Nothing is shown that the server never had. */
  val shownWithinServer = POSTS.forall(no => shown.get(no) <= version.get(no))
  /** A re-read that answered 404 is not asked again by itself: its entry is gone with the answer. */
  val noEntryAfterGone = rereads.keys().forall(no => not(told404.contains(no)))
  val safety = heardIsShownWhenSettled and shownWithinServer and noEntryAfterGone

  /** Not claimed: a dropped signal leaves the post until the page is read again (violated by design). */
  val alwaysShowsLatest = (signals.size() == 0 and rereads.keys().size() == 0) implies shown == version
  /** Witnesses: a 404 ends the entry; a transient failure is retried past the bug instance's cap; a read is followed by another. */
  val neverGaveUpOnGone = droppedGone.size() == 0
  val neverRetriedPastCap = maxRetries <= MAX_RETRIES
  val neverFollowedUp = not(followedUp)
}

module heartbeatCorrect {
  import heartbeat(CHECK_SEQ = true, REARM_ON_FRAME = false).*
}

module heartbeatBugNoSeq {
  import heartbeat(CHECK_SEQ = false, REARM_ON_FRAME = false).*
}

module heartbeatBugTimerPerFrame {
  import heartbeat(CHECK_SEQ = true, REARM_ON_FRAME = true).*
}

module tickerCorrect {
  import ticker(RESTART_ON_SIGNAL = false, POSTPONE_ONCE = true).*
}

module tickerBugNoLimit {
  import ticker(RESTART_ON_SIGNAL = false, POSTPONE_ONCE = false).*
}

module tickerBugTimerPerSignal {
  import ticker(RESTART_ON_SIGNAL = true, POSTPONE_ONCE = true).*
}

module lifeCorrect {
  import life(TEARDOWN_CHECKS = true, START_DIALS = false, CANCEL_BEFORE_HIDDEN = false).*
}

module lifeBugTeardownIgnoresCancel {
  import life(TEARDOWN_CHECKS = false, START_DIALS = false, CANCEL_BEFORE_HIDDEN = false).*
}

module lifeBugStartDials {
  import life(TEARDOWN_CHECKS = true, START_DIALS = true, CANCEL_BEFORE_HIDDEN = false).*
}

module lifeBugCancelBeforeHidden {
  import life(TEARDOWN_CHECKS = true, START_DIALS = false, CANCEL_BEFORE_HIDDEN = true).*
}

module framesCorrect {
  import boardFrames(REAPPLY = true).*
}

module framesBugNoReapply {
  import boardFrames(REAPPLY = false).*
}

module rereadCorrect {
  import reread(FORGET_ON_FAIL = false, DROP_ON_GONE = true, CAP_RETRIES = false, FOLLOW_UP = true).*
}

module rereadBugForgetOnFail {
  import reread(FORGET_ON_FAIL = true, DROP_ON_GONE = true, CAP_RETRIES = false, FOLLOW_UP = true).*
}

module rereadBugRetryGone {
  import reread(FORGET_ON_FAIL = false, DROP_ON_GONE = false, CAP_RETRIES = false, FOLLOW_UP = true).*
}

module rereadBugGiveUpAtCap {
  import reread(FORGET_ON_FAIL = false, DROP_ON_GONE = true, CAP_RETRIES = true, FOLLOW_UP = true).*
}

module rereadBugNoFollowUp {
  import reread(FORGET_ON_FAIL = false, DROP_ON_GONE = true, CAP_RETRIES = false, FOLLOW_UP = false).*
}
