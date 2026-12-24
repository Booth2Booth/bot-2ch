// -*- mode: Bluespec; -*-
/**
 * The text of a deleted post or thread, erased 30 days after the deletion (issue #139;
 * docs/superpowers/plans/2026-12-24-erase-deleted-text.md, packages/domain/src/text-erasure.ts).
 *
 * One thread with its posts; a digest version goes as a post does, by itself or with its thread. A post waits from its own deletion or its thread's, whichever came first. The hourly Cron
 * lists what is due and erases it later, so an operator can restore a row by hand in between: the UPDATE asks again
 * whether the row is still deleted and due (RECHECK).
 *
 * Mirrors text-erasure.ts (one automaton per row: the thread, and each post). `restore` is an operator's own SQL, so the
 * code has no event for it; the text and its mark are one here, as one batch writes both:
 *   Text variants      <-> TextErasure (live / waiting{deletedAt} / erasing{deletedAt} / erased)
 *   transitionDeleted  <-> transition() case deleted
 *   transitionSweep    <-> transition() case sweep
 *   sweepList + sweepErase <-> the list, then fx(erasing) = eraseText, one conditional batch
 *
 * Commands (from the repo root, MISE_EXEC_AUTO_INSTALL=0):
 *   mise exec -- quint typecheck specs/text-erasure.qnt
 *   mise exec -- quint run specs/text-erasure.qnt --main=correct --invariant=safety --max-samples 20000 --max-steps 30        # holds
 *   mise exec -- quint run specs/text-erasure.qnt --main=bugNoRecheck --invariant=noLiveTextErased --max-samples 20000        # violated (bug instance)
 *   mise exec -- quint run specs/text-erasure.qnt --main=correct --invariant=neverErasedByPost --max-samples 20000 --max-steps 30   # violated by design (witness)
 *   mise exec -- quint run specs/text-erasure.qnt --main=correct --invariant=neverErasedByThread --max-samples 20000 --max-steps 30 # violated by design (witness)
 */
module textErasure {
  /** false models an UPDATE that trusts what the list read. */
  const RECHECK: bool

  type Text = Live | Waiting(int) | Erasing(int) | Erased
  /** A row of either list: a thread, or one post. */
  type Unit = ThreadRow | PostRow(int)

  pure val POSTS = Set(1, 2)
  pure val WAIT = 3
  pure val MAX_CLOCK = 9

  /** deleted_at of the thread and of each post; text_erased_at as a mark. -1: null. */
  var threadDeletedAt: int
  var postDeletedAt: int -> int
  var threadErased: bool
  var postErased: int -> bool
  /** Rows a sweep listed as due, not erased yet. */
  var listed: Set[Unit]
  var clock: int
  /** Ghosts: an erasure of text nobody had deleted for WAIT, and which list erased a post. */
  var wrongly: bool
  var byPost: bool
  var byThread: bool

  pure def rowOf(deletedAt: int, erased: bool): Text =
    if (erased) Erased else if (deletedAt < 0) Live else Waiting(deletedAt)

  // --- transition() ---
  pure def transitionDeleted(t: Text, at: int): Text = match t {
    | Live => Waiting(at)
    | Waiting(_) => t
    | Erasing(_) => t
    | Erased => t
  }

  pure def transitionSweep(t: Text, now: int): Text = match t {
    | Live => t
    | Waiting(at) => if (now >= at + WAIT) Erasing(at) else t
    | Erasing(_) => t
    | Erased => t
  }

  pure def isErasing(t: Text): bool = match t { | Erasing(_) => true | _ => false }
  pure def deletedAtOf(t: Text): int = match t { | Waiting(at) => at | _ => -1 }

  def textOf(u: Unit): Text = match u {
    | ThreadRow => rowOf(threadDeletedAt, threadErased)
    | PostRow(p) => rowOf(postDeletedAt.get(p), postErased.get(p))
  }
  def due(u: Unit): bool = isErasing(transitionSweep(textOf(u), clock))
  /** Whether a post was deleted, itself or with its thread, at least WAIT ago. */
  def overdue(p: int): bool =
    or {
      postDeletedAt.get(p) >= 0 and clock >= postDeletedAt.get(p) + WAIT,
      threadDeletedAt >= 0 and clock >= threadDeletedAt + WAIT,
    }

  action init = all {
    threadDeletedAt' = -1,
    postDeletedAt' = POSTS.mapBy(_ => -1),
    threadErased' = false,
    postErased' = POSTS.mapBy(_ => false),
    listed' = Set(),
    clock' = 0,
    wrongly' = false, byPost' = false, byThread' = false,
  }

  action ghostsStay = all { wrongly' = wrongly, byPost' = byPost, byThread' = byThread }
  action marksStay = all { threadErased' = threadErased, postErased' = postErased }

  action deleteThread = all {
    threadDeletedAt < 0,
    threadDeletedAt' = deletedAtOf(transitionDeleted(textOf(ThreadRow), clock)),
    postDeletedAt' = postDeletedAt,
    marksStay, ghostsStay, listed' = listed, clock' = clock,
  }

  /** delete_post answers THREAD_NOT_FOUND on a deleted thread. */
  action deletePost = {
    nondet p = POSTS.oneOf()
    all {
      threadDeletedAt < 0,
      postDeletedAt.get(p) < 0,
      postDeletedAt' = postDeletedAt.set(p, clock),
      threadDeletedAt' = threadDeletedAt,
      marksStay, ghostsStay, listed' = listed, clock' = clock,
    }
  }

  /** An operator clears a deletion by hand, before the text is gone. */
  action restore = {
    nondet u = Set(ThreadRow).union(POSTS.map(p => PostRow(p))).oneOf()
    all {
      textOf(u) != Live,
      textOf(u) != Erased,
      match u {
        | ThreadRow => all { threadDeletedAt' = -1, postDeletedAt' = postDeletedAt }
        | PostRow(p) => all { threadDeletedAt' = threadDeletedAt, postDeletedAt' = postDeletedAt.set(p, -1) }
      },
      marksStay, ghostsStay, listed' = listed, clock' = clock,
    }
  }

  action sweepList = all {
    listed' = Set(ThreadRow).union(POSTS.map(p => PostRow(p))).filter(u => due(u)),
    threadDeletedAt' = threadDeletedAt, postDeletedAt' = postDeletedAt,
    marksStay, ghostsStay, clock' = clock,
  }

  action sweepErase = all {
    listed != Set(),
    nondet u = listed.oneOf()
    val writes = not(RECHECK) or due(u)
    all {
      match u {
        | ThreadRow => all {
            threadErased' = (threadErased or writes),
            postErased' = POSTS.mapBy(p => postErased.get(p) or writes),
            wrongly' = (wrongly or (writes and not(threadErased) and (threadDeletedAt < 0 or clock < threadDeletedAt + WAIT)) or (writes and POSTS.exists(p => not(postErased.get(p)) and not(overdue(p))))),
            byThread' = (byThread or writes),
            byPost' = byPost,
          }
        | PostRow(p) => all {
            threadErased' = threadErased,
            postErased' = postErased.set(p, postErased.get(p) or writes),
            wrongly' = (wrongly or (writes and not(postErased.get(p)) and not(overdue(p)))),
            byPost' = (byPost or writes),
            byThread' = byThread,
          }
      },
      listed' = listed.exclude(Set(u)),
      threadDeletedAt' = threadDeletedAt, postDeletedAt' = postDeletedAt, clock' = clock,
    }
  }

  action tick = all {
    clock < MAX_CLOCK,
    clock' = clock + 1,
    threadDeletedAt' = threadDeletedAt, postDeletedAt' = postDeletedAt,
    marksStay, ghostsStay, listed' = listed,
  }

  action step = any { deleteThread, deletePost, restore, sweepList, sweepErase, tick, tick }

  // --- invariants ---
  /** Text is erased only if its post or thread was deleted at least WAIT ago, at the moment of the erasure. */
  val noLiveTextErased = not(wrongly)
  /** An erased thread leaves no post with its text. */
  val threadTakesItsPosts = threadErased implies POSTS.forall(p => postErased.get(p))
  val safety = noLiveTextErased and threadTakesItsPosts

  // --- reachability witnesses (violated by design) ---
  val neverErasedByPost = not(byPost)
  val neverErasedByThread = not(byThread)
}

module correct {
  import textErasure(RECHECK = true).*
}

module bugNoRecheck {
  import textErasure(RECHECK = false).*
}
