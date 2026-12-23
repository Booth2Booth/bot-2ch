// -*- mode: Bluespec; -*-
/**
 * Publishing a thread read-only on the share host (docs/superpowers/plans/2026-12-21-public-share.md).
 *
 * A reader inside Access publishes a thread (POST /api/threads/:id/share) and the server issues a fresh token;
 * `share-bot-2ch.<domain>/s/<token>` then shows the thread to anyone. Revoking (DELETE) ends that token for good;
 * publishing again issues a new one. A page may still show a link that was revoked and replaced since: its revoke names
 * the link it shows and must leave the newer one alone. Publishing twice at once (two tabs, a retry) must leave one live token: the
 * request reads, then writes, and only the database's partial unique index (one unrevoked share per thread) stops a
 * second insert. A token resolves only while its share is unrevoked and its thread and board are live.
 *
 * Mirrors apps/web/src/server/services/share:
 *   shares                 <-> thread_shares rows (token, thread_id, revoked_at)
 *   publishRead/Write      <-> share.publish: find the live share, else insert (ON CONFLICT DO NOTHING + reread)
 *   revoke                 <-> share.revoke(thread, token): set revoked_at on the live share whose token the page shows
 *                              (a link already gone, or replaced by a newer one, is a no-op that answers success;
 *                              a request that names no link is a 400 before the service, so it is no step here)
 *   resolve(token)         <-> share.resolve: the joined read every share-host request starts from
 *   ban                    <-> moderation.ban: one batch bans the principal and revokes every live share they published
 *   publishWrite's ban read <-> the INSERT's NOT EXISTS (banned_principals): a ban may land after the guard let a publish through
 *   listed                 <-> share.list: the tokens of GET /api/shares (its 200-row cut is not modelled)
 *
 * Commands (from the repo root, MISE_EXEC_AUTO_INSTALL=0):
 *   mise exec -- quint typecheck specs/thread-share.qnt
 *   mise exec -- quint run specs/thread-share.qnt --main=correct --invariant=safety --max-samples 100000 --max-steps 20              # holds
 *   mise exec -- quint run specs/thread-share.qnt --main=bugNoUniqueIndex --invariant=atMostOneLive --max-samples 100000 --max-steps 20 # violated (bug instance)
 *   mise exec -- quint run specs/thread-share.qnt --main=bugReusedToken --invariant=revokedNeverResolves --max-samples 100000 --max-steps 20 # violated (bug instance)
 *   mise exec -- quint run specs/thread-share.qnt --main=bugIgnoresDeletion --invariant=resolvesOnlyLive --max-samples 100000 --max-steps 20 # violated (bug instance)
 *   mise exec -- quint run specs/thread-share.qnt --main=bugListIgnoresDeletion --invariant=listedIffResolves --max-samples 100000 --max-steps 20 # violated (bug instance)
 *   mise exec -- quint run specs/thread-share.qnt --main=bugRevokeIgnoresToken --invariant=revokeEndsOnlyShown --max-samples 100000 --max-steps 20 # violated (bug instance)
 *   mise exec -- quint run specs/thread-share.qnt --main=bugBanKeepsLinks --invariant=bannedLinksEnd --max-samples 100000 --max-steps 20 # violated (bug instance)
 *   mise exec -- quint run specs/thread-share.qnt --main=bugInsertIgnoresBan --invariant=bannedLinksEnd --max-samples 100000 --max-steps 20 # violated (bug instance)
 *   mise exec -- quint run specs/thread-share.qnt --main=correct --invariant=neverBanEnds --max-samples 100000 --max-steps 20         # violated by design (witness)
 *   mise exec -- quint run specs/thread-share.qnt --main=correct --invariant=neverStaleRevoke --max-samples 100000 --max-steps 20     # violated by design (witness)
 *   mise exec -- quint run specs/thread-share.qnt --main=correct --invariant=neverResolves --max-samples 10000 --max-steps 10         # violated by design (witness)
 *   mise exec -- quint run specs/thread-share.qnt --main=correct --invariant=neverReshared --max-samples 100000 --max-steps 20        # violated by design (witness)
 */
module threadShare {
  /** false models a table without the partial unique index: two concurrent publishes both insert. */
  const UNIQUE_LIVE: bool
  /** false models a token derived from the thread (not random): publishing again brings a revoked URL back. */
  const FRESH_TOKEN: bool
  /** false models a resolve that reads the share row alone, ignoring a deleted thread or board. */
  const CHECK_LIVE: bool
  /** false models a list with its own condition, which forgets a deleted thread or board. */
  const LIST_CHECKS_LIVE: bool
  /** false models a revoke that names only the thread: it ends whatever link is live now. */
  const REVOKE_NAMES_TOKEN: bool
  /** false models a ban that only stops new writes: the links the principal published stay open. */
  const BAN_REVOKES: bool
  /** false models an insert that trusts the guard's earlier read of the ban list. */
  const INSERT_CHECKS_BAN: bool

  pure val THREADS = Set(1, 2)
  pure val PRINCIPALS = Set("alice", "bob")

  type Share = { token: int, thread: int, by: str, revoked: bool }
  /** A publish request between its read and its write: whether it saw a live share. */
  type Pending = { id: int, thread: int, by: str, sawLive: bool }
  type Resolved = Found(int) | Missing

  var shares: Set[Share]
  var pending: Set[Pending]
  var threadLive: int -> bool
  var boardLive: bool
  var nextToken: int
  var nextRequest: int
  /** Ghost: every token that was ever revoked, or named by a revoke that was answered. */
  var everRevoked: Set[int]
  var banned: Set[str]
  /** Ghost: a ban ended a live link. */
  var banEnded: bool
  /** Ghosts: a revoke ended a link other than the one it was for; a revoke was handled while a newer link was live. */
  var endedAnother: bool
  var staleRevoke: bool

  def liveSharesOf(s: Set[Share], t: int): Set[Share] = s.filter(sh => sh.thread == t and not(sh.revoked))

  def resolve(token: int): Resolved = {
    val hits = shares.filter(sh => sh.token == token and not(sh.revoked) and (not(CHECK_LIVE) or (threadLive.get(sh.thread) and boardLive)))
    if (hits.size() == 0) Missing else Found(hits.fold(0, (acc, sh) => sh.thread))
  }

  /** The published threads page: the tokens of the unrevoked shares whose thread and board are live. */
  def listed: Set[int] = shares.filter(sh => not(sh.revoked) and (not(LIST_CHECKS_LIVE) or (threadLive.get(sh.thread) and boardLive))).map(sh => sh.token)

  def tokenFor(t: int): int = if (FRESH_TOKEN) nextToken else t

  action init = all {
    shares' = Set(),
    pending' = Set(),
    threadLive' = THREADS.mapBy(_ => true),
    boardLive' = true,
    nextToken' = 100,
    nextRequest' = 0,
    everRevoked' = Set(),
    endedAnother' = false,
    staleRevoke' = false,
    banned' = Set(),
    banEnded' = false,
  }

  /** The guard refuses a banned principal; then the request reads the live share (a deleted thread or board answers 404 and ends the request). */
  action publishRead = nondet t = THREADS.oneOf()
    nondet by = PRINCIPALS.oneOf()
    all {
      not(by.in(banned)),
      threadLive.get(t),
      boardLive,
      pending' = pending.union(Set({ id: nextRequest, thread: t, by: by, sawLive: liveSharesOf(shares, t).size() > 0 })),
      nextRequest' = nextRequest + 1,
      shares' = shares,
      threadLive' = threadLive,
      boardLive' = boardLive,
      nextToken' = nextToken,
      everRevoked' = everRevoked,
      endedAnother' = endedAnother,
      staleRevoke' = staleRevoke,
      banned' = banned,
      banEnded' = banEnded,
    }

  /** Inserts unless it saw a live share; with the index, an insert that meets a live share is dropped (DO NOTHING). */
  action publishWrite = nondet p = pending.oneOf()
    val blocked = p.sawLive or (UNIQUE_LIVE and liveSharesOf(shares, p.thread).size() > 0) or (INSERT_CHECKS_BAN and p.by.in(banned))
    val token = tokenFor(p.thread)
    // A reused token replaces its old row (the same primary key), which is how a revoked URL comes back.
    val kept = shares.filter(sh => sh.token != token)
    all {
      pending' = pending.exclude(Set(p)),
      shares' = if (blocked) shares else kept.union(Set({ token: token, thread: p.thread, by: p.by, revoked: false })),
      nextToken' = if (blocked) nextToken else nextToken + 1,
      nextRequest' = nextRequest,
      threadLive' = threadLive,
      boardLive' = boardLive,
      everRevoked' = everRevoked,
      endedAnother' = endedAnother,
      staleRevoke' = staleRevoke,
      banned' = banned,
      banEnded' = banEnded,
    }

  /** From a page that shows any share ever issued, live or not: the page may not have refetched since. */
  action revoke = nondet shown = shares.oneOf()
    val live = liveSharesOf(shares, shown.thread)
    val ended = if (REVOKE_NAMES_TOKEN) live.filter(sh => sh.token == shown.token) else live
    all {
      shares' = shares.map(sh => if (sh.in(ended)) { ...sh, revoked: true } else sh),
      everRevoked' = everRevoked.union(ended.map(sh => sh.token)).union(Set(shown.token)),
      endedAnother' = (endedAnother or ended.exists(sh => sh.token != shown.token)),
      staleRevoke' = (staleRevoke or live.exists(sh => sh.token != shown.token)),
      banned' = banned,
      banEnded' = banEnded,
      pending' = pending,
      threadLive' = threadLive,
      boardLive' = boardLive,
      nextToken' = nextToken,
      nextRequest' = nextRequest,
    }

  action deleteThread = nondet t = THREADS.oneOf()
    all {
      threadLive' = threadLive.set(t, false),
      shares' = shares,
      pending' = pending,
      boardLive' = boardLive,
      nextToken' = nextToken,
      nextRequest' = nextRequest,
      everRevoked' = everRevoked,
      endedAnother' = endedAnother,
      staleRevoke' = staleRevoke,
      banned' = banned,
      banEnded' = banEnded,
    }

  action deleteBoard = all {
    boardLive' = false,
    shares' = shares,
    pending' = pending,
    threadLive' = threadLive,
    nextToken' = nextToken,
    nextRequest' = nextRequest,
    everRevoked' = everRevoked,
    endedAnother' = endedAnother,
    staleRevoke' = staleRevoke,
    banned' = banned,
    banEnded' = banEnded,
  }

  /** Banning again is the same step: it also ends what an earlier ban left. */
  action ban = nondet by = PRINCIPALS.oneOf()
    val ended = if (BAN_REVOKES) shares.filter(sh => sh.by == by and not(sh.revoked)) else Set()
    all {
      banned' = banned.union(Set(by)),
      shares' = shares.map(sh => if (sh.in(ended)) { ...sh, revoked: true } else sh),
      everRevoked' = everRevoked.union(ended.map(sh => sh.token)),
      banEnded' = (banEnded or ended.size() > 0),
      pending' = pending,
      threadLive' = threadLive,
      boardLive' = boardLive,
      nextToken' = nextToken,
      nextRequest' = nextRequest,
      endedAnother' = endedAnother,
      staleRevoke' = staleRevoke,
    }

  action step = any { publishRead, publishWrite, revoke, deleteThread, deleteBoard, ban }

  /** One unrevoked share per thread: the URL a reader copies is the only one that works. */
  val atMostOneLive = THREADS.forall(t => liveSharesOf(shares, t).size() <= 1)

  /** A revoked URL never works again, whatever is published later. */
  val revokedNeverResolves = everRevoked.forall(tok => resolve(tok) == Missing)

  /** Nothing of a deleted thread or board is shown. */
  val resolvesOnlyLive = shares.forall(sh => match resolve(sh.token) {
    | Found(t) => threadLive.get(t) and boardLive
    | Missing => true
  })

  /** The list holds exactly the URLs that open: none that is a 404, and none left out. */
  val listedIffResolves = shares.forall(sh => sh.token.in(listed) iff resolve(sh.token) != Missing)

  /** Stopping the link a page shows never ends another one, however old the page is. */
  val revokeEndsOnlyShown = not(endedAnother)

  /** Nothing a banned principal published is open outside Access, however the ban raced the publish. */
  val bannedLinksEnd = shares.forall(sh => sh.by.in(banned) implies resolve(sh.token) == Missing)

  val safety = bannedLinksEnd and atMostOneLive and revokedNeverResolves and revokeEndsOnlyShown and resolvesOnlyLive and listedIffResolves

  /** Witness: some token resolves. */
  val neverResolves = shares.forall(sh => resolve(sh.token) == Missing)

  /** Witness: a thread is published, revoked and published again. */
  val neverReshared = THREADS.forall(t => not(shares.exists(sh => sh.thread == t and sh.revoked) and liveSharesOf(shares, t).size() > 0))

  /** Witness: a ban ends a live link. */
  val neverBanEnds = not(banEnded)

  /** Witness: a page revokes the link it shows after that one was replaced by a newer live link. */
  val neverStaleRevoke = not(staleRevoke)
}

module correct {
  import threadShare(UNIQUE_LIVE = true, FRESH_TOKEN = true, CHECK_LIVE = true, LIST_CHECKS_LIVE = true, REVOKE_NAMES_TOKEN = true, BAN_REVOKES = true, INSERT_CHECKS_BAN = true).*
}

module bugNoUniqueIndex {
  import threadShare(UNIQUE_LIVE = false, FRESH_TOKEN = true, CHECK_LIVE = true, LIST_CHECKS_LIVE = true, REVOKE_NAMES_TOKEN = true, BAN_REVOKES = true, INSERT_CHECKS_BAN = true).*
}

module bugReusedToken {
  import threadShare(UNIQUE_LIVE = true, FRESH_TOKEN = false, CHECK_LIVE = true, LIST_CHECKS_LIVE = true, REVOKE_NAMES_TOKEN = true, BAN_REVOKES = true, INSERT_CHECKS_BAN = true).*
}

module bugIgnoresDeletion {
  import threadShare(UNIQUE_LIVE = true, FRESH_TOKEN = true, CHECK_LIVE = false, LIST_CHECKS_LIVE = true, REVOKE_NAMES_TOKEN = true, BAN_REVOKES = true, INSERT_CHECKS_BAN = true).*
}

module bugListIgnoresDeletion {
  import threadShare(UNIQUE_LIVE = true, FRESH_TOKEN = true, CHECK_LIVE = true, LIST_CHECKS_LIVE = false, REVOKE_NAMES_TOKEN = true, BAN_REVOKES = true, INSERT_CHECKS_BAN = true).*
}

module bugRevokeIgnoresToken {
  import threadShare(UNIQUE_LIVE = true, FRESH_TOKEN = true, CHECK_LIVE = true, LIST_CHECKS_LIVE = true, REVOKE_NAMES_TOKEN = false, BAN_REVOKES = true, INSERT_CHECKS_BAN = true).*
}

module bugBanKeepsLinks {
  import threadShare(UNIQUE_LIVE = true, FRESH_TOKEN = true, CHECK_LIVE = true, LIST_CHECKS_LIVE = true, REVOKE_NAMES_TOKEN = true, BAN_REVOKES = false, INSERT_CHECKS_BAN = true).*
}

module bugInsertIgnoresBan {
  import threadShare(UNIQUE_LIVE = true, FRESH_TOKEN = true, CHECK_LIVE = true, LIST_CHECKS_LIVE = true, REVOKE_NAMES_TOKEN = true, BAN_REVOKES = true, INSERT_CHECKS_BAN = false).*
}
