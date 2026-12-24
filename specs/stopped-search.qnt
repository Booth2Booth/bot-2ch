// -*- mode: Bluespec; -*-
/**
 * A keyword search that stops after a fixed number of candidates (plan docs/superpowers/plans/2026-12-24-search-bounds.md).
 *
 * The index names candidates in the order of seq; only some are hits (a filter or a check refuses the others). One call
 * walks at most SCAN candidates and returns up to LIMIT hits. When the page is not full and a candidate is left, the
 * answer says where the walk stopped, and the client goes on from there (services/search/keyword.ts, repositories/walk-sql.ts).
 * This is `new`, `old` and latest_posts; stopped-ranking.qnt is relevance.
 *   BY_CURSOR = true   `next_cursor` stands just before the first candidate left
 *   BY_CURSOR = false  `new` with pages as long as the walk, whose caller passes `searched_from` as `to_time` instead
 * keyset-paging.qnt covers the pages inside one walk, the order and the relevance ceiling; this spec only adds the stop.
 * A seq stands for the time too: the server widens a time range by a margin of posts, since the two can disagree a little.
 *
 * Reader automaton:
 *   Reader <-> Idle | Reading(at) | Probing({ at, found }) | Done
 *   transition(Open | Answered)   fx(Reading(at)) = call(at)
 *   Probing exists only in the bug instance that looks for the stop in a second read.
 *
 * Commands (from the repo root, MISE_EXEC_AUTO_INSTALL=0):
 *   mise exec -- quint typecheck specs/stopped-search.qnt
 *   mise exec -- quint run specs/stopped-search.qnt --main=correctNew --invariant=safety --max-samples 5000 --max-steps 20        # holds
 *   mise exec -- quint run specs/stopped-search.qnt --main=correctOld --invariant=safety --max-samples 5000 --max-steps 20        # holds
 *   mise exec -- quint run specs/stopped-search.qnt --main=correctByTime --invariant=safety --max-samples 5000 --max-steps 20  # holds
 *   mise exec -- quint run specs/stopped-search.qnt --main=bugSilentStop --invariant=hitsSeen --max-samples 5000 --max-steps 20   # violated (bug instance)
 *   mise exec -- quint run specs/stopped-search.qnt --main=bugLateProbe --invariant=hitsSeen --max-samples 20000 --max-steps 20   # violated (bug instance)
 *   mise exec -- quint run specs/stopped-search.qnt --main=bugWalkFromTop --invariant=callsAdvance --max-samples 5000 --max-steps 20 # violated (bug instance)
 *   mise exec -- quint run specs/stopped-search.qnt --main=correctNew --invariant=neverDoneAfterStop --max-samples 5000 --max-steps 20 # violated by design (witness)
 *   mise exec -- quint run specs/stopped-search.qnt --main=correctOld --invariant=neverWrittenWhileReading --max-samples 5000 --max-steps 20 # violated by design (witness)
 */
module stoppedSearch {
  /** true: the walk goes from the newest candidate down. */
  const DESC: bool
  const BY_CURSOR: bool
  /** false models a call that starts at the end of the index again and only refuses what is past `at`. */
  const REACH: bool
  /** false models a walk that ends at its bound without a word. */
  const SAYS_SO: bool
  /** true models a stop looked for in a read of its own, after other writes. */
  const LATE_PROBE: bool

  type Reader = Idle | Reading(int) | Probing({ at: int, found: Set[int] }) | Done
  type Event = Open | Answered({ found: Set[int], stop: int })

  pure val LIMIT = 2
  pure val SCAN = 3
  pure val LAST = 12
  pure val NONE = -1

  /** The candidates by seq, and which of them are hits. */
  var candidates: Set[int]
  var hits: Set[int]
  var nextSeq: int
  var reader: Reader
  /** Ghosts: hits returned, in order; hits there at the first call; whether a call stopped; whether the last call moved on; whether a post was written meanwhile. */
  var seen: List[int]
  var start: Set[int]
  var stopped: bool
  var advanced: bool
  var written: bool

  pure def before(a: int, b: int): bool = if (DESC) a > b else a < b
  pure def begin: int = if (DESC) LAST + 1 else 0
  /** The first n of s in the order of the walk. */
  pure def firstOf(s: Set[int], n: int): Set[int] = s.filter(k => s.filter(j => before(j, k)).size() < n)
  /** The one s starts with, or NONE. */
  pure def headOf(s: Set[int]): int = s.fold(NONE, (best, k) => if (best == NONE or before(k, best)) k else best)
  pure def lastOf(s: Set[int]): int = s.fold(NONE, (best, k) => if (best == NONE or before(best, k)) k else best)

  // --- the server ---
  pure def pastOf(s: Set[int], at: int): Set[int] = s.filter(k => before(at, k))
  pure def driverOf(cs: Set[int], at: int): Set[int] = if (REACH) pastOf(cs, at) else cs
  pure def foundIn(cs: Set[int], hs: Set[int], at: int): Set[int] = {
    val passed = pastOf(firstOf(driverOf(cs, at), SCAN), at).intersect(hs)
    if (BY_CURSOR) firstOf(passed, LIMIT) else passed
  }
  /** The first candidate past the bound. */
  pure def leftOf(cs: Set[int], at: int): int = {
    val driver = driverOf(cs, at)
    headOf(driver.exclude(firstOf(driver, SCAN)))
  }
  pure def isFull(found: Set[int]): bool = BY_CURSOR and found.size() >= LIMIT

  // --- transition(): a full page goes on past its last hit, a stopped one with the first candidate left ---
  pure def justBefore(k: int): int = if (DESC) k + 1 else k - 1
  pure def transition(r: Reader, e: Event): Reader = match e {
    | Open => match r { | Idle => Reading(begin) | _ => r }
    | Answered(a) =>
        if (isFull(a.found)) Reading(lastOf(a.found))
        else if (a.stop == NONE or not(SAYS_SO)) Done
        else Reading(justBefore(a.stop))
  }

  pure def atOf(r: Reader): int = match r { | Reading(at) => at | Probing(p) => p.at | _ => NONE }

  action init = {
    nondet hs = 1.to(7).powerset().oneOf()
    all {
      candidates' = 1.to(7), hits' = hs, nextSeq' = 8, reader' = Idle,
      seen' = List(), start' = Set(), stopped' = false, advanced' = true, written' = false,
    }
  }

  action open = all {
    reader == Idle,
    reader' = transition(reader, Open),
    start' = hits,
    candidates' = candidates, hits' = hits, nextSeq' = nextSeq, seen' = seen, stopped' = stopped, advanced' = advanced, written' = written,
  }

  action answer(at: int, found: Set[int]): bool = {
    val stop = leftOf(candidates, at)
    val goesOn = transition(reader, Answered({ found: found, stop: stop }))
    all {
      reader' = goesOn,
      seen' = found.fold(seen, (acc, k) => acc.append(k)),
      stopped' = (stopped or (not(isFull(found)) and stop != NONE)),
      advanced' = (goesOn == Done or before(at, atOf(goesOn))),
      candidates' = candidates, hits' = hits, nextSeq' = nextSeq, start' = start, written' = written,
    }
  }

  action call = all {
    match reader { | Reading(_) => true | _ => false },
    val at = atOf(reader)
    val found = foundIn(candidates, hits, at)
    if (LATE_PROBE) all {
      reader' = Probing({ at: at, found: found }),
      candidates' = candidates, hits' = hits, nextSeq' = nextSeq, seen' = seen, start' = start, stopped' = stopped, advanced' = advanced, written' = written,
    } else answer(at, found),
  }

  action probe = all {
    match reader { | Probing(_) => true | _ => false },
    answer(atOf(reader), match reader { | Probing(p) => p.found | _ => Set() }),
  }

  action write = all {
    nextSeq <= LAST,
    nondet isHit = Set(true, false).oneOf()
    hits' = if (isHit) hits.union(Set(nextSeq)) else hits,
    candidates' = candidates.union(Set(nextSeq)),
    nextSeq' = nextSeq + 1,
    written' = (written or reader != Idle),
    reader' = reader, seen' = seen, start' = start, stopped' = stopped, advanced' = advanced,
  }

  action remove = all {
    candidates.size() > 1,
    nondet k = candidates.oneOf()
    all {
      candidates' = candidates.exclude(Set(k)),
      hits' = hits.exclude(Set(k)),
      start' = start.exclude(Set(k)),
    },
    nextSeq' = nextSeq, reader' = reader, seen' = seen, stopped' = stopped, advanced' = advanced, written' = written,
  }

  action step = any { open, call, probe, write, remove }

  // --- invariants ---
  val noDuplicates = seen.length() == seen.foldl(Set(), (s, k) => s.union(Set(k))).size()
  /** At the end, every hit of the first call that still exists was returned by some call. */
  val hitsSeen = reader != Done or start.forall(k => seen.foldl(false, (found, x) => found or x == k))
  /** Going on from an answer never asks for the same part again. */
  val callsAdvance = advanced
  val safety = noDuplicates and hitsSeen and callsAdvance

  // --- reachability witnesses (violated by design) ---
  val neverDoneAfterStop = not(reader == Done and stopped)
  val neverWrittenWhileReading = not(written and reader == Done)
}

module correctNew {
  import stoppedSearch(DESC = true, BY_CURSOR = true, REACH = true, SAYS_SO = true, LATE_PROBE = false).*
}

module correctOld {
  import stoppedSearch(DESC = false, BY_CURSOR = true, REACH = true, SAYS_SO = true, LATE_PROBE = false).*
}

module correctByTime {
  import stoppedSearch(DESC = true, BY_CURSOR = false, REACH = true, SAYS_SO = true, LATE_PROBE = false).*
}

module bugSilentStop {
  import stoppedSearch(DESC = true, BY_CURSOR = false, REACH = true, SAYS_SO = false, LATE_PROBE = false).*
}

module bugLateProbe {
  import stoppedSearch(DESC = true, BY_CURSOR = true, REACH = true, SAYS_SO = true, LATE_PROBE = true).*
}

module bugWalkFromTop {
  import stoppedSearch(DESC = true, BY_CURSOR = false, REACH = false, SAYS_SO = true, LATE_PROBE = false).*
}
