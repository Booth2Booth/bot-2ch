// -*- mode: Bluespec; -*-
/**
 * Attachment lifecycle (design spec §4, §5, §8.1; feature-request design §7.6; packages/domain/src/attachment-lifecycle.ts).
 *
 * upload_attachment creates a pending upload owned by its principal that expires after a TTL. create_thread / post
 * attach up to 4 uploads to a new post in two steps, like the driver:
 *   check  — checkAttachable() on the rows read for the request (each pending, unexpired, uploaded by the caller);
 *   commit — the D1 batch: `UPDATE attachments SET attached_at = ? WHERE id IN (…) AND attached_at IS NULL AND
 *            uploaded_by_principal = ? AND created_at > now - TTL` succeeds only when changes() = n; otherwise the
 *            whole write rolls back. Anything (another post, the sweep, the TTL) can happen between the two.
 * The Cron sweep removes pending uploads past their expiry; moderation deletes any of them. Both leave the object
 * marker `Requested` until R2 really dropped the object (deleteObject can fail; the Cron retries requested rows).
 * A file over LARGE_ATTACHMENT_BYTES gets retainUntil = upload time + RETENTION at its INSERT; once an attached one
 * passes it, the Cron's retire stage moves it to `retired` (object requested), which the post keeps showing as gone.
 * A pending one is left to the sweep (TTL < RETENTION, so the sweep always comes first). Moderation wins over
 * retention: deleting a retired one moves it to `deleted`, keeping its object marker (a requested delete is still owed).
 * TTL and the clock are small integers.
 *
 * Mirrors attachment-lifecycle.ts 1:1:
 *   Att variants                                     <-> AttachmentLifecycle (pending{uploadedBy, retainUntil} / attached{retainUntil} / swept{object} / deleted{object} / retired{object})
 *   transitionAttach / transitionSweep / transitionDelete / transitionRetire / transitionObjectDeleted <-> transition() cases attach / sweep / delete / retire / objectDeleted
 *   attachable                                       <-> checkAttachable()
 *   fx / deleteObject                                <-> fx(swept | deleted | retired with object: requested) = [deleteObject], run by the driver, dispatching objectDeleted on success
 *
 * retiredObjectEventuallyDone is the safety half of "requested always reaches done": a retired object is either
 * gone from R2 (done) or still has deleteObject in fx, so every Cron run retries it until R2 drops it.
 *
 * Commands (from the repo root, MISE_EXEC_AUTO_INSTALL=0):
 *   mise exec -- quint typecheck specs/attachment-lifecycle.qnt
 *   mise exec -- quint run specs/attachment-lifecycle.qnt --main=correct --invariant=safety --max-samples 30000 --max-steps 30                        # holds
 *   mise exec -- quint run specs/attachment-lifecycle.qnt --main=bugSweepIgnoresState --invariant=attachedNeverSwept --max-samples 10000           # violated (bug instance)
 *   mise exec -- quint run specs/attachment-lifecycle.qnt --main=bugCommitTrustsCheck --invariant=eachAttachmentInAtMostOnePost --max-samples 10000 # violated (bug instance)
 *   mise exec -- quint run specs/attachment-lifecycle.qnt --main=bugIgnoreOwner --invariant=postsUseOwnUploads --max-samples 10000                 # violated (bug instance)
 *   mise exec -- quint run specs/attachment-lifecycle.qnt --main=bugDeleteObjectOnce --invariant=objectDoneOnlyWhenGone --max-samples 10000        # violated (bug instance)
 *   mise exec -- quint run specs/attachment-lifecycle.qnt --main=bugRetirePending --invariant=retiredWereAttached --max-samples 10000             # violated (bug instance)
 *   mise exec -- quint run specs/attachment-lifecycle.qnt --main=bugRetireIgnoresRetention --invariant=retiredOnlyAfterRetention --max-samples 10000 # violated (bug instance)
 *   mise exec -- quint run specs/attachment-lifecycle.qnt --main=bugRetireIgnoresRetention --invariant=noRetireOfSmall --max-samples 10000         # violated (bug instance)
 *   mise exec -- quint run specs/attachment-lifecycle.qnt --main=bugRetiredWithoutFx --invariant=retiredObjectEventuallyDone --max-samples 10000  # violated (bug instance)
 *   mise exec -- quint run specs/attachment-lifecycle.qnt --main=correct --invariant=neverSwept --max-samples 10000                                # violated by design (witness)
 *   mise exec -- quint run specs/attachment-lifecycle.qnt --main=correct --invariant=neverAttached --max-samples 10000                             # violated by design (witness)
 *   mise exec -- quint run specs/attachment-lifecycle.qnt --main=correct --invariant=neverFourAttached --max-samples 10000                         # violated by design (witness)
 *   mise exec -- quint run specs/attachment-lifecycle.qnt --main=correct --invariant=neverCommitRejected --max-samples 10000                       # violated by design (witness)
 *   mise exec -- quint run specs/attachment-lifecycle.qnt --main=correct --invariant=neverObjectGone --max-samples 10000                           # violated by design (witness)
 *   mise exec -- quint run specs/attachment-lifecycle.qnt --main=correct --invariant=neverRetired --max-samples 10000                              # violated by design (witness)
 *   mise exec -- quint run specs/attachment-lifecycle.qnt --main=correct --invariant=neverRetiredObjectDone --max-samples 30000 --max-steps 30    # violated by design (witness)
 *   mise exec -- quint run specs/attachment-lifecycle.qnt --main=correct --invariant=neverDeletedAfterRetire --max-samples 30000 --max-steps 30   # violated by design (witness)
 */
module attachmentLifecycle {
  /** false models a sweep that deletes by age alone, without looking at the state. */
  const SWEEP_CHECKS_STATE: bool
  /** false models a commit that trusts the check and updates without the attached_at / TTL / owner conditions. */
  const COMMIT_RECHECKS: bool
  /** false models checkAttachable without the uploaded_by_principal check. */
  const OWNER_CHECK: bool
  /** false models sweep / delete marking the object gone at once, as if the R2 delete could not fail. */
  const OBJECT_MARKER: bool
  /** false models retire treating a pending upload like an attached one (listRetirable without the state guard). */
  const RETIRE_ATTACHED_ONLY: bool
  /** false models retire without the `retain_until <= now` condition (any attached row, small or not yet due). */
  const RETIRE_CHECKS_RETENTION: bool
  /** false models fx(retired) forgetting the object, as if retiring were only a row update. */
  const RETIRED_FX: bool

  type Obj = Requested | Done
  /** retain_until: None for a file of at most LARGE_ATTACHMENT_BYTES. */
  type Retain = Keep | Until(int)
  type Att =
    | Pending({ expiresAt: int, by: str, retain: Retain })
    | Attached({ at: int, retain: Retain })
    | Swept(Obj)
    | Deleted({ at: int, object: Obj })
    | Retired({ at: int, object: Obj })
  type Write = { post: int, ids: Set[int], by: str }
  type Effect = | DeleteObject

  pure val IDS = Set(1, 2, 3, 4, 5, 6)
  pure val POSTS = Set(1, 2, 3)
  pure val PRINCIPALS = Set("p", "q")
  pure val TTL = 2
  /** LARGE_ATTACHMENT_RETENTION_MS in ticks; longer than TTL, as 30 days is longer than 24 hours. */
  pure val RETENTION = 3
  pure val MAX_PER_POST = 4
  pure val MAX_CLOCK = 7

  /** Uploaded attachments by id. */
  var att: int -> Att
  /** Ghost: who uploaded each attachment. */
  var uploader: int -> str
  /** Ghost: the retain_until written at the INSERT (the row keeps it). */
  var retainOf: int -> Retain
  /** Ghost: whether the attachment was ever attached to a post. */
  var wasAttached: int -> bool
  /** Ghost: whether R2 really dropped the object. */
  var objectGone: int -> bool
  /** Ghost: whether the attachment was ever retired (for the moderation-after-retire witness). */
  var wasRetired: int -> bool
  /** Attachments of each created post (set once, when the post is written). */
  var postAtts: int -> Set[int]
  /** Ghost: the principal of each created post. */
  var postBy: int -> str
  /** Checked writes waiting for their batch. */
  var checked: Set[Write]
  /** Ghost: whether the last commit was rolled back, for a witness. */
  var lastRejected: bool
  var clock: int

  pure def initialObject: Obj = if (OBJECT_MARKER) Requested else Done

  pure def due(r: Retain, now: int): bool = match r {
    | Keep => not(RETIRE_CHECKS_RETENTION)
    | Until(u) => now >= u or not(RETIRE_CHECKS_RETENTION)
  }

  // --- transition() ---
  pure def transitionAttach(a: Att, now: int): Att = match a {
    | Pending(p) => if (now < p.expiresAt) Attached({ at: now, retain: p.retain }) else a
    | Attached(_) => a
    | Swept(_) => a
    | Deleted(_) => a
    | Retired(_) => a
  }

  pure def transitionSweep(a: Att, now: int): Att = match a {
    | Pending(p) => if (now >= p.expiresAt) Swept(initialObject) else a
    | Attached(_) => a
    | Swept(_) => a
    | Deleted(_) => a
    | Retired(_) => a
  }

  pure def transitionDelete(a: Att, at: int): Att = match a {
    | Pending(_) => Deleted({ at: at, object: initialObject })
    | Attached(_) => Deleted({ at: at, object: initialObject })
    | Swept(_) => a
    | Deleted(_) => a
    | Retired(r) => Deleted({ at: at, object: r.object })
  }

  pure def transitionRetire(a: Att, now: int): Att = match a {
    | Pending(p) => if (not(RETIRE_ATTACHED_ONLY) and due(p.retain, now)) Retired({ at: now, object: Requested }) else a
    | Attached(t) => if (due(t.retain, now)) Retired({ at: now, object: Requested }) else a
    | Swept(_) => a
    | Deleted(_) => a
    | Retired(_) => a
  }

  pure def transitionObjectDeleted(a: Att): Att = match a {
    | Pending(_) => a
    | Attached(_) => a
    | Swept(_) => Swept(Done)
    | Deleted(d) => Deleted({ ...d, object: Done })
    | Retired(r) => Retired({ ...r, object: Done })
  }

  // --- fx() ---
  pure def fx(a: Att): Set[Effect] = match a {
    | Pending(_) => Set()
    | Attached(_) => Set()
    | Swept(o) => if (o == Requested) Set(DeleteObject) else Set()
    | Deleted(d) => if (d.object == Requested) Set(DeleteObject) else Set()
    | Retired(r) => if (r.object == Requested and RETIRED_FX) Set(DeleteObject) else Set()
  }

  pure def ownedBy(a: Att, by: str): bool = match a {
    | Pending(p) => p.by == by or not(OWNER_CHECK)
    | _ => true
  }

  // --- checkAttachable(): at most 4, every one pending, unexpired and uploaded by the caller ---
  pure def attachable(atts: int -> Att, ids: Set[int], now: int, by: str): bool =
    ids.size() <= MAX_PER_POST and ids.forall(id => atts.keys().contains(id) and ownedBy(atts.get(id), by) and transitionAttach(atts.get(id), now) != atts.get(id))

  pure def objectDone(a: Att): bool = match a {
    | Swept(o) => o == Done
    | Deleted(d) => d.object == Done
    | Retired(r) => r.object == Done
    | _ => false
  }

  pure def isRetired(a: Att): bool = match a { | Retired(_) => true | _ => false }

  action unchangedGhosts = all { uploader' = uploader, retainOf' = retainOf, objectGone' = objectGone, wasRetired' = wasRetired }
  action unchangedPosts = all { postAtts' = postAtts, postBy' = postBy, wasAttached' = wasAttached }

  action init = all {
    att' = Map(),
    uploader' = Map(),
    retainOf' = Map(),
    wasAttached' = Map(),
    objectGone' = Map(),
    wasRetired' = Map(),
    postAtts' = Map(),
    postBy' = Map(),
    checked' = Set(),
    lastRejected' = false,
    clock' = 0,
  }

  /** The INSERT: a large file also gets retain_until = created_at + RETENTION. */
  action upload = {
    nondet id = IDS.oneOf()
    nondet by = PRINCIPALS.oneOf()
    nondet large = Set(true, false).oneOf()
    val retain = if (large) Until(clock + RETENTION) else Keep
    all {
      not(att.keys().contains(id)),
      att' = att.put(id, Pending({ expiresAt: clock + TTL, by: by, retain: retain })),
      uploader' = uploader.put(id, by),
      retainOf' = retainOf.put(id, retain),
      wasAttached' = wasAttached.put(id, false),
      objectGone' = objectGone.put(id, false),
      wasRetired' = wasRetired.put(id, false),
      postAtts' = postAtts, postBy' = postBy, checked' = checked, lastRejected' = lastRejected, clock' = clock,
    }
  }

  action tick = all {
    clock < MAX_CLOCK,
    clock' = clock + 1,
    att' = att, unchangedGhosts, unchangedPosts, checked' = checked, lastRejected' = lastRejected,
  }

  /** create_thread / post with attachment_ids: the read and checkAttachable(); a rejected write changes nothing. */
  action check = {
    nondet post = POSTS.oneOf()
    nondet by = PRINCIPALS.oneOf()
    nondet ids = att.keys().powerset().oneOf()
    all {
      not(postAtts.keys().contains(post)),
      checked.forall(w => w.post != post),
      ids != Set(),
      checked' = if (attachable(att, ids, clock, by)) checked.union(Set({ post: post, ids: ids, by: by })) else checked,
      att' = att, unchangedGhosts, unchangedPosts, lastRejected' = lastRejected, clock' = clock,
    }
  }

  /** The D1 batch of a checked write: all of its uploads or none. */
  action commit = all {
    checked != Set(),
    nondet w = checked.oneOf()
    val ok = if (COMMIT_RECHECKS) attachable(att, w.ids, clock, w.by) else true
    all {
      checked' = checked.exclude(Set(w)),
      lastRejected' = not(ok),
      if (ok) all {
        att' = w.ids.fold(att, (acc, id) => acc.set(id, if (COMMIT_RECHECKS) transitionAttach(acc.get(id), clock) else Attached({ at: clock, retain: retainOf.get(id) }))),
        postAtts' = postAtts.put(w.post, w.ids),
        postBy' = postBy.put(w.post, w.by),
        wasAttached' = w.ids.fold(wasAttached, (acc, id) => acc.set(id, true)),
      } else all { att' = att, unchangedPosts },
      unchangedGhosts, clock' = clock,
    }
  }

  action sweep = all {
    att.keys() != Set(),
    nondet id = att.keys().oneOf()
    all {
      att' = att.set(id, if (SWEEP_CHECKS_STATE) transitionSweep(att.get(id), clock) else Swept(initialObject)),
      unchangedGhosts, unchangedPosts, checked' = checked, lastRejected' = lastRejected, clock' = clock,
    }
  }

  action delete = all {
    att.keys() != Set(),
    nondet id = att.keys().oneOf()
    all {
      att' = att.set(id, transitionDelete(att.get(id), clock)),
      unchangedGhosts, unchangedPosts, checked' = checked, lastRejected' = lastRejected, clock' = clock,
    }
  }

  /** The Cron's retire stage: listRetirable(now) and the guarded UPDATE through transitionRetire. */
  action retire = all {
    att.keys() != Set(),
    nondet id = att.keys().oneOf()
    val after = transitionRetire(att.get(id), clock)
    all {
      att' = att.set(id, after),
      wasRetired' = wasRetired.set(id, wasRetired.get(id) or isRetired(after)),
      uploader' = uploader, retainOf' = retainOf, objectGone' = objectGone, unchangedPosts, checked' = checked, lastRejected' = lastRejected, clock' = clock,
    }
  }

  /** fx(...) = [deleteObject]; R2 may fail and the Cron retries. */
  action deleteObject = all {
    att.keys().exists(id => fx(att.get(id)).contains(DeleteObject)),
    nondet id = att.keys().filter(i => fx(att.get(i)).contains(DeleteObject)).oneOf()
    nondet ok = Set(true, false).oneOf()
    all {
      if (ok) all {
        att' = att.set(id, transitionObjectDeleted(att.get(id))),
        objectGone' = objectGone.set(id, true),
      } else all { att' = att, objectGone' = objectGone },
      uploader' = uploader, retainOf' = retainOf, wasRetired' = wasRetired, unchangedPosts, checked' = checked, lastRejected' = lastRejected, clock' = clock,
    }
  }

  action step = any { upload, upload, tick, check, check, commit, commit, sweep, delete, retire, deleteObject }

  // --- invariants ---
  val attachedNeverSwept = postAtts.keys().forall(p => postAtts.get(p).forall(id => match att.get(id) { | Swept(_) => false | _ => true }))
  val atMostFourPerPost = postAtts.keys().forall(p => postAtts.get(p).size() <= MAX_PER_POST)
  val postAttachmentsStayAttached = postAtts.keys().forall(p => postAtts.get(p).forall(id => match att.get(id) {
    | Attached(_) => true
    | Deleted(_) => true
    | Retired(_) => true
    | Pending(_) => false
    | Swept(_) => false
  }))
  val eachAttachmentInAtMostOnePost = postAtts.keys().forall(p => postAtts.keys().forall(q => p == q or postAtts.get(p).intersect(postAtts.get(q)) == Set()))
  val postsUseOwnUploads = postAtts.keys().forall(p => postAtts.get(p).forall(id => uploader.get(id) == postBy.get(p)))
  /** The marker says done only after R2 really dropped the object; until then the Cron retries. */
  val objectDoneOnlyWhenGone = att.keys().forall(id => objectDone(att.get(id)) implies objectGone.get(id))
  /** No attachment retires before its retain_until. */
  val retiredOnlyAfterRetention = att.keys().forall(id => match att.get(id) {
    | Retired(r) => match retainOf.get(id) { | Until(u) => r.at >= u | Keep => true }
    | _ => true
  })
  /** A file of at most LARGE_ATTACHMENT_BYTES (no retain_until) never retires. */
  val noRetireOfSmall = att.keys().forall(id => isRetired(att.get(id)) implies retainOf.get(id) != Keep)
  /** A retired object is gone from R2, or fx still asks for its delete (so the Cron keeps retrying). */
  val retiredObjectEventuallyDone = att.keys().forall(id => match att.get(id) {
    | Retired(r) => (r.object == Done and objectGone.get(id)) or fx(att.get(id)).contains(DeleteObject)
    | _ => true
  })
  /** Only a post's attachment retires (a pending one is the sweep's; `gone` is shown on a post). */
  val retiredWereAttached = att.keys().forall(id => isRetired(att.get(id)) implies wasAttached.get(id))
  val safety = attachedNeverSwept and atMostFourPerPost and postAttachmentsStayAttached and eachAttachmentInAtMostOnePost and postsUseOwnUploads and objectDoneOnlyWhenGone
    and retiredOnlyAfterRetention and noRetireOfSmall and retiredObjectEventuallyDone and retiredWereAttached

  // --- reachability witnesses (violated by design) ---
  val neverSwept = att.keys().forall(id => match att.get(id) { | Swept(_) => false | _ => true })
  val neverAttached = postAtts.keys() == Set()
  val neverFourAttached = postAtts.keys().forall(p => postAtts.get(p).size() < MAX_PER_POST)
  val neverCommitRejected = not(lastRejected)
  val neverObjectGone = att.keys().forall(id => not(objectGone.get(id)))
  val neverRetired = att.keys().forall(id => not(isRetired(att.get(id))))
  /** Moderation after retention: a retired attachment whose post was deleted is shown as deleted (not found). */
  val neverDeletedAfterRetire = att.keys().forall(id => not(wasRetired.get(id) and match att.get(id) { | Deleted(_) => true | _ => false }))
  val neverRetiredObjectDone = att.keys().forall(id => not(isRetired(att.get(id)) and objectGone.get(id)))
}

module correct {
  import attachmentLifecycle(SWEEP_CHECKS_STATE = true, COMMIT_RECHECKS = true, OWNER_CHECK = true, OBJECT_MARKER = true, RETIRE_ATTACHED_ONLY = true, RETIRE_CHECKS_RETENTION = true, RETIRED_FX = true).*
}

module bugSweepIgnoresState {
  import attachmentLifecycle(SWEEP_CHECKS_STATE = false, COMMIT_RECHECKS = true, OWNER_CHECK = true, OBJECT_MARKER = true, RETIRE_ATTACHED_ONLY = true, RETIRE_CHECKS_RETENTION = true, RETIRED_FX = true).*
}

module bugCommitTrustsCheck {
  import attachmentLifecycle(SWEEP_CHECKS_STATE = true, COMMIT_RECHECKS = false, OWNER_CHECK = true, OBJECT_MARKER = true, RETIRE_ATTACHED_ONLY = true, RETIRE_CHECKS_RETENTION = true, RETIRED_FX = true).*
}

module bugIgnoreOwner {
  import attachmentLifecycle(SWEEP_CHECKS_STATE = true, COMMIT_RECHECKS = true, OWNER_CHECK = false, OBJECT_MARKER = true, RETIRE_ATTACHED_ONLY = true, RETIRE_CHECKS_RETENTION = true, RETIRED_FX = true).*
}

module bugDeleteObjectOnce {
  import attachmentLifecycle(SWEEP_CHECKS_STATE = true, COMMIT_RECHECKS = true, OWNER_CHECK = true, OBJECT_MARKER = false, RETIRE_ATTACHED_ONLY = true, RETIRE_CHECKS_RETENTION = true, RETIRED_FX = true).*
}

/** Retire also takes a pending upload whose retain_until passed (one the sweep has not reached yet). */
module bugRetirePending {
  import attachmentLifecycle(SWEEP_CHECKS_STATE = true, COMMIT_RECHECKS = true, OWNER_CHECK = true, OBJECT_MARKER = true, RETIRE_ATTACHED_ONLY = false, RETIRE_CHECKS_RETENTION = true, RETIRED_FX = true).*
}

module bugRetireIgnoresRetention {
  import attachmentLifecycle(SWEEP_CHECKS_STATE = true, COMMIT_RECHECKS = true, OWNER_CHECK = true, OBJECT_MARKER = true, RETIRE_ATTACHED_ONLY = true, RETIRE_CHECKS_RETENTION = false, RETIRED_FX = true).*
}

module bugRetiredWithoutFx {
  import attachmentLifecycle(SWEEP_CHECKS_STATE = true, COMMIT_RECHECKS = true, OWNER_CHECK = true, OBJECT_MARKER = true, RETIRE_ATTACHED_ONLY = true, RETIRE_CHECKS_RETENTION = true, RETIRED_FX = false).*
}
