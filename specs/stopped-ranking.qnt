// -*- mode: Bluespec; -*-
/**
 * A search by relevance that stops after a fixed number of candidates (plan docs/superpowers/plans/2026-12-24-search-bounds.md).
 *
 * One search walks at most SCAN candidates from its ceiling down, ranks the newest WINDOW hits among them, and hands out
 * the ranking in pages of LIMIT. When the window is not full and a candidate is left, every page says from where it
 * looked (`searched_from`), and `next_cursor` keeps that place as the start of the later pages. The older posts have a
 * ranking of their own: once `next_cursor` runs out, the client passes `searched_from` as `to_time`.
 * A full window ends the search without a word, as it always did: only the newest WINDOW hits are ranked.
 * stopped-search.qnt covers `new` and `old`; keyset-paging.qnt the ceiling and posts written while paging.
 *
 * Reader automaton:
 *   Reader <-> Idle | Ranking({ ceiling, bottom, after }) | Done
 *   transition(Open | Paged | Ended)   fx(Ranking(r)) = page(r)
 *
 * Commands (from the repo root, MISE_EXEC_AUTO_INSTALL=0):
 *   mise exec -- quint typecheck specs/stopped-ranking.qnt
 *   mise exec -- quint run specs/stopped-ranking.qnt --main=correctRanking --invariant=safety --max-samples 20000 --max-steps 20       # holds
 *   mise exec -- quint run specs/stopped-ranking.qnt --main=bugLooseBottom --invariant=hitsSeen --max-samples 50000 --max-steps 20     # violated (bug instance)
 *   mise exec -- quint run specs/stopped-ranking.qnt --main=bugSilentRanking --invariant=hitsSeen --max-samples 5000 --max-steps 20    # violated (bug instance)
 *   mise exec -- quint run specs/stopped-ranking.qnt --main=correctRanking --invariant=neverPagedThenOlder --max-samples 20000 --max-steps 20 # violated by design (witness)
 */
module stoppedRanking {
  /** false models a cursor that keeps the ceiling only: a delete lets the later pages walk further down. */
  const KEEPS_BOTTOM: bool
  /** false models a walk that ends at its bound without a word. */
  const SAYS_SO: bool

  type Rank = { ceiling: int, bottom: int, after: int }
  type Reader = Idle | Ranking(Rank) | Done
  type Event = Open | Paged({ last: int, bottom: int }) | Ended(int)

  pure val LIMIT = 1
  pure val SCAN = 4
  pure val WINDOW = 3
  pure val LAST = 10
  pure val NONE = 0

  /** The score of each candidate; its seq breaks a tie (`rankOf` puts both in one number). */
  var candidates: Set[int]
  var hits: Set[int]
  var scores: int -> int
  var reader: Reader
  /** Ghosts: hits returned, in order; hits there at the first page; whether a full window ended a search; whether a page had more to come; whether an older search began. */
  var seen: List[int]
  var start: Set[int]
  var cut: bool
  var paged: bool
  var older: bool

  pure def newest(s: Set[int], n: int): Set[int] = s.filter(k => s.filter(j => j > k).size() < n)
  pure def top(s: Set[int]): int = s.fold(NONE, (best, k) => if (k > best) k else best)
  pure def rankOf(ss: int -> int, k: int): int = ss.get(k) * 100 + k

  // --- the server ---
  pure def driverOf(cs: Set[int], r: Rank): Set[int] = cs.filter(k => k <= r.ceiling and k >= r.bottom)
  pure def matchesOf(cs: Set[int], hs: Set[int], r: Rank): Set[int] = newest(newest(driverOf(cs, r), SCAN).intersect(hs), WINDOW)
  /** The first candidate past the bound, when the window has room left. */
  pure def leftOf(cs: Set[int], hs: Set[int], r: Rank): int = {
    val driver = driverOf(cs, r)
    if (matchesOf(cs, hs, r).size() >= WINDOW) NONE else top(driver.exclude(newest(driver, SCAN)))
  }

  // --- transition() ---
  pure def transition(r: Reader, e: Event): Reader = match e {
    | Open => match r { | Idle => Ranking({ ceiling: LAST, bottom: 1, after: NONE }) | _ => r }
    | Paged(p) => match r { | Ranking(rank) => Ranking({ ceiling: rank.ceiling, bottom: p.bottom, after: p.last }) | _ => r }
    | Ended(bottom) => if (bottom <= 1 or not(SAYS_SO)) Done else Ranking({ ceiling: bottom - 1, bottom: 1, after: NONE })
  }

  action init = {
    nondet hs = 1.to(LAST).powerset().oneOf()
    nondet ss = 1.to(LAST).setOfMaps(1.to(3)).oneOf()
    all {
      candidates' = 1.to(LAST), hits' = hs, scores' = ss, reader' = Idle,
      seen' = List(), start' = Set(), cut' = false, paged' = false, older' = false,
    }
  }

  action open = all {
    reader == Idle,
    reader' = transition(reader, Open),
    start' = hits,
    candidates' = candidates, hits' = hits, scores' = scores, seen' = seen, cut' = cut, paged' = paged, older' = older,
  }

  action page = all {
    match reader { | Ranking(_) => true | _ => false },
    val r = match reader { | Ranking(rank) => rank | _ => { ceiling: 0, bottom: 1, after: NONE } }
    val matches = matchesOf(candidates, hits, r)
    val ranked = matches.filter(k => r.after == NONE or rankOf(scores, k) < r.after)
    val shown = ranked.filter(k => ranked.filter(j => rankOf(scores, j) > rankOf(scores, k)).size() < LIMIT)
    val stop = leftOf(candidates, hits, r)
    val bottom = if (stop == NONE) r.bottom else stop + 1
    val more = ranked.size() > LIMIT
    val last = shown.fold(NONE, (acc, k) => rankOf(scores, k))
    val goesOn = if (more) transition(reader, Paged({ last: last, bottom: if (KEEPS_BOTTOM) bottom else r.bottom })) else transition(reader, Ended(bottom))
    all {
      reader' = goesOn,
      seen' = shown.fold(seen, (acc, k) => acc.append(k)),
      cut' = (cut or matches.size() >= WINDOW),
      paged' = (paged or more),
      older' = (older or (not(more) and goesOn != Done)),
      candidates' = candidates, hits' = hits, scores' = scores, start' = start,
    }
  }

  action remove = all {
    candidates.size() > 1,
    nondet k = candidates.oneOf()
    all {
      candidates' = candidates.exclude(Set(k)),
      hits' = hits.exclude(Set(k)),
      start' = start.exclude(Set(k)),
    },
    scores' = scores, reader' = reader, seen' = seen, cut' = cut, paged' = paged, older' = older,
  }

  action step = any { open, page, page, remove }

  // --- invariants ---
  val noDuplicates = seen.length() == seen.foldl(Set(), (s, k) => s.union(Set(k))).size()
  /** At the end, every hit of the first page that still exists was returned, unless a full window left older ones out. */
  val hitsSeen = reader != Done or cut or start.forall(k => seen.foldl(false, (found, x) => found or x == k))
  val safety = noDuplicates and hitsSeen

  // --- reachability witness (violated by design) ---
  val neverPagedThenOlder = not(reader == Done and paged and older and not(cut))
}

module correctRanking {
  import stoppedRanking(KEEPS_BOTTOM = true, SAYS_SO = true).*
}

module bugLooseBottom {
  import stoppedRanking(KEEPS_BOTTOM = false, SAYS_SO = true).*
}

module bugSilentRanking {
  import stoppedRanking(KEEPS_BOTTOM = true, SAYS_SO = false).*
}
