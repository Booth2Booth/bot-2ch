// -*- mode: Bluespec; -*-
/**
 * `notify` on post and create_thread (docs/superpowers/specs/2026-12-25-post-notify-design.md, 再送).
 *
 * One post, sent by several attempts that carry the same idempotency_key: resends, some of them concurrent. An attempt
 * writes the post (a resend finds it), then asks the push service for the notification. The service looks its key up and
 * inserts under a unique index; the key is made from the post, so every attempt shares it. An attempt can stop anywhere
 * (its answer is lost), and the service can refuse (rate limit, no keys): the post then stays and is answered as written.
 *
 * Mirrors apps/web/src/server/mcp/post-notification.ts and services/push/index.ts:
 *   writePost  <-> services.post.create / thread.create, "created" or "duplicate"
 *   look       <-> resendMayNotify (a resend, "duplicate", of an old post is answered `skipped`), then existing(): findByKey,
 *                  answered by replay()
 *   insert     <-> notifications.insert: ON CONFLICT DO NOTHING, "inserted" or "taken"
 *   refuse     <-> any NotifyError: `notification.error` in a result that is not isError
 *   grow       <-> the post reaches PUSH_LOG_RETENTION_MS less an hour, the age at which look starts to skip
 *   purge      <-> purgeLog, at least an hour later: no attempt that began before `grow` still runs
 *   stop       <-> the request dying; the bot sees no answer
 *
 * Simplifications (not modelled): the push itself goes out after the insert, so a request that dies between the two leaves
 * a row that was never pushed, and a resend answers it as a duplicate (notify_humans with a key does the same).
 *
 * Commands (from the repo root, MISE_EXEC_AUTO_INSTALL=0):
 *   mise exec -- quint typecheck specs/post-notify.qnt
 *   mise exec -- quint run specs/post-notify.qnt --main=correct --invariant=safety --max-samples 50000 --max-steps 16           # holds
 *   mise exec -- quint run specs/post-notify.qnt --main=correct --invariant=neverRecovers --max-samples 50000 --max-steps 16    # violated (reachability witness)
 *   mise exec -- quint run specs/post-notify.qnt --main=correct --invariant=neverSkipsPurged --max-samples 50000 --max-steps 16 # violated (reachability witness)
 *   mise exec -- quint run specs/post-notify.qnt --main=bugResendAnyAge --invariant=atMostOneNotification --max-samples 50000 --max-steps 16 # violated (bug instance)
 *   mise exec -- quint run specs/post-notify.qnt --main=bugNoMargin --invariant=atMostOneNotification --max-samples 200000 --max-steps 16 # violated (bug instance)
 *   mise exec -- quint run specs/post-notify.qnt --main=bugKeyPerAttempt --invariant=atMostOneNotification --max-samples 50000 --max-steps 16 # violated (bug instance)
 *   mise exec -- quint run specs/post-notify.qnt --main=bugNoUniqueKey --invariant=atMostOneNotification --max-samples 200000 --max-steps 16 # violated (bug instance)
 *   mise exec -- quint run specs/post-notify.qnt --main=bugNotifyFirst --invariant=notifiedPostExists --max-samples 50000 --max-steps 16 # violated (bug instance)
 *   mise exec -- quint run specs/post-notify.qnt --main=bugFailTogether --invariant=writtenIsAnswered --max-samples 50000 --max-steps 16 # violated (bug instance)
 */
module postNotify {
  /** false models a key made per attempt instead of from the post. */
  const KEY_FROM_POST: bool
  /** false models an insert that trusts the look before it. */
  const UNIQUE_KEY: bool
  /** false models a notification sent before the post is written. */
  const POST_FIRST: bool
  /** false models a refused notification answered as a failed post. */
  const POST_SURVIVES: bool
  /** false models a resend that notifies whatever the age of its post. */
  const SKIP_OLD: bool
  /** false models a skip that starts only when the log can go, so an attempt may straddle the purge. */
  const MARGIN: bool

  pure val ATTEMPTS = Set(1, 2, 3)
  /** Two wordings of `notify`: a resend may carry another one. */
  pure val WORDS = Set(1, 2)

  /** `resend`: the write answered `duplicate`. `early`: the attempt began before `grow`. */
  type Attempt = { phase: str, words: int, wrote: bool, resend: bool, early: bool, answer: str }
  type State = {
    posts: int,
    /** Every notification ever inserted; each is pushed at most once, after its insert. */
    sent: Set[{ key: int, words: int, by: int }],
    /** The push_notifications rows: `sent` until the Cron purges them. */
    log: Set[{ key: int, words: int, by: int }],
    old: bool,
    purged: bool,
    attempts: int -> Attempt,
  }

  var s: State

  pure def keyOf(a: int): int = if (KEY_FROM_POST) 0 else a

  pure def withAttempt(st: State, a: int, attempt: Attempt): State = { ...st, attempts: st.attempts.set(a, attempt) }

  pure def answered(st: State, a: int, answer: str): State = withAttempt(st, a, { ...st.attempts.get(a), phase: "done", answer: answer })

  pure def replayed(st: State, a: int): State = {
    val same = st.log.exists(row => row.key == keyOf(a) and row.words == st.attempts.get(a).words)
    answered(st, a, if (same) "duplicate" else "keyInUse")
  }

  pure def inserted(st: State, a: int): State = {
    val row = { key: keyOf(a), words: st.attempts.get(a).words, by: a }
    { ...answered(st, a, "sent"), log: st.log.union(Set(row)), sent: st.sent.union(Set(row)) }
  }

  pure def taken(st: State, a: int): bool = st.log.exists(row => row.key == keyOf(a))

  action init = s' = { posts: 0, sent: Set(), log: Set(), old: false, purged: false, attempts: ATTEMPTS.mapBy(_ => { phase: "idle", words: 1, wrote: false, resend: false, early: false, answer: "none" }) }

  action begin(a: int, words: int): bool = all {
    s.attempts.get(a).phase == "idle",
    s' = withAttempt(s, a, { ...s.attempts.get(a), phase: "writing", words: words, early: not(s.old) }),
  }

  action writePost(a: int): bool = all {
    s.attempts.get(a).phase == "writing",
    s' = { ...withAttempt(s, a, { ...s.attempts.get(a), phase: "written", wrote: true, resend: s.posts == 1 }), posts: if (s.posts == 0) 1 else s.posts },
  }

  action failPost(a: int): bool = all {
    s.attempts.get(a).phase == "writing",
    s' = answered(s, a, "failed"),
  }

  action look(a: int): bool = all {
    s.attempts.get(a).phase == "written" or (not(POST_FIRST) and s.attempts.get(a).phase == "writing"),
    s' = if (SKIP_OLD and s.old and s.attempts.get(a).resend) answered(s, a, "skipped") else if (taken(s, a)) replayed(s, a) else withAttempt(s, a, { ...s.attempts.get(a), phase: "looked" }),
  }

  action insert(a: int): bool = all {
    s.attempts.get(a).phase == "looked",
    s' = if (UNIQUE_KEY and taken(s, a)) replayed(s, a) else inserted(s, a),
  }

  action refuse(a: int): bool = all {
    Set("written", "looked").contains(s.attempts.get(a).phase),
    s' = answered(s, a, if (POST_SURVIVES) "notNotified" else "failed"),
  }

  action stop(a: int): bool = all {
    Set("writing", "written", "looked").contains(s.attempts.get(a).phase),
    s' = answered(s, a, "lost"),
  }

  action grow = all {
    s.posts == 1,
    not(s.old),
    s' = { ...s, old: true },
  }

  action purge = all {
    s.old,
    s.log.size() > 0,
    MARGIN implies ATTEMPTS.forall(a => s.attempts.get(a).early implies s.attempts.get(a).phase == "done"),
    s' = { ...s, log: Set(), purged: true },
  }

  action step = {
    nondet a = ATTEMPTS.oneOf()
    nondet words = WORDS.oneOf()
    any {
      begin(a, words),
      writePost(a),
      failPost(a),
      look(a),
      insert(a),
      refuse(a),
      stop(a),
      grow,
      purge,
    }
  }

  val atMostOneNotification = s.sent.size() <= 1
  val notifiedPostExists = s.sent.size() > 0 implies s.posts == 1
  /** An answer that says the post failed is never given for a post that was written. */
  val writtenIsAnswered = ATTEMPTS.forall(a => s.attempts.get(a).wrote implies s.attempts.get(a).answer != "failed")
  val duplicateSaysTheSame = ATTEMPTS.forall(a =>
    s.attempts.get(a).answer == "duplicate" implies s.sent.exists(row => row.words == s.attempts.get(a).words)
  )
  val safety = atMostOneNotification and notifiedPostExists and writtenIsAnswered and duplicateSaysTheSame

  /** Violated by design: a resend sends the notification that a stopped attempt never got to. */
  val neverRecovers = not(ATTEMPTS.exists(a => s.attempts.get(a).wrote and s.attempts.get(a).answer == "lost" and ATTEMPTS.exists(b => s.attempts.get(b).answer == "sent")))

  /** Violated by design: a resend after the purge is answered `skipped`, though the log no longer says why. */
  val neverSkipsPurged = not(s.purged and s.sent.size() == 1 and ATTEMPTS.exists(a => not(s.attempts.get(a).early) and s.attempts.get(a).answer == "skipped"))
}

module correct {
  import postNotify(KEY_FROM_POST = true, UNIQUE_KEY = true, POST_FIRST = true, POST_SURVIVES = true, SKIP_OLD = true, MARGIN = true).*
}

module bugKeyPerAttempt {
  import postNotify(KEY_FROM_POST = false, UNIQUE_KEY = true, POST_FIRST = true, POST_SURVIVES = true, SKIP_OLD = true, MARGIN = true).*
}

module bugNoUniqueKey {
  import postNotify(KEY_FROM_POST = true, UNIQUE_KEY = false, POST_FIRST = true, POST_SURVIVES = true, SKIP_OLD = true, MARGIN = true).*
}

module bugNotifyFirst {
  import postNotify(KEY_FROM_POST = true, UNIQUE_KEY = true, POST_FIRST = false, POST_SURVIVES = true, SKIP_OLD = true, MARGIN = true).*
}

module bugFailTogether {
  import postNotify(KEY_FROM_POST = true, UNIQUE_KEY = true, POST_FIRST = true, POST_SURVIVES = false, SKIP_OLD = true, MARGIN = true).*
}

module bugResendAnyAge {
  import postNotify(KEY_FROM_POST = true, UNIQUE_KEY = true, POST_FIRST = true, POST_SURVIVES = true, SKIP_OLD = false, MARGIN = true).*
}

module bugNoMargin {
  import postNotify(KEY_FROM_POST = true, UNIQUE_KEY = true, POST_FIRST = true, POST_SURVIVES = true, SKIP_OLD = true, MARGIN = false).*
}
