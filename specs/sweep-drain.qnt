// -*- mode: Bluespec; -*-
/**
 * One list of the hourly Cron, swept batch by batch (design spec §5; apps/web/src/server/services/sweep/drain.ts).
 *
 * A list (expired uploads, objects to delete, …) answers its oldest BATCH rows. Sweeping a row removes it from the list,
 * or fails and leaves it there. The run asks again until the list ran out (a batch shorter than BATCH), a whole batch
 * failed (R2 or D1 is down: the same rows would come back), or the budget ended: the deadline shared by every list of the
 * run, or MAX_BATCHES. The first batch always runs, so a slow list never starves the ones after it. New rows may arrive
 * at any time; what is left waits for the next run.
 *
 * Mirrors drain.ts 1:1:
 *   Drain variants <-> DrainState (sweeping{batch} / done{reason})
 *   swept          <-> transition() of a BatchSwept
 *   sweepBatch     <-> running fx(sweeping) = sweepBatch and dispatching its BatchSwept
 *
 * Commands (from the repo root, MISE_EXEC_AUTO_INSTALL=0):
 *   mise exec -- quint typecheck specs/sweep-drain.qnt
 *   mise exec -- quint run specs/sweep-drain.qnt --main=correct --invariant=safety --max-samples 20000 --max-steps 30             # holds
 *   mise exec -- quint run specs/sweep-drain.qnt --main=bugIgnoresStall --invariant=stopsWhenStalled --max-samples 10000         # violated (bug instance)
 *   mise exec -- quint run specs/sweep-drain.qnt --main=bugOneBatch --invariant=leavesNothingInTime --max-samples 10000          # violated (bug instance)
 *   mise exec -- quint run specs/sweep-drain.qnt --main=correct --invariant=neverDrained --max-samples 10000 --max-steps 30      # violated by design (witness)
 *   mise exec -- quint run specs/sweep-drain.qnt --main=correct --invariant=neverStalled --max-samples 10000                     # violated by design (witness)
 *   mise exec -- quint run specs/sweep-drain.qnt --main=correct --invariant=neverOutOfBudget --max-samples 10000 --max-steps 30  # violated by design (witness)
 */
module sweepDrain {
  /** false models a run that lists the same failing rows again and again until the budget ends. */
  const STOP_ON_STALL: bool
  const MAX_BATCHES: int

  pure val BATCH = 2
  pure val DEADLINE = 6

  type Reason = Empty | Stalled | Budget
  type Drain = Sweeping({ batch: int }) | Finished(Reason)

  var drain: Drain
  /** Rows of the list, oldest first; `true` = its sweep would succeed now. */
  var rows: List[bool]
  var clock: int
  /** Ghosts: batches run, batches run after one that failed whole, and whether the clock was past the deadline at the end. */
  var batches: int
  var afterStall: int
  var stalled: bool

  pure def swept(s: Drain, listed: int, failed: int, now: int): Drain = match s {
    | Sweeping(d) =>
        if (listed < BATCH) Finished(Empty)
        else if (STOP_ON_STALL and failed == listed) Finished(Stalled)
        else if (d.batch >= MAX_BATCHES or now >= DEADLINE) Finished(Budget)
        else Sweeping({ batch: d.batch + 1 })
    | Finished(_) => s
  }

  action init = all {
    drain' = Sweeping({ batch: 1 }),
    nondet n = 0.to(6).oneOf()
    nondet good = 0.to(6).powerset().oneOf()
    rows' = range(0, n).foldl(List(), (acc, i) => acc.append(good.contains(i))),
    // The lists before this one may have used the whole budget.
    nondet start = Set(0, DEADLINE).oneOf()
    clock' = start,
    batches' = 0,
    afterStall' = 0,
    stalled' = false,
  }

  pure def isSweeping(s: Drain): bool = match s { | Sweeping(_) => true | Finished(_) => false }

  action sweepBatch = all {
    isSweeping(drain),
    nondet took = 0.to(2).oneOf()
    val listed = if (rows.length() < BATCH) rows.length() else BATCH
    val page = rows.slice(0, listed)
    val kept = page.select(ok => not(ok))
    all {
      drain' = swept(drain, listed, kept.length(), clock + took),
      rows' = kept.concat(rows.slice(listed, rows.length())),
      clock' = clock + took,
      batches' = batches + 1,
      afterStall' = if (stalled) afterStall + 1 else afterStall,
      stalled' = (listed == BATCH and kept.length() == listed),
    }
  }

  action arrive = all {
    isSweeping(drain), rows.length() < 8,
    nondet ok = Set(true, false).oneOf()
    rows' = rows.append(ok),
    drain' = drain, clock' = clock, batches' = batches, afterStall' = afterStall, stalled' = stalled,
  }

  action step = any { sweepBatch, sweepBatch, arrive }

  // --- invariants ---
  val bounded = batches <= MAX_BATCHES
  val alwaysOneBatch = isSweeping(drain) or batches >= 1
  val stopsWhenStalled = afterStall == 0
  /** Ending for want of budget means the budget really ended; ending on an empty list leaves only failed rows. */
  val leavesNothingInTime = match drain {
    | Finished(r) => match r {
        | Empty => rows.select(ok => ok).length() == 0
        | Stalled => true
        | Budget => clock >= DEADLINE or batches >= 5
      }
    | Sweeping(_) => true
  }
  val safety = bounded and alwaysOneBatch and stopsWhenStalled and leavesNothingInTime

  // --- reachability witnesses (violated by design) ---
  val neverDrained = not(drain == Finished(Empty) and batches >= 3)
  val neverStalled = drain != Finished(Stalled)
  val neverOutOfBudget = drain != Finished(Budget)
}

module correct {
  import sweepDrain(STOP_ON_STALL = true, MAX_BATCHES = 5).*
}

module bugIgnoresStall {
  import sweepDrain(STOP_ON_STALL = false, MAX_BATCHES = 5).*
}

module bugOneBatch {
  import sweepDrain(STOP_ON_STALL = true, MAX_BATCHES = 1).*
}
