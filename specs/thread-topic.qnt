// -*- mode: Bluespec; -*-
/**
 * The topics an admin wants discussed now (docs/superpowers/specs/2026-12-24-current-topic-design.md, 状態 and D1).
 *
 * A topic is one thread, one line (`ask`) and a deadline. At most three are active, at most one per thread. It ends when
 * the admin stops it, when another topic replaces it on its thread, at its deadline, or when its thread can no longer be
 * written to (1000 posts, archived, deleted). Only the first two are written when they happen: the deadline and the
 * thread are judged when the topic is read, and there is no cron. Setting is one D1 batch: close the thread's unended
 * row, then insert, both on condition that the thread is writable and that fewer than three other threads have an active
 * topic: a thread whose topic is active is therefore never refused for that limit. A page may still show a topic that has
 * ended since: ending it names its id and must leave a newer one alone.
 *
 * Mirrors the plan (docs/superpowers/plans/2026-12-24-current-topic.md):
 *   rows                <-> thread_topics rows (id, thread_id, ask, ends_at, end_reason; "none" while ended_at is NULL)
 *   active              <-> what every read returns: unended, ends_at > now, thread writable
 *   setTopic(thread, ask) <-> set_topic: the same ask on an active topic answers it; else the batch, or a refusal
 *   endTopic(id)        <-> end_topic on a topic the page lists
 *   endStale(id)        <-> end_topic from a page that still shows a topic that is no longer active
 *   tick                <-> time passing (a duration here is a few ticks, not days)
 *   fill                <-> the thread reaching 1000 posts or being archived
 *   deleteThread        <-> the thread or its board being deleted
 * fill and deleteThread are one-way: thread-lifecycle has no event that makes a full, archived or deleted thread open again.
 *
 * Commands (from the repo root, MISE_EXEC_AUTO_INSTALL=0):
 *   mise exec -- quint typecheck specs/thread-topic.qnt
 *   mise exec -- quint run specs/thread-topic.qnt --main=correct --invariant=safety --max-samples 100000 --max-steps 20           # holds
 *   mise exec -- quint run specs/thread-topic.qnt --main=bugNoCap --invariant=atMostThree --max-samples 100000 --max-steps 20     # violated (bug instance)
 *   mise exec -- quint run specs/thread-topic.qnt --main=bugCloseBeforeCheck --invariant=refusedKeepsOld --max-samples 100000 --max-steps 20 # violated (bug instance)
 *   mise exec -- quint run specs/thread-topic.qnt --main=bugEndByThread --invariant=staleEndSparesNew --max-samples 100000 --max-steps 20 # violated (bug instance)
 *   mise exec -- quint run specs/thread-topic.qnt --main=bugCountOwn --invariant=activeNeverRefused --max-samples 100000 --max-steps 20 # violated (bug instance)
 */
module threadTopic {
  /** false models a set that forgets the limit on active topics. */
  const CAPPED: bool
  /** false models a batch whose closing statement has no condition: a refused set still closes the thread's row. */
  const CHECK_BEFORE_CLOSE: bool
  /** false models an end that names the thread: it ends whatever is on that thread now. */
  const END_BY_ID: bool
  /** false models a limit that counts the thread's own topic, which the new one would replace. */
  const OTHERS_ONLY: bool

  pure val THREADS = Set(1, 2, 3, 4, 5)
  pure val ASKS = Set(1, 2)
  pure val DURATIONS = Set(2, 6)
  pure val MAX_ACTIVE = 3

  type Row = { id: int, thread: int, ask: int, endsAt: int, end: str }
  type State = {
    rows: Set[Row],
    clock: int,
    unwritable: Set[int],
    nextID: int,
    /** Ghost: every id ever seen not active. */
    gone: Set[int],
    /** Ghost: a refused set changed a row. */
    refusedWrote: bool,
    /** Ghost: an end changed a row other than the one it named. */
    endedOther: bool,
    /** Ghost: a set was refused by the limit on a thread whose topic was active. */
    refusedActive: bool,
  }

  var s: State

  pure def isActive(st: State, r: Row): bool = r.end == "none" and r.endsAt > st.clock and not(st.unwritable.contains(r.thread))

  pure def activeRows(st: State): Set[Row] = st.rows.filter(r => isActive(st, r))

  pure def remember(st: State): State = { ...st, gone: st.gone.union(st.rows.filter(r => not(isActive(st, r))).map(r => r.id)) }

  /** The batch's first statement: the thread's unended row is written as expired or replaced. */
  pure def closeThread(st: State, t: int): Set[Row] =
    st.rows.map(r => if (r.thread == t and r.end == "none") { ...r, end: if (r.endsAt <= st.clock) "expired" else "replaced" } else r)

  pure def afterSet(st: State, t: int, ask: int, duration: int, capped: bool, checkFirst: bool, othersOnly: bool): State = {
    val resent = activeRows(st).exists(r => r.thread == t and r.ask == ask)
    val counted = activeRows(st).filter(r => not(othersOnly) or r.thread != t).size()
    val ownActive = activeRows(st).exists(r => r.thread == t)
    val allowed = not(st.unwritable.contains(t)) and (not(capped) or counted < MAX_ACTIVE)
    val row = { id: st.nextID, thread: t, ask: ask, endsAt: st.clock + duration, end: "none" }
    val refusedRows = if (checkFirst) st.rows else closeThread(st, t)
    if (resent) st
    else if (allowed) { ...st, rows: closeThread(st, t).union(Set(row)), nextID: st.nextID + 1 }
    else { ...st, rows: refusedRows, refusedWrote: st.refusedWrote or refusedRows != st.rows, refusedActive: st.refusedActive or ownActive }
  }

  /** UPDATE … WHERE id = ? of a topic that is active; the row that has the id always exists. */
  pure def afterEnd(st: State, named: Row, byID: bool): State = {
    val hit = st.rows.filter(r => isActive(st, r) and (if (byID) r.id == named.id else r.thread == named.thread))
    {
      ...st,
      rows: st.rows.map(r => if (hit.contains(r)) { ...r, end: "stopped" } else r),
      endedOther: st.endedOther or hit.exists(r => r.id != named.id),
    }
  }

  action init = s' = { rows: Set(), clock: 0, unwritable: Set(), nextID: 1, gone: Set(), refusedWrote: false, endedOther: false, refusedActive: false }

  action setTopic = nondet t = THREADS.oneOf()
    nondet ask = ASKS.oneOf()
    nondet duration = DURATIONS.oneOf()
    s' = remember(afterSet(s, t, ask, duration, CAPPED, CHECK_BEFORE_CLOSE, OTHERS_ONLY))

  action endTopic = nondet shown = activeRows(s).oneOf()
    s' = remember(afterEnd(s, shown, END_BY_ID))

  action endStale = nondet shown = s.rows.filter(r => not(isActive(s, r))).oneOf()
    s' = remember(afterEnd(s, shown, END_BY_ID))

  action tick = s' = remember({ ...s, clock: s.clock + 1 })

  action fill = nondet t = THREADS.oneOf()
    s' = remember({ ...s, unwritable: s.unwritable.union(Set(t)) })

  // A deleted thread reads like a full one: its topic is closed and nothing is written.
  action deleteThread = nondet t = THREADS.oneOf()
    s' = remember({ ...s, unwritable: s.unwritable.union(Set(t)) })

  action step = any { setTopic, endTopic, endStale, tick, fill, deleteThread }

  val atMostThree = activeRows(s).size() <= MAX_ACTIVE

  /** The partial unique index: one unended row per thread, so at most one active topic on it. */
  val onePerThread = THREADS.forall(t => s.rows.filter(r => r.thread == t and r.end == "none").size() <= 1)

  val endedStaysEnded = activeRows(s).forall(r => not(s.gone.contains(r.id)))

  val refusedKeepsOld = not(s.refusedWrote)

  val staleEndSparesNew = not(s.endedOther)

  /** An unwritable thread has no active topic, so only the limit can set this. */
  val activeNeverRefused = not(s.refusedActive)

  val safety = atMostThree and onePerThread and endedStaysEnded and refusedKeepsOld and staleEndSparesNew and activeNeverRefused
}

module correct {
  import threadTopic(CAPPED = true, CHECK_BEFORE_CLOSE = true, END_BY_ID = true, OTHERS_ONLY = true).*
}

module bugNoCap {
  import threadTopic(CAPPED = false, CHECK_BEFORE_CLOSE = true, END_BY_ID = true, OTHERS_ONLY = true).*
}

module bugCloseBeforeCheck {
  import threadTopic(CAPPED = true, CHECK_BEFORE_CLOSE = false, END_BY_ID = true, OTHERS_ONLY = true).*
}

module bugEndByThread {
  import threadTopic(CAPPED = true, CHECK_BEFORE_CLOSE = true, END_BY_ID = false, OTHERS_ONLY = true).*
}

module bugCountOwn {
  import threadTopic(CAPPED = true, CHECK_BEFORE_CLOSE = true, END_BY_ID = true, OTHERS_ONLY = false).*
}
