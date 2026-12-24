// -*- mode: Bluespec; -*-
/**
 * The body of an old agent-memory post, moved from D1 to R2 (issue #138;
 * docs/superpowers/plans/2026-12-24-archive-memory.md, packages/domain/src/body-archive.ts).
 *
 * One post. The hourly Cron lists it once it is RETAIN old, PUTs the text it read under a key, then switches the row to
 * that key in one batch, which also indexes the excerpt in place of the text. Two runs can overlap. In between, an admin
 * can delete the post, the text of a deleted one is erased (specs/text-erasure.qnt) and a script can shorten a body in
 * D1, so the switch asks again (GUARDED) whether the row still holds the text that was read and is live. An object that
 * no row points at is deleted by the walk over bodies/ after a grace (specs/body-object.qnt), hence a new key for every
 * PUT (FRESH_KEY).
 *
 * Mirrors body-archive.ts, one automaton per post and run:
 *   Run variants     <-> BodyArchive (inline / archiving / stored{key} / archived); `inline` here is NoRun
 *   transitionSweep  <-> transition() case sweep
 *   putBody          <-> fx(archiving) = putBody, then the event stored{key}
 *   switchBody       <-> fx(stored{key}) = switchBody, one conditional batch
 * `deleted` stands for a deleted post, thread or board. `early` can only happen after a change of transitionSweep.
 * A run that dies or fails stops where it is; the next one starts from the row again.
 *
 * Commands (from the repo root, MISE_EXEC_AUTO_INSTALL=0):
 *   mise exec -- quint typecheck specs/body-archive.qnt
 *   mise exec -- quint run specs/body-archive.qnt --main=correct --invariant=safety --max-samples 50000 --max-steps 40             # holds
 *   mise exec -- quint run specs/body-archive.qnt --main=bugNoGuard --invariant=textKept --max-samples 50000 --max-steps 40        # violated (bug instance)
 *   mise exec -- quint run specs/body-archive.qnt --main=bugNoGuard --invariant=erasedStaysErased --max-samples 50000 --max-steps 40 # violated (bug instance)
 *   mise exec -- quint run specs/body-archive.qnt --main=bugSameKey --invariant=textKept --max-samples 200000 --max-steps 40       # violated (bug instance)
 *   mise exec -- quint run specs/body-archive.qnt --main=correct --invariant=neverArchived --max-samples 20000 --max-steps 40      # violated by design (witness)
 *   mise exec -- quint run specs/body-archive.qnt --main=correct --invariant=neverOutrun --max-samples 50000 --max-steps 40        # violated by design (witness)
 */
module bodyArchive {
  /** false models a switch that trusts what the list read. */
  const GUARDED: bool
  /** false models one key per post, used again by every PUT. */
  const FRESH_KEY: bool

  /** What the row holds: the text itself (its version), or the key of an object. */
  type Body = InD1(int) | InR2(int)
  type Run = NoRun | Archiving(int) | Stored({ key: int, text: int, at: int }) | Archived
  type Index = Whole(int) | Excerpt | NotIndexed

  pure val RUNS = Set(1, 2)
  pure val RETAIN = 2
  /** A run switches within this many ticks of its PUT, or not at all. */
  pure val RUN_DEADLINE = 2
  pure val GRACE = 2
  pure val MAX_CLOCK = 9
  /** The version of an erased text. */
  pure val ERASED = 0

  var body: Body
  var deleted: bool
  var index: Index
  /** R2: the version of the text under each key, and when it was PUT. */
  var objects: int -> { text: int, at: int }
  var runs: int -> Run
  /** Keys the walk over bodies/ read as unreferenced and old, not deleted yet. */
  var orphans: Set[int]
  var clock: int
  /** Ghosts: the version a reader must get, the last key, and what happened. */
  var current: int
  var lastKey: int
  var early: bool
  var outrun: bool

  // --- transition() ---
  /** The post is created at 0. */
  pure def transitionSweep(b: Body, now: int): Run = match b {
    | InD1(text) => if (now >= RETAIN and text != ERASED) Archiving(text) else NoRun
    | InR2(_) => Archived
  }

  pure def isArchiving(r: Run): bool = match r { | Archiving(_) => true | _ => false }
  pure def isStored(r: Run): bool = match r { | Stored(_) => true | _ => false }
  def referenced(key: int): bool = body == InR2(key)
  def sweepable(key: int): bool = not(referenced(key)) and clock - objects.get(key).at >= GRACE

  action init = all {
    body' = InD1(1), deleted' = false, index' = Whole(1),
    objects' = Map(), runs' = RUNS.mapBy(_ => NoRun), orphans' = Set(), clock' = 0,
    current' = 1, lastKey' = 0, early' = false, outrun' = false,
  }

  action rowStays = all { body' = body, deleted' = deleted, index' = index, current' = current }
  action storeStays = all { objects' = objects, orphans' = orphans, lastKey' = lastKey }
  action ghostsStay = all { early' = early, outrun' = outrun }

  /** The list, with the text of the row. A run that died in the middle is started over here, too. */
  action list = {
    nondet r = RUNS.oneOf()
    all {
      not(deleted),
      runs' = runs.set(r, transitionSweep(body, clock)),
      rowStays, storeStays, ghostsStay, clock' = clock,
    }
  }

  action putBody = {
    nondet r = RUNS.oneOf()
    val key = if (FRESH_KEY) lastKey + 1 else 1
    match runs.get(r) {
      | Archiving(text) => all {
          objects' = objects.put(key, { text: text, at: clock }),
          runs' = runs.set(r, Stored({ key: key, text: text, at: clock })),
          lastKey' = key, orphans' = orphans,
          rowStays, ghostsStay, clock' = clock,
        }
      | _ => all { false, objects' = objects, runs' = runs, lastKey' = lastKey, orphans' = orphans, rowStays, ghostsStay, clock' = clock }
    }
  }

  action switchBody = {
    nondet r = RUNS.oneOf()
    match runs.get(r) {
      | Stored(s) => {
          val writes = not(GUARDED) or (body == InD1(s.text) and not(deleted))
          all {
            clock - s.at < RUN_DEADLINE,
            body' = if (writes) InR2(s.key) else body,
            index' = if (writes) Excerpt else index,
            deleted' = deleted, current' = current,
            runs' = runs.set(r, Archived),
            early' = (early or (writes and clock < RETAIN)),
            outrun' = (outrun or not(writes)),
            storeStays, clock' = clock,
          }
        }
      | _ => all { false, rowStays, runs' = runs, storeStays, ghostsStay, clock' = clock }
    }
  }

  action deletePost = all {
    not(deleted),
    deleted' = true, index' = NotIndexed,
    body' = body, current' = current, runs' = runs, storeStays, ghostsStay, clock' = clock,
  }

  /** The text of a deleted post goes for good; the wait of specs/text-erasure.qnt is left out. */
  action erase = all {
    deleted,
    current != ERASED,
    body' = InD1(ERASED), current' = ERASED,
    deleted' = deleted, index' = index, runs' = runs, storeStays, ghostsStay, clock' = clock,
  }

  /** The script that shortens memory posts writes only a body that is still in D1. */
  action shorten = match body {
    | InD1(text) => all {
        not(deleted),
        text == 1,
        body' = InD1(2), current' = 2, index' = Whole(2),
        deleted' = deleted, runs' = runs, storeStays, ghostsStay, clock' = clock,
      }
    | InR2(_) => all { false, rowStays, runs' = runs, storeStays, ghostsStay, clock' = clock }
  }

  action orphansRead = all {
    orphans' = orphans.union(objects.keys().filter(k => sweepable(k))),
    objects' = objects, lastKey' = lastKey, rowStays, runs' = runs, ghostsStay, clock' = clock,
  }

  action orphanDelete = all {
    orphans != Set(),
    nondet key = orphans.oneOf()
    all {
      objects' = objects.keys().exclude(Set(key)).mapBy(k => objects.get(k)),
      orphans' = orphans.exclude(Set(key)),
      lastKey' = lastKey, rowStays, runs' = runs, ghostsStay, clock' = clock,
    }
  }

  action tick = all {
    clock < MAX_CLOCK,
    clock' = clock + 1,
    rowStays, runs' = runs, storeStays, ghostsStay,
  }

  action step = any { list, putBody, switchBody, deletePost, erase, shorten, orphansRead, orphanDelete, tick, tick }

  // --- invariants ---
  /** The whole text a reader must get is in D1, or in the object the row points at. */
  val textKept = current == ERASED or match body {
    | InD1(text) => text == current
    | InR2(key) => objects.keys().contains(key) and objects.get(key).text == current
  }
  /** An erased text is not pointed at again. */
  val erasedStaysErased = current == ERASED implies body == InD1(ERASED)
  val notBeforeRetain = not(early)
  /** Search finds a live post by its text in D1, or by its excerpt; a deleted one by nothing. */
  val indexed = if (deleted) index == NotIndexed else match body {
    | InD1(text) => index == Whole(text)
    | InR2(_) => index == Excerpt
  }
  val safety = textKept and erasedStaysErased and notBeforeRetain and indexed

  // --- reachability witnesses (violated by design) ---
  val neverArchived = match body { | InD1(_) => true | InR2(_) => false }
  /** A switch that found the row changed, and wrote nothing. */
  val neverOutrun = not(outrun)
}

module correct {
  import bodyArchive(GUARDED = true, FRESH_KEY = true).*
}

module bugNoGuard {
  import bodyArchive(GUARDED = false, FRESH_KEY = true).*
}

module bugSameKey {
  import bodyArchive(GUARDED = true, FRESH_KEY = false).*
}
