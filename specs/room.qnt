// -*- mode: Bluespec; -*-
/**
 * Room Durable Object (design spec §2.3; apps/web/src/realtime/room.ts).
 *
 * The DO hibernates, so it keeps no state in fields: each handler rebuilds the state from ctx.storage and
 * ctx.getWebSockets(), runs one transition, runs fx once when the state changed, and drops the state. Handlers are
 * atomic (the DO's input gate holds other events while storage is awaited), so each action below is one handler.
 *
 * module threadRoom mirrors packages/domain/src/room.ts 1:1:
 *   RoomState variants Idle / Greeting / Broadcasting / Closing   <-> RoomState kinds
 *   transition() / fx()                                            <-> transition() / fx()
 *   handle()                                                       <-> the DO driver: restoreRoom(stored), transition, fx if changed
 *   actions accept / message / close / deliverNotify               <-> fetch (upgrade) / webSocketMessage / webSocketClose / notify RPC
 *   deliverDeleted                                                 <-> notify RPC with a deletion: relayed as {type:"deleted", no} and
 *                                                                      never stored (a deletion is no lastNo; the client re-reads the post)
 * Notifies are sent through waitUntil and retried by the runtime: in flight they are delivered in any order,
 * duplicated (a retry after the DO already ran it) or dropped (final failure; the client's periodic pull recovers).
 * A client can send any frame. Ping is answered by the auto-response and normally never reaches the handler; if it
 * does, it is ignored. Any other frame breaks the protocol (clients only listen), so the room closes that socket
 * with 1008 (policy violation).
 *
 * module boardBatch is the board room's batching (apps/web/src/server/services/realtime/board-batch.ts):
 *   BState variants BIdle / BQueued / BFlushing / BAnnouncing  <-> BoardBatchState kinds idle / queued / flushing / announcing
 *   bTransition() / bFx()                        <-> transition() / fx()
 *   actions deliverNotify / fireAlarm            <-> notify RPC with a board change / alarm()
 *   actions deleteBoard / deliverBoardDeleted     <-> delete_board / notify RPC {kind:"boardDeleted"}: broadcast at once,
 *                                                     neither batched nor stored (it only asks the pages to pull the board)
 * Pending changes and whether the runtime alarm is set are read from storage on every event. A change is the
 * thread's postCount (its version); the batch keeps the larger one per thread, and so does the client's cache.
 * Opening a socket refetches the list (view = latest). Notify failure is left out here (see threadRoom and
 * realtime-catchup.qnt: the periodic pull recovers it), except for a move's signal (LOSSY). When the `arrived` of a
 * thread coming back is lost, the room lets a later upsert pass: `departed` carries the post count read after the
 * move, and an upsert with more posts can only follow the return. A deletion is the version DELETED: the client drops the
 * row and forgets it, so the room keeps a stored tombstone per deleted thread (never cleared by a flush) and
 * ignores any later upsert of it; without that a retried upsert brings the row back.
 * A thread moved to another board is a departure here and an arrival there, numbered by the move. The room keeps the
 * newest move per thread (never cleared by a flush), ignores an older one and, while the thread is away, any upsert
 * without more posts than the departure.
 * Accepted until the periodic pull: an older row, when a post's upsert overtakes `arrived` (ignored as away if the
 * departure was read late enough to count it) or is delivered before a late `departed` (which replaces or removes it).
 * The default step hardly reaches a move's races, so boardMoves narrows it (MOVES_ONLY), and boardStaleRow further.
 *
 * module socketLease is how long a socket lives and how one alarm serves two deadlines
 * (apps/web/src/server/services/realtime/socket-lease.ts, driven by room.ts):
 *   LState variants LIdle / LSending / LSettling   <-> LeaseState kinds idle / sending / settling
 *   lTransition() / lFx()                          <-> transition() / fx()
 *   admitUntil()                                   <-> admitUntil(): min(session end, accept time + MAX_AGE), or refused
 *   actions accept / signal / boardChange / fireAlarm  <-> fetch (upgrade) / a broadcast / notify RPC with a board change / alarm()
 * The deadline is stored with the socket (serializeAttachment), so hibernation keeps it; the rest is rebuilt on
 * every event. A socket accepted before deadlines existed has none and reads as 0: expired at the next event.
 * The alarm is only ever moved earlier, except inside alarm(), which has consumed it and re-arms to the earliest
 * need left. Any alarm flushes a pending batch, however early, so the batch needs no stored due time. Time moves
 * freely, so alarms may run late; alarm() may also throw (before or after the flush) and is retried.
 *
 * Commands (from the repo root, MISE_EXEC_AUTO_INSTALL=0):
 *   mise exec -- quint typecheck specs/room.qnt
 *   mise exec -- quint run specs/room.qnt --main=threadCorrect --invariant=safety --max-samples 10000 --max-steps 30          # holds
 *   mise exec -- quint run specs/room.qnt --main=threadBugStoreLatest --invariant=storedIsMaxDelivered --max-samples 10000    # violated (bug instance)
 *   mise exec -- quint run specs/room.qnt --main=threadBugRelay --invariant=seenWithinCommitted --max-samples 10000           # violated (bug instance)
 *   mise exec -- quint run specs/room.qnt --main=threadBugNoHello --invariant=everySocketKnowsStored --max-samples 10000      # violated (bug instance)
 *   mise exec -- quint run specs/room.qnt --main=threadCorrect --invariant=neverBroadcast --max-samples 10000                 # violated by design (witness)
 *   mise exec -- quint run specs/room.qnt --main=threadCorrect --invariant=neverHello --max-samples 10000                     # violated by design (witness)
 *   mise exec -- quint run specs/room.qnt --main=threadCorrect --invariant=neverStaleNotify --max-samples 10000               # violated by design (witness)
 *   mise exec -- quint run specs/room.qnt --main=threadCorrect --invariant=neverPolicyClose --max-samples 10000               # violated by design (witness)
 *   mise exec -- quint run specs/room.qnt --main=threadBugStoreDeleted --invariant=storedIsMaxDelivered --max-samples 10000   # violated (bug instance)
 *   mise exec -- quint run specs/room.qnt --main=threadCorrect --invariant=neverRelayed --max-samples 10000                   # violated by design (witness)
 *   mise exec -- quint run specs/room.qnt --main=boardCorrect --invariant=safety --max-samples 10000 --max-steps 30           # holds
 *   mise exec -- quint run specs/room.qnt --main=boardBugPendingInMemory --invariant=caughtUpWhenQuiet --max-samples 10000    # violated (bug instance)
 *   mise exec -- quint run specs/room.qnt --main=boardBugClientReplaces --invariant=viewMonotone --max-samples 10000          # violated (bug instance)
 *   mise exec -- quint run specs/room.qnt --main=boardBugNoTombstone --invariant=deletedStaysDeleted --max-samples 10000 --max-steps 30   # violated (bug instance)
 *   mise exec -- quint run specs/room.qnt --main=boardCorrect --invariant=neverFlush --max-samples 10000                      # violated by design (witness)
 *   mise exec -- quint run specs/room.qnt --main=boardCorrect --invariant=neverMergedBatch --max-samples 10000                # violated by design (witness)
 *   mise exec -- quint run specs/room.qnt --main=boardCorrect --invariant=neverIgnoredStale --max-samples 10000 --max-steps 30  # violated by design (witness)
 *   mise exec -- quint run specs/room.qnt --main=boardCorrect --invariant=neverAnnouncedGone --max-samples 10000                # violated by design (witness)
 *   mise exec -- quint run specs/room.qnt --main=boardBugNoMoveOrder --invariant=awayStaysAway --max-samples 10000 --max-steps 30    # violated (bug instance)
 *   mise exec -- quint run specs/room.qnt --main=boardCorrect --invariant=neverCameBack --max-samples 10000 --max-steps 30                # violated by design (witness)
 *   mise exec -- quint run specs/room.qnt --main=boardCorrect --invariant=neverIgnoredStaleMove --max-samples 10000 --max-steps 30        # violated by design (witness)
 *   mise exec -- quint run specs/room.qnt --main=boardMoves --invariant=safety --max-samples 100000 --max-steps 20                    # holds
 *   mise exec -- quint run specs/room.qnt --main=boardStaleRow --invariant=neverStaleAfterMove --max-samples 100000 --max-steps 45       # violated by design (witness: repaired by the pull)
 *   mise exec -- quint run specs/room.qnt --main=boardLostMoves --invariant=lossySafety --max-samples 100000 --max-steps 25   # holds
 *   mise exec -- quint run specs/room.qnt --main=boardBugNeverLetBack --invariant=shownAfterReturn --max-samples 100000 --max-steps 25   # violated (bug instance)
 *   mise exec -- quint run specs/room.qnt --main=boardBugLetSameBack --invariant=awayStaysAway --max-samples 100000 --max-steps 25   # violated (bug instance)
 *   mise exec -- quint run specs/room.qnt --main=boardLostMoves --invariant=neverLetBack --max-samples 100000 --max-steps 25   # violated by design (witness)
 *   mise exec -- quint run specs/room.qnt --main=leaseCorrect --invariant=safety --max-samples 10000 --max-steps 30             # holds
 *   mise exec -- quint run specs/room.qnt --main=leaseBugNoSweep --invariant=nothingAfterDeadline --max-samples 10000           # violated (bug instance)
 *   mise exec -- quint run specs/room.qnt --main=leaseBugAnyAlarm --invariant=batchAlarmInTime --max-samples 10000              # violated (bug instance)
 *   mise exec -- quint run specs/room.qnt --main=leaseBugOverwrite --invariant=batchAlarmInTime --max-samples 10000             # violated (bug instance)
 *   mise exec -- quint run specs/room.qnt --main=leaseBugNoRearm --invariant=socketAlarmInTime --max-samples 10000              # violated (bug instance)
 *   mise exec -- quint run specs/room.qnt --main=leaseBugNoCap --invariant=lifetimeCapped --max-samples 10000                   # violated (bug instance)
 *   mise exec -- quint run specs/room.qnt --main=leaseCorrect --invariant=neverClosedByAlarm --max-samples 10000                # violated by design (witness)
 *   mise exec -- quint run specs/room.qnt --main=leaseCorrect --invariant=neverClosedBySignal --max-samples 10000               # violated by design (witness)
 *   mise exec -- quint run specs/room.qnt --main=leaseCorrect --invariant=neverEarlyAlarm --max-samples 10000                   # violated by design (witness)
 *   mise exec -- quint run specs/room.qnt --main=leaseCorrect --invariant=neverFlushedAfterFailure --max-samples 10000 --max-steps 30   # violated by design (witness)
 */
module threadRoom {
  /** false models notify storing the event's lastNo instead of the max (a late retry rolls the room back). */
  const STORE_MAX: bool
  /** true models durabcast's default webSocketMessage: a client frame is relayed to the room. */
  const RELAY: bool
  /** false models accept without the hello {type:"posted", lastNo}. */
  const HELLO: bool
  /** true models a deletion notify that stores its post no as the room's lastNo. */
  const STORE_DELETED: bool

  pure val MAX_COMMITS = 4
  pure val MAX_SOCKETS = 4
  pure val INTERNAL_ERROR = 1011
  pure val POLICY_VIOLATION = 1008

  type RoomState =
    | Idle(int)
    | Greeting({ lastNo: int, socket: int })
    | Broadcasting(int)
    | Closing({ lastNo: int, socket: int, code: int })
    | Relaying({ lastNo: int, no: int })
  /** A client frame as the DO sees it: the ping text, or anything else. */
  type Frame = Ping | Other
  type RoomEvent = Accept(int) | Message({ socket: int, lastNo: int, frame: Frame }) | Closed({ socket: int, code: int }) | Errored(int) | Notify(int) | NotifyDeleted(int)
  type RoomEffect = Send({ socket: int, lastNo: int }) | Broadcast(int) | StoreLastNo(int) | CloseSocket({ socket: int, code: int }) | BroadcastDeleted(int)

  pure def max(a: int, b: int): int = if (a > b) a else b

  // --- transition() ---
  pure def onIdle(lastNo: int, e: RoomEvent): RoomState = match e {
    | Accept(s) => Greeting({ lastNo: lastNo, socket: s })
    | Message(m) =>
      if (RELAY) Broadcasting(m.lastNo)
      else match m.frame {
        | Ping => Idle(lastNo)
        | Other => Closing({ lastNo: lastNo, socket: m.socket, code: POLICY_VIOLATION })
      }
    | Closed(c) => Closing({ lastNo: lastNo, socket: c.socket, code: c.code })
    | Errored(s) => Closing({ lastNo: lastNo, socket: s, code: INTERNAL_ERROR })
    | Notify(n) =>
      if (STORE_MAX) { if (n > lastNo) Broadcasting(n) else Idle(lastNo) }
      else { if (n != lastNo) Broadcasting(n) else Idle(lastNo) }
    | NotifyDeleted(no) => Relaying({ lastNo: lastNo, no: no })
  }

  /** A rebuilt state handles one event; every later event is a no-op. */
  pure def transition(st: RoomState, e: RoomEvent): RoomState = match st {
    | Idle(n) => onIdle(n, e)
    | _ => st
  }

  // --- fx() ---
  pure def fx(st: RoomState): List[RoomEffect] = match st {
    | Idle(_) => []
    | Greeting(g) => if (HELLO and g.lastNo > 0) [Send({ socket: g.socket, lastNo: g.lastNo })] else []
    | Broadcasting(n) => [StoreLastNo(n), Broadcast(n)]
    | Closing(c) => [CloseSocket({ socket: c.socket, code: c.code })]
    | Relaying(r) => if (STORE_DELETED) [StoreLastNo(r.no), BroadcastDeleted(r.no)] else [BroadcastDeleted(r.no)]
  }

  /** Signals already received by each socket's client (it keeps the max: targetNo in thread-stream.ts). */
  var committed: int
  var stored: int
  var sockets: Set[int]
  var seen: int -> int
  var inflight: Set[int]
  var nextSock: int
  /** Ghost: the largest lastNo a real notify delivered. */
  var maxDelivered: int
  var sawBroadcast: bool
  var sawHello: bool
  var sawPolicyClose: bool
  var sawStaleNotify: bool
  /** Posts deleted so far, deletion notifies in flight, and the deletions each socket heard. */
  var deleted: Set[int]
  var deletedInflight: Set[int]
  var heardDeleted: int -> Set[int]
  var sawRelay: bool

  pure def receive(seen: int -> int, s: int, n: int): int -> int = seen.set(s, max(seen.get(s), n))

  /** Runs the effects against the environment. */
  type RoomEnv = { stored: int, sockets: Set[int], seen: int -> int, heard: int -> Set[int] }

  pure def runEffects(effects: List[RoomEffect], st: RoomEnv): RoomEnv =
    effects.foldl(st, (acc, eff) => match eff {
      | Send(x) => { ...acc, seen: if (acc.sockets.contains(x.socket)) receive(acc.seen, x.socket, x.lastNo) else acc.seen }
      | Broadcast(n) => { ...acc, seen: acc.sockets.fold(acc.seen, (m, s) => receive(m, s, n)) }
      | StoreLastNo(n) => { ...acc, stored: n }
      | CloseSocket(c) => { ...acc, sockets: acc.sockets.exclude(Set(c.socket)) }
      | BroadcastDeleted(no) => { ...acc, heard: acc.sockets.fold(acc.heard, (m, s) => m.set(s, m.get(s).union(Set(no)))) }
    })

  /** The DO driver: rebuild from storage, one transition, fx when the state changed. */
  action handle(e: RoomEvent, socketsBefore: Set[int], seenBefore: int -> int): bool = {
    val before = Idle(stored)
    val after = transition(before, e)
    val effects = if (after == before) [] else fx(after)
    val heardBefore = socketsBefore.mapBy(s => if (heardDeleted.keys().contains(s)) heardDeleted.get(s) else Set())
    val env = runEffects(effects, { stored: stored, sockets: socketsBefore, seen: seenBefore, heard: heardBefore })
    all {
      stored' = env.stored,
      sockets' = env.sockets,
      seen' = env.seen,
      heardDeleted' = env.heard,
      sawRelay' = (sawRelay or effects.select(x => match x { | BroadcastDeleted(_) => true | _ => false }).length() > 0),
      sawBroadcast' = (sawBroadcast or effects.select(x => match x { | Broadcast(_) => true | _ => false }).length() > 0),
      sawHello' = (sawHello or effects.select(x => match x { | Send(_) => true | _ => false }).length() > 0),
      sawPolicyClose' = (sawPolicyClose or effects.select(x => match x { | CloseSocket(c) => c.code == POLICY_VIOLATION | _ => false }).length() > 0),
    }
  }

  action init = all {
    committed' = 0,
    stored' = 0,
    sockets' = Set(),
    seen' = Map(),
    inflight' = Set(),
    nextSock' = 1,
    maxDelivered' = 0,
    sawBroadcast' = false,
    sawHello' = false,
    sawPolicyClose' = false,
    sawStaleNotify' = false,
    deleted' = Set(),
    deletedInflight' = Set(),
    heardDeleted' = Map(),
    sawRelay' = false,
  }

  action keepDeletions = all { deleted' = deleted, deletedInflight' = deletedInflight }

  action commit = all {
    committed < MAX_COMMITS,
    committed' = committed + 1,
    inflight' = inflight.union(Set(committed + 1)),
    stored' = stored, sockets' = sockets, seen' = seen, nextSock' = nextSock, maxDelivered' = maxDelivered,
    sawBroadcast' = sawBroadcast, sawHello' = sawHello, sawPolicyClose' = sawPolicyClose, sawStaleNotify' = sawStaleNotify,
    keepDeletions, heardDeleted' = heardDeleted, sawRelay' = sawRelay,
  }

  /** A notify reaches the DO; a duplicate (runtime retry after it already ran) stays in flight. */
  action deliverNotify = {
    nondet n = inflight.oneOf()
    nondet keep = Set(true, false).oneOf()
    all {
      handle(Notify(n), sockets, seen),
      inflight' = if (keep) inflight else inflight.exclude(Set(n)),
      committed' = committed, nextSock' = nextSock,
      maxDelivered' = max(maxDelivered, n),
      sawStaleNotify' = (sawStaleNotify or n <= stored),
      keepDeletions,
    }
  }

  /** The runtime gave up on a notify. */
  action dropNotify = {
    nondet n = inflight.oneOf()
    all {
      inflight' = inflight.exclude(Set(n)),
      committed' = committed, stored' = stored, sockets' = sockets, seen' = seen, nextSock' = nextSock, maxDelivered' = maxDelivered,
      sawBroadcast' = sawBroadcast, sawHello' = sawHello, sawPolicyClose' = sawPolicyClose, sawStaleNotify' = sawStaleNotify,
      keepDeletions, heardDeleted' = heardDeleted, sawRelay' = sawRelay,
    }
  }

  /** fetch: acceptWebSocket, then the accept event. */
  action accept = all {
    nextSock <= MAX_SOCKETS,
    handle(Accept(nextSock), sockets.union(Set(nextSock)), seen.put(nextSock, 0)),
    nextSock' = nextSock + 1,
    committed' = committed, inflight' = inflight, maxDelivered' = maxDelivered, sawStaleNotify' = sawStaleNotify,
    keepDeletions,
  }

  /** A client frame reaching the handler: a stray ping, or anything else (e.g. a forged lastNo). */
  action message = {
    nondet s = sockets.oneOf()
    nondet forged = 1.to(MAX_COMMITS + 2).oneOf()
    nondet frame = Set(Ping, Other).oneOf()
    all {
      sockets.size() > 0,
      handle(Message({ socket: s, lastNo: forged, frame: frame }), sockets, seen),
      committed' = committed, inflight' = inflight, nextSock' = nextSock, maxDelivered' = maxDelivered, sawStaleNotify' = sawStaleNotify,
      keepDeletions,
    }
  }

  action close = {
    nondet s = sockets.oneOf()
    nondet code = Set(1000, 1006, 4001).oneOf()
    all {
      sockets.size() > 0,
      handle(Closed({ socket: s, code: code }), sockets, seen),
      committed' = committed, inflight' = inflight, nextSock' = nextSock, maxDelivered' = maxDelivered, sawStaleNotify' = sawStaleNotify,
      keepDeletions,
    }
  }

  action errored = {
    nondet s = sockets.oneOf()
    all {
      sockets.size() > 0,
      handle(Errored(s), sockets, seen),
      committed' = committed, inflight' = inflight, nextSock' = nextSock, maxDelivered' = maxDelivered, sawStaleNotify' = sawStaleNotify,
      keepDeletions,
    }
  }

  /** A moderator deletes a committed post (delete_post); its notify goes out through waitUntil. */
  action deletePost = {
    nondet no = 1.to(MAX_COMMITS).oneOf()
    all {
      no <= committed,
      deleted' = deleted.union(Set(no)),
      deletedInflight' = deletedInflight.union(Set(no)),
      committed' = committed, stored' = stored, sockets' = sockets, seen' = seen, inflight' = inflight, nextSock' = nextSock,
      maxDelivered' = maxDelivered, sawBroadcast' = sawBroadcast, sawHello' = sawHello, sawPolicyClose' = sawPolicyClose, sawStaleNotify' = sawStaleNotify,
      heardDeleted' = heardDeleted, sawRelay' = sawRelay,
    }
  }

  /** A deletion notify reaches the DO (a runtime retry may deliver it again). */
  action deliverDeleted = {
    nondet no = deletedInflight.oneOf()
    nondet keep = Set(true, false).oneOf()
    all {
      handle(NotifyDeleted(no), sockets, seen),
      deletedInflight' = if (keep) deletedInflight else deletedInflight.exclude(Set(no)),
      deleted' = deleted,
      committed' = committed, inflight' = inflight, nextSock' = nextSock, maxDelivered' = maxDelivered, sawStaleNotify' = sawStaleNotify,
    }
  }

  /** The runtime gave up on a deletion notify. */
  action dropDeleted = {
    nondet no = deletedInflight.oneOf()
    all {
      deletedInflight' = deletedInflight.exclude(Set(no)),
      deleted' = deleted,
      committed' = committed, stored' = stored, sockets' = sockets, seen' = seen, inflight' = inflight, nextSock' = nextSock,
      maxDelivered' = maxDelivered, sawBroadcast' = sawBroadcast, sawHello' = sawHello, sawPolicyClose' = sawPolicyClose, sawStaleNotify' = sawStaleNotify,
      heardDeleted' = heardDeleted, sawRelay' = sawRelay,
    }
  }

  action step = any {
    commit, deliverNotify, dropNotify, accept, message, close, errored, deletePost,
    all { deletedInflight.size() > 0, any { deliverDeleted, dropDeleted } },
  }

  // --- invariants ---
  /** The stored hint only moves forward: a late or duplicated notify never rolls it back. */
  val storedIsMaxDelivered = stored == maxDelivered
  val storedWithinCommitted = stored <= committed
  /** Clients never hear a lastNo that was not committed (client frames are not relayed). */
  val seenWithinCommitted = sockets.forall(s => seen.get(s) <= committed)
  /** Every connected socket knows the stored lastNo: by the hello when it joined late, by the broadcast otherwise. */
  val everySocketKnowsStored = sockets.forall(s => seen.get(s) >= stored)
  /** A socket only hears that a post was deleted when it was. */
  val heardOnlyDeleted = heardDeleted.keys().forall(s => heardDeleted.get(s).subseteq(deleted))
  val safety = storedIsMaxDelivered and storedWithinCommitted and seenWithinCommitted and everySocketKnowsStored and heardOnlyDeleted

  // --- reachability witnesses (violated by design) ---
  val neverBroadcast = not(sawBroadcast)
  val neverHello = not(sawHello)
  val neverPolicyClose = not(sawPolicyClose)
  val neverStaleNotify = not(sawStaleNotify)
  val neverRelayed = not(sawRelay)
}

module boardBatch {
  /** true models a driver that keeps the pending batch in a field: hibernation drops it. */
  const PENDING_IN_MEMORY: bool
  /** true models a client cache that replaces a row with whatever arrives (no max postCount). */
  const CLIENT_REPLACES: bool
  /** false models a room that forgets a deletion once the batch carrying it is flushed. */
  const TOMBSTONES: bool
  /** false models option B of the thread move design: the room forgets the move number. */
  const MOVE_ORDER: bool
  /** true narrows step to writes, moves and their delivery, so the races of a move are reached often. */
  const MOVES_ONLY: bool
  /** true narrows it further, to the overtaken upsert that neverStaleAfterMove looks for. */
  const STALE_ROW_ONLY: bool
  /** Which upserts pass while the thread is away, by the post count its departure carried: 0 none, 1 a larger one, 2 also the same. */
  const LET_BACK: int
  /** true lets a move's signal get lost (the notify, or the read of the row before it). */
  const LOSSY: bool

  pure val THREADS = Set(1, 2)
  pure val MAX_VERSION = 3
  pure val MAX_SOCKETS = 3
  /** The version of a deleted thread: final, larger than any post count. */
  pure val DELETED = 100
  /** The thread left this board: the client drops the row, as for a deletion, but nothing is final. */
  pure val DEPARTED = -1
  /** Moves of one thread: odd ones leave this board, even ones come back. */
  pure val MAX_MOVES = 3

  type Alarm = AlarmUnset | AlarmSet
  type BState =
    | BIdle({ pending: int -> int, alarm: Alarm, deleted: Set[int], placements: int -> Placed })
    | BQueued({ pending: int -> int, alarm: Alarm, deleted: Set[int], placements: int -> Placed })
    | BFlushing(int -> int)
    | BAnnouncing
  /** move is 0 for a plain upsert or deletion. count is the post count a departure carries, 0 for the others. */
  type Notice = { thread: int, version: int, move: int, count: int }
  /** The last move a room saw of a thread, and the count it carried. */
  type Placed = { move: int, count: int }
  type BEvent = BNotify(Notice) | BAlarm | BBoardDeleted
  type BEffect = StorePending(int -> int) | StoreDeleted(Set[int]) | StorePlacements(int -> Placed) | SetAlarm | ClearPending | BroadcastBatch(int -> int) | BroadcastBoardDeleted

  pure def max(a: int, b: int): int = if (a > b) a else b

  /** A deletion is final, a departure replaces an upsert, an arrival replaces a departure, else the newer version. */
  pure def mergeRow(current: int, v: int): int =
    if (current == DELETED or v == DELETED) DELETED else if (v == DEPARTED or current == DEPARTED) v else max(current, v)

  pure def merge(pending: int -> int, t: int, v: int): int -> int =
    if (pending.keys().contains(t)) pending.set(t, mergeRow(pending.get(t), v)) else pending.put(t, v)

  /** The move a room last saw of a thread, 0 for none. An odd one means the thread is away. */
  pure def moveOf(placements: int -> Placed, t: int): int = if (placements.keys().contains(t)) placements.get(t).move else 0

  pure def isAway(move: int): bool = move % 2 == 1

  /** The row was read after its commit, so on this board a count above the departure's can only follow a return. */
  pure def isMuted(placements: int -> Placed, c: Notice): bool =
    if (c.move > 0 or not(isRow(c.version)) or not(isAway(moveOf(placements, c.thread)))) false
    else if (LET_BACK == 0) true
    else if (LET_BACK == 1) c.version <= placements.get(c.thread).count
    else c.version < placements.get(c.thread).count

  pure def isRow(v: int): bool = v != DELETED and v != DEPARTED

  pure def isStaleMove(placements: int -> Placed, c: Notice): bool = c.move > 0 and c.move <= moveOf(placements, c.thread)

  // --- transition() ---
  pure def bTransition(st: BState, e: BEvent): BState = match st {
    | BIdle(i) => match e {
      | BNotify(c) =>
        if (i.deleted.contains(c.thread)) st
        else if (isStaleMove(i.placements, c)) st
        else if (isMuted(i.placements, c)) st
        else
          val merged = merge(i.pending, c.thread, c.version)
          val deleted = if (TOMBSTONES and c.version == DELETED) i.deleted.union(Set(c.thread)) else i.deleted
          val placements = if (MOVE_ORDER and c.move > 0) i.placements.put(c.thread, { move: c.move, count: c.count }) else i.placements
          if (merged == i.pending and i.alarm == AlarmSet and placements == i.placements and deleted == i.deleted) st
          else BQueued({ pending: merged, alarm: i.alarm, deleted: deleted, placements: placements })
      | BAlarm => if (i.pending.keys().size() > 0) BFlushing(i.pending) else st
      | BBoardDeleted => BAnnouncing
    }
    | _ => st
  }

  // --- fx() ---
  pure def bFx(st: BState): List[BEffect] = match st {
    | BIdle(_) => []
    | BQueued(q) => [StorePending(q.pending)].concat(if (q.alarm == AlarmUnset) [SetAlarm] else []).concat([StoreDeleted(q.deleted), StorePlacements(q.placements)])
    | BFlushing(b) => [ClearPending, BroadcastBatch(b)]
    | BAnnouncing => [BroadcastBoardDeleted]
  }

  var latest: int -> int
  var inflight: Set[Notice]
  var pending: int -> int
  var alarm: Alarm
  var sockets: Set[int]
  var views: int -> (int -> int)
  var nextSock: int
  var sawFlush: bool
  var sawMerged: bool
  var sawRegress: bool
  /** Tombstones in storage (the DO's `deleted` key). */
  var deletedStored: Set[int]
  var sawResurrect: bool
  /** Ghost: threads whose deletion has reached the room. */
  var knownDeleted: Set[int]
  var sawIgnoredStale: bool
  /** The board is deleted in D1, its boardDeleted notify is in flight, and the sockets that heard it. */
  var boardGone: bool
  var goneInflight: bool
  var heardGone: Set[int]
  /** Moves committed in D1 per thread. */
  var moves: int -> int
  /** Placements in storage (the DO's `placements` key). */
  var placedStored: int -> Placed
  /** Ghost: the newest move of each thread that has reached the room. */
  var knownMove: int -> int
  var sawBackWhileAway: bool
  /** Ghost: the largest count a departure of each thread carried, and the newest upsert that reached the room per thread:
      the moves committed and the newest move the room knew by then. */
  var leftWith: int -> int
  var heardUpsert: int -> { version: int, move: int, known: int }
  var sawLetBack: bool
  var sawCameBack: bool
  var sawIgnoredStaleMove: bool

  /** The client drops a deleted row and forgets it: a later upsert of that thread is a new row again. */
  pure def applyRow(current: int, incoming: int): int =
    if (incoming == DEPARTED) DELETED else if (CLIENT_REPLACES or current == DELETED) incoming else max(current, incoming)

  pure def applyBatch(view: int -> int, batch: int -> int): int -> int = batch.keys().fold(view, (acc, t) => acc.set(t, applyRow(acc.get(t), batch.get(t))))

  /** The client's row for some live thread went back to an older version. */
  pure def regresses(view: int -> int, batch: int -> int): bool = batch.keys().exists(t => view.get(t) != DELETED and applyBatch(view, batch).get(t) < view.get(t))


  pure def flushViews(vs: int -> (int -> int), socks: Set[int], batch: int -> int): int -> (int -> int) = socks.mapBy(x => applyBatch(vs.get(x), batch))

  pure def anyRegress(vs: int -> (int -> int), socks: Set[int], batch: int -> int): bool = socks.exists(x => regresses(vs.get(x), batch))

  /** The DO driver: rebuild from storage (pending) and the runtime alarm, one transition, fx when changed. */
  action handle(e: BEvent, alarmBefore: Alarm): bool = {
    val before = BIdle({ pending: pending, alarm: alarmBefore, deleted: deletedStored, placements: placedStored })
    val after = bTransition(before, e)
    val effects = if (after == before) [] else bFx(after)
    val flushed = effects.foldl(Map(), (acc, eff) => match eff { | BroadcastBatch(b) => b | _ => acc })
    val isFlush = flushed.keys().size() > 0
    all {
      pending' = effects.foldl(pending, (acc, eff) => match eff { | StorePending(p) => p | ClearPending => Map() | _ => acc }),
      alarm' = effects.foldl(alarmBefore, (acc, eff) => match eff { | SetAlarm => AlarmSet | _ => acc }),
      views' = if (isFlush) flushViews(views, sockets, flushed) else views,
      sawFlush' = (sawFlush or isFlush),
      sawMerged' = (sawMerged or flushed.keys().size() > 1),
      sawRegress' = (sawRegress or (isFlush and anyRegress(views, sockets, flushed))),
      deletedStored' = effects.foldl(deletedStored, (acc, eff) => match eff { | StoreDeleted(d) => d | _ => acc }),
      // A stale upsert flushed before the deletion reaches the room is recovered by that deletion (caughtUpWhenQuiet).
      sawResurrect' = (sawResurrect or (isFlush and flushed.keys().exists(t => knownDeleted.contains(t) and flushed.get(t) != DELETED))),
      placedStored' = effects.foldl(placedStored, (acc, eff) => match eff { | StorePlacements(p) => p | _ => acc }),
      knownMove' = match e { | BNotify(c) => knownMove.set(c.thread, max(knownMove.get(c.thread), c.move)) | _ => knownMove },
      sawBackWhileAway' = (sawBackWhileAway or (isFlush and flushed.keys().exists(t => isAway(knownMove.get(t)) and moves.get(t) == knownMove.get(t) and isRow(flushed.get(t))))),
      sawLetBack' = (sawLetBack or (isFlush and flushed.keys().exists(t => isAway(knownMove.get(t)) and isRow(flushed.get(t))))),
      heardUpsert' = match e { | BNotify(c) => if (c.move == 0 and isRow(c.version) and c.version >= heardUpsert.get(c.thread).version) heardUpsert.set(c.thread, { version: c.version, move: moves.get(c.thread), known: knownMove.get(c.thread) }) else heardUpsert | _ => heardUpsert },
      sawCameBack' = (sawCameBack or (isFlush and flushed.keys().exists(t => knownMove.get(t) > 0 and not(isAway(knownMove.get(t))) and isRow(flushed.get(t))))),
      sawIgnoredStaleMove' = (sawIgnoredStaleMove or (after == before and match e { | BNotify(c) => not(deletedStored.contains(c.thread)) and isStaleMove(placedStored, c) | _ => false })),
      knownDeleted' = match e { | BNotify(c) => if (c.version == DELETED) knownDeleted.union(Set(c.thread)) else knownDeleted | _ => knownDeleted },
      sawIgnoredStale' = (sawIgnoredStale or (after == before and match e { | BNotify(c) => deletedStored.contains(c.thread) and c.version != DELETED | _ => false })),
      heardGone' = if (effects.select(x => x == BroadcastBoardDeleted).length() > 0) heardGone.union(sockets) else heardGone,
    }
  }

  pure val NONE = THREADS.mapBy(_ => 0)

  action init = all {
    latest' = NONE,
    inflight' = Set(),
    pending' = Map(),
    alarm' = AlarmUnset,
    sockets' = Set(),
    views' = Map(),
    nextSock' = 1,
    sawFlush' = false,
    sawMerged' = false,
    sawRegress' = false,
    deletedStored' = Set(),
    sawResurrect' = false,
    knownDeleted' = Set(),
    sawIgnoredStale' = false,
    boardGone' = false,
    goneInflight' = false,
    heardGone' = Set(),
    moves' = NONE,
    placedStored' = Map(),
    knownMove' = NONE,
    sawBackWhileAway' = false,
    leftWith' = NONE,
    heardUpsert' = THREADS.mapBy(_ => { version: 0, move: 0, known: 0 }),
    sawLetBack' = false,
    sawCameBack' = false,
    sawIgnoredStaleMove' = false,
  }

  action keepGone = all { boardGone' = boardGone, goneInflight' = goneInflight }

  action keepRoomMoves = all {
    placedStored' = placedStored, knownMove' = knownMove,
    sawBackWhileAway' = sawBackWhileAway, sawCameBack' = sawCameBack, sawIgnoredStaleMove' = sawIgnoredStaleMove,
    heardUpsert' = heardUpsert, sawLetBack' = sawLetBack,
  }

  action keepMoves = all { moves' = moves, leftWith' = leftWith, keepRoomMoves }

  /** create_thread / post commits a new version and sends notify through waitUntil (to the thread's board only). */
  action commit = {
    nondet t = THREADS.oneOf()
    all {
      latest.get(t) < MAX_VERSION,
      latest' = latest.set(t, latest.get(t) + 1),
      inflight' = if (isAway(moves.get(t))) inflight else inflight.union(Set({ thread: t, version: latest.get(t) + 1, move: 0, count: 0 })),
      pending' = pending, alarm' = alarm, sockets' = sockets, views' = views, nextSock' = nextSock,
      sawFlush' = sawFlush, sawMerged' = sawMerged, sawRegress' = sawRegress,
      deletedStored' = deletedStored, sawResurrect' = sawResurrect, sawIgnoredStale' = sawIgnoredStale, knownDeleted' = knownDeleted,
      keepGone, heardGone' = heardGone, keepMoves,
    }
  }

  /** delete_thread / delete_board: the thread's final version, sent like any other change. */
  action deleteThread = {
    nondet t = THREADS.oneOf()
    all {
      latest.get(t) != DELETED,
      latest' = latest.set(t, DELETED),
      inflight' = if (isAway(moves.get(t))) inflight else inflight.union(Set({ thread: t, version: DELETED, move: 0, count: 0 })),
      pending' = pending, alarm' = alarm, sockets' = sockets, views' = views, nextSock' = nextSock,
      sawFlush' = sawFlush, sawMerged' = sawMerged, sawRegress' = sawRegress,
      deletedStored' = deletedStored, sawResurrect' = sawResurrect, sawIgnoredStale' = sawIgnoredStale, knownDeleted' = knownDeleted,
      keepGone, heardGone' = heardGone, keepMoves,
    }
  }

  /** move_thread commits move n of a live thread of this board and sends departed through waitUntil. */
  action leave = {
    nondet t = THREADS.oneOf()
    moveThread(t, false, DEPARTED, latest.get(t))
  }

  /** The thread is moved back: arrived carries the row as read after that commit. */
  action comeBack = {
    nondet t = THREADS.oneOf()
    moveThread(t, true, latest.get(t), 0)
  }

  action moveThread(t: int, away: bool, version: int, count: int): bool = all {
    latest.get(t) > 0,
    latest.get(t) != DELETED,
    moves.get(t) < MAX_MOVES,
    isAway(moves.get(t)) == away,
    moves' = moves.set(t, moves.get(t) + 1),
    inflight' = inflight.union(Set({ thread: t, version: version, move: moves.get(t) + 1, count: count })),
    leftWith' = leftWith.set(t, max(leftWith.get(t), count)),
    latest' = latest, pending' = pending, alarm' = alarm, sockets' = sockets, views' = views, nextSock' = nextSock,
    sawFlush' = sawFlush, sawMerged' = sawMerged, sawRegress' = sawRegress,
    deletedStored' = deletedStored, sawResurrect' = sawResurrect, sawIgnoredStale' = sawIgnoredStale, knownDeleted' = knownDeleted,
    keepGone, heardGone' = heardGone, keepRoomMoves,
  }

  /** A notify reaches the DO, in any order; a runtime retry can deliver it again. */
  action deliverNotify = {
    nondet c = inflight.oneOf()
    nondet keep = Set(true, false).oneOf()
    all {
      inflight.size() > 0,
      handle(BNotify(c), alarm),
      inflight' = if (keep) inflight else inflight.exclude(Set(c)),
      latest' = latest, sockets' = sockets, nextSock' = nextSock, keepGone, moves' = moves, leftWith' = leftWith,
    }
  }

  action keepRoom = all {
    latest' = latest, pending' = pending, alarm' = alarm, sockets' = sockets, views' = views, nextSock' = nextSock,
    sawFlush' = sawFlush, sawMerged' = sawMerged, sawRegress' = sawRegress,
    deletedStored' = deletedStored, sawResurrect' = sawResurrect, sawIgnoredStale' = sawIgnoredStale, knownDeleted' = knownDeleted,
    keepGone, heardGone' = heardGone, moves' = moves, keepRoomMoves,
  }

  /** The runtime gave up on a move's signal, or the read before it failed. */
  action loseMove = {
    nondet c = inflight.oneOf()
    all { LOSSY, inflight.size() > 0, c.move > 0, inflight' = inflight.exclude(Set(c)), leftWith' = leftWith, keepRoom }
  }

  /** The row of a departure is read some time after the move, so its count can include later posts, wherever they were written. */
  action readLate = {
    nondet c = inflight.oneOf()
    all {
      inflight.size() > 0,
      c.version == DEPARTED,
      latest.get(c.thread) != DELETED,
      latest.get(c.thread) > c.count,
      inflight' = inflight.exclude(Set(c)).union(Set({ ...c, count: latest.get(c.thread) })),
      leftWith' = leftWith.set(c.thread, max(leftWith.get(c.thread), latest.get(c.thread))),
      keepRoom,
    }
  }

  /** The runtime fires the alarm (it unsets itself before alarm() runs). */
  action fireAlarm = all {
    alarm == AlarmSet,
    handle(BAlarm, AlarmUnset),
    latest' = latest, inflight' = inflight, sockets' = sockets, nextSock' = nextSock, keepGone, moves' = moves, leftWith' = leftWith,
  }

  /** Eviction after hibernation: fields are gone; storage and the runtime alarm stay. */
  action hibernate = all {
    pending' = if (PENDING_IN_MEMORY) Map() else pending,
    latest' = latest, inflight' = inflight, alarm' = alarm, sockets' = sockets, views' = views, nextSock' = nextSock,
    sawFlush' = sawFlush, sawMerged' = sawMerged, sawRegress' = sawRegress,
    deletedStored' = deletedStored, sawResurrect' = sawResurrect, sawIgnoredStale' = sawIgnoredStale, knownDeleted' = knownDeleted,
    keepGone, heardGone' = heardGone, keepMoves,
  }

  /** A browser opens the board: the open triggers a list refetch, so its view starts at latest. */
  action connect = all {
    nextSock <= MAX_SOCKETS,
    sockets' = sockets.union(Set(nextSock)),
    views' = views.put(nextSock, shown),
    nextSock' = nextSock + 1,
    latest' = latest, inflight' = inflight, pending' = pending, alarm' = alarm,
    sawFlush' = sawFlush, sawMerged' = sawMerged, sawRegress' = sawRegress,
    deletedStored' = deletedStored, sawResurrect' = sawResurrect, sawIgnoredStale' = sawIgnoredStale, knownDeleted' = knownDeleted,
    keepGone, heardGone' = heardGone, keepMoves,
  }

  /** delete_board soft-deletes the board in D1 and sends boardDeleted through waitUntil. */
  action deleteBoard = all {
    not(boardGone),
    boardGone' = true, goneInflight' = true,
    latest' = latest, inflight' = inflight, pending' = pending, alarm' = alarm, sockets' = sockets, views' = views, nextSock' = nextSock,
    sawFlush' = sawFlush, sawMerged' = sawMerged, sawRegress' = sawRegress,
    deletedStored' = deletedStored, sawResurrect' = sawResurrect, sawIgnoredStale' = sawIgnoredStale, knownDeleted' = knownDeleted, heardGone' = heardGone,
    keepMoves,
  }

  /** The boardDeleted notify reaches the DO; a runtime retry can deliver it again. */
  action deliverBoardDeleted = {
    nondet keep = Set(true, false).oneOf()
    all {
      goneInflight,
      handle(BBoardDeleted, alarm),
      goneInflight' = keep, boardGone' = boardGone,
      latest' = latest, inflight' = inflight, sockets' = sockets, nextSock' = nextSock, moves' = moves, leftWith' = leftWith,
    }
  }

  action fullStep = any { commit, leave, comeBack, deleteThread, deliverNotify, fireAlarm, hibernate, connect, deleteBoard, deliverBoardDeleted, loseMove, readLate }

  /** Repeats are weights: moves and deliveries are picked more often than a deletion. */
  action moveStep = any { commit, commit, leave, leave, comeBack, comeBack, deliverNotify, deliverNotify, deliverNotify, fireAlarm, fireAlarm, connect, deleteThread, loseMove, readLate }

  /** Part of moveStep: an open page, then posts, moves and their delivery in any order. */
  action staleRowStep = if (sockets.size() == 0) connect else any { commit, leave, comeBack, deliverNotify, deliverNotify, deliverNotify, fireAlarm }

  action step = if (STALE_ROW_ONLY) staleRowStep else if (MOVES_ONLY) moveStep else fullStep

  /** What a board page shows of D1 when it pulls: no row for a thread that is away. */
  val shown = THREADS.mapBy(t => if (isAway(moves.get(t))) DELETED else latest.get(t))

  // --- invariants ---
  /** A pending batch always has an alarm that will flush it. */
  val noStrandedBatch = pending.keys().size() > 0 implies alarm == AlarmSet
  val viewWithinLatest = sockets.forall(s => THREADS.forall(t =>
    views.get(s).get(t) <= latest.get(t) or (views.get(s).get(t) == DELETED and moves.get(t) > 0)))
  /** A row never goes back to an older version, even when a late retry is flushed after a newer one. */
  val viewMonotone = not(sawRegress)
  /** Once the room has the deletion, it never broadcasts that thread again, whatever late retry arrives. */
  val deletedStaysDeleted = not(sawResurrect)
  /** Once the room has the newest departure, no flush shows the thread until it is moved back. A thread that came back
      and left again may show until the second departure lands, or until the pull if that one is lost. */
  val awayStaysAway = not(sawBackWhileAway)
  val quiet = inflight.size() == 0 and pending.keys().size() == 0 and alarm == AlarmUnset
  pure def hasRow(v: int): bool = v != DELETED and v != 0
  /** Once every notify is delivered and flushed, every open board shows the latest version of a thread that never
      moved, and no row of a deleted one, wherever it was deleted. */
  val caughtUpWhenQuiet = quiet implies sockets.forall(s => THREADS.forall(t =>
    (moves.get(t) == 0 or latest.get(t) == DELETED) implies views.get(s).get(t) == shown.get(t)))
  /** Once quiet, a moved live thread has a row only while it is here, and always then. The row may be older: an upsert
      overtook `arrived`, or came before a late `departed` (accepted in the design). The periodic pull repairs it
      within 90 s on a visible page, however busy the room (stream-lifecycle.qnt, module ticker). */
  val placedWhenQuiet = quiet implies sockets.forall(s => THREADS.forall(t =>
    (moves.get(t) > 0 and latest.get(t) != DELETED) implies all {
      hasRow(views.get(s).get(t)) iff not(isAway(moves.get(t))),
      hasRow(views.get(s).get(t)) implies views.get(s).get(t) <= latest.get(t),
    }))
  /** Even if `arrived` was lost, a post written after the return (more posts than any departure carried) gives the thread its row. */
  val shownAfterReturn = quiet implies sockets.forall(s => THREADS.forall(t =>
    (latest.get(t) != DELETED and moves.get(t) > 0 and not(isAway(moves.get(t)))
      and heardUpsert.get(t).move == moves.get(t) and heardUpsert.get(t).known == knownMove.get(t) and heardUpsert.get(t).version > leftWith.get(t))
      implies hasRow(views.get(s).get(t))))
  /** boardDeleted is heard only once the board is deleted, and announcing it leaves the batch as it was. */
  val goneOnlyWhenDeleted = heardGone.size() > 0 implies boardGone
  val safety = noStrandedBatch and viewWithinLatest and viewMonotone and caughtUpWhenQuiet and placedWhenQuiet and deletedStaysDeleted and goneOnlyWhenDeleted and awayStaysAway and shownAfterReturn
  /** What still holds when a move's signal is lost: the page may lack or keep a row until its pull. */
  val lossySafety = noStrandedBatch and viewWithinLatest and viewMonotone and deletedStaysDeleted and goneOnlyWhenDeleted and awayStaysAway and shownAfterReturn

  // --- reachability witnesses (violated by design) ---
  val neverFlush = not(sawFlush)
  val neverMergedBatch = not(sawMerged)
  val neverIgnoredStale = not(sawIgnoredStale)
  val neverAnnouncedGone = heardGone.size() == 0
  val neverCameBack = not(sawCameBack)
  /** An upsert brings back a thread whose arrival the room has not seen. */
  val neverLetBack = not(sawLetBack)
  val neverIgnoredStaleMove = not(sawIgnoredStaleMove)
  /** The accepted stale row: a moved thread that is here shows an older version until the board's periodic pull. */
  val neverStaleAfterMove = quiet implies sockets.forall(s => THREADS.forall(t =>
    (moves.get(t) > 0 and latest.get(t) != DELETED and not(isAway(moves.get(t)))) implies views.get(s).get(t) == latest.get(t)))
}

module socketLease {
  /** false models a broadcast that goes to every open socket without looking at its deadline. */
  const SWEEP: bool
  /** true models the batch taking any alarm already set for its own, however late that alarm is. */
  const ANY_ALARM: bool
  /** true models accept setting the alarm to its own deadline over an earlier one. */
  const OVERWRITE: bool
  /** false models alarm() leaving no alarm behind for the sockets still open. */
  const REARM: bool
  /** false models a deadline that is the session end alone. */
  const CAP: bool

  pure val MAX_TIME = 30
  pure val MAX_AGE = 8
  /** BOARD_BATCH_MS: a pending change waits at most this long. */
  pure val BATCH = 2
  pure val MAX_SOCKETS = 4

  type Alarm = NoAlarm | At(int)
  type Lease = { deadline: int, acceptedAt: int }
  type Leases = int -> Lease
  type LState =
    | LIdle(Leases)
    | LSending({ expired: Set[int], live: Set[int] })
    | LSettling({ expired: Set[int], wake: Alarm })
  type LEvent = Signal(int) | Settle({ now: int, alarm: Alarm, pending: bool })
  type LEffect = Close(Set[int]) | SendTo(Set[int]) | SetAlarmAt(int)
  /** The session end the service passes on: a time, none in development, or a missing / malformed value. */
  type SessionEnd = EndsAt(int) | Unbounded | Unreadable
  type Admitted = Refused | Until(int)

  pure def min(a: int, b: int): int = if (a < b) a else b

  pure def admitUntil(session: SessionEnd, t: int): Admitted = match session {
    | EndsAt(e) => if (e <= t) Refused else Until(if (CAP) min(e, t + MAX_AGE) else e)
    | Unbounded => Until(t + MAX_AGE)
    | Unreadable => Refused
  }

  pure def expiredAt(ls: Leases, t: int): Set[int] = ls.keys().filter(s => ls.get(s).deadline <= t)

  /** The earliest time the room must wake by: the first live deadline, or a pending batch. */
  pure def earliest(times: Set[int]): Alarm =
    times.fold(NoAlarm, (acc, t) => match acc { | NoAlarm => At(t) | At(a) => At(min(a, t)) })

  /** An alarm already set for that time or earlier is kept (NoAlarm = nothing to set). */
  pure def moveEarlier(current: Alarm, wanted: Alarm): Alarm = match wanted {
    | NoAlarm => NoAlarm
    | At(w) => match current {
      | NoAlarm => At(w)
      | At(a) => if (OVERWRITE or w < a) At(w) else NoAlarm
    }
  }

  // --- transition() ---
  pure def lTransition(st: LState, e: LEvent): LState = match st {
    | LIdle(ls) => match e {
      | Signal(t) =>
        val gone = if (SWEEP) expiredAt(ls, t) else Set()
        LSending({ expired: gone, live: ls.keys().exclude(gone) })
      | Settle(x) =>
        val gone = expiredAt(ls, x.now)
        val deadlines = ls.keys().exclude(gone).map(s => ls.get(s).deadline)
        val times = if (x.pending) deadlines.union(Set(x.now + BATCH)) else deadlines
        LSettling({ expired: gone, wake: moveEarlier(x.alarm, earliest(times)) })
    }
    | _ => st
  }

  // --- fx() ---
  pure def lFx(st: LState): List[LEffect] = match st {
    | LIdle(_) => []
    | LSending(x) => [Close(x.expired), SendTo(x.live)]
    | LSettling(x) => [Close(x.expired)].concat(match x.wake { | NoAlarm => [] | At(t) => [SetAlarmAt(t)] })
  }

  var now: int
  var leases: Leases
  var nextSock: int
  var alarm: Alarm
  /** alarm() threw and waits for its retry: getAlarm() may then answer null or the old time. */
  var retrying: bool
  /** A stored batch, with the time it is due by (a ghost: the room stores no due time). */
  var pending: Alarm
  var sentLate: bool
  var sawAlarmClose: bool
  var sawSignalClose: bool
  var sawEarly: bool
  var sawFailure: bool
  var sawFlushAfterFailure: bool

  pure def closedBy(effects: List[LEffect]): Set[int] = effects.foldl(Set(), (acc, eff) => match eff { | Close(x) => acc.union(x) | _ => acc })
  pure def sentBy(effects: List[LEffect]): Set[int] = effects.foldl(Set(), (acc, eff) => match eff { | SendTo(x) => acc.union(x) | _ => acc })
  pure def alarmBy(effects: List[LEffect], before: Alarm): Alarm = effects.foldl(before, (acc, eff) => match eff { | SetAlarmAt(t) => At(t) | _ => acc })
  pure def without(ls: Leases, gone: Set[int]): Leases = ls.keys().exclude(gone).mapBy(s => ls.get(s))
  pure def late(ls: Leases, receivers: Set[int], t: int): bool = receivers.exists(s => ls.get(s).deadline <= t)

  /** Sockets 1..n were accepted before deadlines existed: no attachment, read as 0. */
  action init = {
    nondet legacy = 0.to(2).oneOf()
    all {
      now' = 1,
      leases' = 1.to(legacy).mapBy(_ => { deadline: 0, acceptedAt: 0 }),
      nextSock' = legacy + 1,
      alarm' = NoAlarm, retrying' = false, pending' = NoAlarm,
      sentLate' = false, sawAlarmClose' = false, sawSignalClose' = false, sawEarly' = false, sawFailure' = false, sawFlushAfterFailure' = false,
    }
  }

  action keepSeen = all {
    sawAlarmClose' = sawAlarmClose, sawEarly' = sawEarly, sawFailure' = sawFailure, sawFlushAfterFailure' = sawFlushAfterFailure,
  }

  action tick = all {
    now < MAX_TIME,
    now' = now + 1,
    leases' = leases, nextSock' = nextSock, alarm' = alarm, retrying' = retrying, pending' = pending, sentLate' = sentLate,
    sawSignalClose' = sawSignalClose, keepSeen,
  }

  /** fetch: a refused upgrade never becomes a socket; an accepted one is stored with its deadline, then settles. */
  action accept = {
    nondet end = (now - 2).to(now + 2 * MAX_AGE).oneOf()
    nondet session = Set(EndsAt(end), Unbounded, Unreadable).oneOf()
    nondet hidden = Set(true, false).oneOf()
    val visible = if (retrying and hidden) NoAlarm else alarm
    val joined = match admitUntil(session, now) {
      | Refused => leases
      | Until(d) => leases.put(nextSock, { deadline: d, acceptedAt: now })
    }
    val effects = if (joined == leases) [] else lFx(lTransition(LIdle(joined), Settle({ now: now, alarm: visible, pending: pending != NoAlarm })))
    all {
      nextSock <= MAX_SOCKETS,
      leases' = without(joined, closedBy(effects)),
      nextSock' = if (joined == leases) nextSock else nextSock + 1,
      alarm' = alarmBy(effects, alarm),
      retrying' = (retrying and alarmBy(effects, NoAlarm) == NoAlarm),
      now' = now, pending' = pending, sentLate' = sentLate, sawSignalClose' = sawSignalClose, keepSeen,
    }
  }

  /** posted / deleted / boardDeleted: broadcast at once, with no alarm involved. */
  action signal = {
    val effects = lFx(lTransition(LIdle(leases), Signal(now)))
    all {
      leases' = without(leases, closedBy(effects)),
      sentLate' = (sentLate or late(leases, sentBy(effects), now)),
      sawSignalClose' = (sawSignalClose or closedBy(effects).size() > 0),
      now' = now, nextSock' = nextSock, alarm' = alarm, retrying' = retrying, pending' = pending, keepSeen,
    }
  }

  /** A board change is stored; the alarm moves to now + BATCH unless one that soon is set (batchAlarmMark). */
  action boardChange = {
    nondet hidden = Set(true, false).oneOf()
    val visible = if (retrying and hidden) NoAlarm else alarm
    val soonEnough = match visible { | NoAlarm => false | At(a) => ANY_ALARM or a <= now + BATCH }
    all {
      pending' = if (pending == NoAlarm) At(now + BATCH) else pending,
      alarm' = if (soonEnough) alarm else At(now + BATCH),
      retrying' = (retrying and soonEnough),
      now' = now, leases' = leases, nextSock' = nextSock, sentLate' = sentLate, sawSignalClose' = sawSignalClose, keepSeen,
    }
  }

  /** The browser leaves; the alarm set for it stays and fires early for everybody else. */
  action leave = {
    nondet s = leases.keys().oneOf()
    all {
      leases' = without(leases, Set(s)),
      now' = now, nextSock' = nextSock, alarm' = alarm, retrying' = retrying, pending' = pending, sentLate' = sentLate,
      sawSignalClose' = sawSignalClose, keepSeen,
    }
  }

  type Outcome = Done | FailsFirst | FailsAfterFlush

  /** alarm(): flush what is pending (a broadcast), then settle. A run that throws is retried by the runtime. */
  action fireAlarm = {
    nondet outcome = Set(Done, FailsFirst, FailsAfterFlush).oneOf()
    val flushes = outcome != FailsFirst and pending != NoAlarm
    val sent = if (flushes) lFx(lTransition(LIdle(leases), Signal(now))) else []
    val stillOpen = without(leases, closedBy(sent))
    val settled = if (outcome == Done) lFx(lTransition(LIdle(stillOpen), Settle({ now: now, alarm: NoAlarm, pending: false }))) else []
    all {
      match alarm { | NoAlarm => false | At(a) => a <= now },
      leases' = without(stillOpen, closedBy(settled)),
      sentLate' = (sentLate or late(leases, sentBy(sent), now)),
      pending' = if (flushes) NoAlarm else pending,
      alarm' = if (outcome == Done) { if (REARM) alarmBy(settled, NoAlarm) else NoAlarm } else alarm,
      retrying' = (outcome != Done),
      sawAlarmClose' = (sawAlarmClose or closedBy(settled).size() > 0),
      sawEarly' = (sawEarly or (outcome == Done and pending == NoAlarm and leases.keys().size() > 0 and closedBy(settled).size() == 0)),
      sawFailure' = (sawFailure or outcome != Done),
      sawFlushAfterFailure' = (sawFlushAfterFailure or (retrying and flushes)),
      now' = now, nextSock' = nextSock, sawSignalClose' = sawSignalClose,
    }
  }

  action step = any { tick, accept, signal, boardChange, all { leases.keys().size() > 0, leave }, fireAlarm }

  // --- invariants ---
  /** No signal goes to a socket at or after its deadline, however late the alarm runs. */
  val nothingAfterDeadline = not(sentLate)
  pure def coveredBy(al: Alarm, t: int): bool = match al { | NoAlarm => false | At(a) => a <= t }
  /** A pending batch has an alarm no later than its due time; after a failed run, no later than one batch away. */
  val batchAlarmInTime = match pending {
    | NoAlarm => true
    | At(due) => coveredBy(alarm, if (sawFailure and due < now + BATCH) now + BATCH else due)
  }
  /** Every open socket has an alarm no later than its deadline (one from before deadlines existed goes at the next event). */
  val socketAlarmInTime = leases.keys().forall(s =>
    val d = leases.get(s).deadline
    d == 0 or coveredBy(alarm, if (sawFailure and d < now + BATCH) now + BATCH else d))
  val lifetimeCapped = leases.keys().forall(s => leases.get(s).deadline <= leases.get(s).acceptedAt + MAX_AGE)
  val safety = nothingAfterDeadline and batchAlarmInTime and socketAlarmInTime and lifetimeCapped

  // --- reachability witnesses (violated by design) ---
  val neverClosedByAlarm = not(sawAlarmClose)
  val neverClosedBySignal = not(sawSignalClose)
  val neverEarlyAlarm = not(sawEarly)
  val neverFlushedAfterFailure = not(sawFlushAfterFailure)
}

module threadCorrect {
  import threadRoom(STORE_MAX = true, RELAY = false, HELLO = true, STORE_DELETED = false).*
}

module threadBugStoreLatest {
  import threadRoom(STORE_MAX = false, RELAY = false, HELLO = true, STORE_DELETED = false).*
}

module threadBugRelay {
  import threadRoom(STORE_MAX = true, RELAY = true, HELLO = true, STORE_DELETED = false).*
}

module threadBugNoHello {
  import threadRoom(STORE_MAX = true, RELAY = false, HELLO = false, STORE_DELETED = false).*
}

module threadBugStoreDeleted {
  import threadRoom(STORE_MAX = true, RELAY = false, HELLO = true, STORE_DELETED = true).*
}

module boardCorrect {
  import boardBatch(PENDING_IN_MEMORY = false, CLIENT_REPLACES = false, TOMBSTONES = true, MOVE_ORDER = true, MOVES_ONLY = false, STALE_ROW_ONLY = false, LET_BACK = 1, LOSSY = false).*
}

module boardMoves {
  import boardBatch(PENDING_IN_MEMORY = false, CLIENT_REPLACES = false, TOMBSTONES = true, MOVE_ORDER = true, MOVES_ONLY = true, STALE_ROW_ONLY = false, LET_BACK = 1, LOSSY = false).*
}

module boardStaleRow {
  import boardBatch(PENDING_IN_MEMORY = false, CLIENT_REPLACES = false, TOMBSTONES = true, MOVE_ORDER = true, MOVES_ONLY = true, STALE_ROW_ONLY = true, LET_BACK = 1, LOSSY = false).*
}

module boardLostMoves {
  import boardBatch(PENDING_IN_MEMORY = false, CLIENT_REPLACES = false, TOMBSTONES = true, MOVE_ORDER = true, MOVES_ONLY = true, STALE_ROW_ONLY = false, LET_BACK = 1, LOSSY = true).*
}

module boardBugNeverLetBack {
  import boardBatch(PENDING_IN_MEMORY = false, CLIENT_REPLACES = false, TOMBSTONES = true, MOVE_ORDER = true, MOVES_ONLY = true, STALE_ROW_ONLY = false, LET_BACK = 0, LOSSY = true).*
}

module boardBugLetSameBack {
  import boardBatch(PENDING_IN_MEMORY = false, CLIENT_REPLACES = false, TOMBSTONES = true, MOVE_ORDER = true, MOVES_ONLY = true, STALE_ROW_ONLY = false, LET_BACK = 2, LOSSY = true).*
}

module boardBugPendingInMemory {
  import boardBatch(PENDING_IN_MEMORY = true, CLIENT_REPLACES = false, TOMBSTONES = true, MOVE_ORDER = true, MOVES_ONLY = false, STALE_ROW_ONLY = false, LET_BACK = 1, LOSSY = false).*
}

module boardBugClientReplaces {
  import boardBatch(PENDING_IN_MEMORY = false, CLIENT_REPLACES = true, TOMBSTONES = true, MOVE_ORDER = true, MOVES_ONLY = false, STALE_ROW_ONLY = false, LET_BACK = 1, LOSSY = false).*
}

module boardBugNoTombstone {
  import boardBatch(PENDING_IN_MEMORY = false, CLIENT_REPLACES = false, TOMBSTONES = false, MOVE_ORDER = true, MOVES_ONLY = false, STALE_ROW_ONLY = false, LET_BACK = 1, LOSSY = false).*
}

module boardBugNoMoveOrder {
  import boardBatch(PENDING_IN_MEMORY = false, CLIENT_REPLACES = false, TOMBSTONES = true, MOVE_ORDER = false, MOVES_ONLY = false, STALE_ROW_ONLY = false, LET_BACK = 1, LOSSY = false).*
}

module leaseCorrect {
  import socketLease(SWEEP = true, ANY_ALARM = false, OVERWRITE = false, REARM = true, CAP = true).*
}

module leaseBugNoSweep {
  import socketLease(SWEEP = false, ANY_ALARM = false, OVERWRITE = false, REARM = true, CAP = true).*
}

module leaseBugAnyAlarm {
  import socketLease(SWEEP = true, ANY_ALARM = true, OVERWRITE = false, REARM = true, CAP = true).*
}

module leaseBugOverwrite {
  import socketLease(SWEEP = true, ANY_ALARM = false, OVERWRITE = true, REARM = true, CAP = true).*
}

module leaseBugNoRearm {
  import socketLease(SWEEP = true, ANY_ALARM = false, OVERWRITE = false, REARM = false, CAP = true).*
}

module leaseBugNoCap {
  import socketLease(SWEEP = true, ANY_ALARM = false, OVERWRITE = false, REARM = true, CAP = false).*
}
