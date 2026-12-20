// -*- mode: Bluespec; -*-
/**
 * The memory plugin's Portal connection (docs/superpowers/specs/2026-12-21-memory-portal-oauth-design.md).
 *
 * The user logs in once (login.ts: browser, client registration, code exchange) and every hook process shares one
 * token file. Access tokens live 900 s (tick); refresh rotates the refresh token. A hook refreshes when the stored
 * access token is expired or the Portal answers 401: it re-reads the file first and takes a token another process
 * wrote, else it sends the stored refresh token and writes the reply over the file (tmp + rename, no lock), so the
 * last writer wins. A rejected refresh (400 / 401) reads as not logged in; the hook never opens a browser.
 * The Portal needs initialize: the session id is shared through the agent's data dir, a missing one answers 404,
 * and the hook initializes again once per call. One call sends at most one refresh and one re-initialize.
 * Access can revoke every grant, and the user can log out (revoke + delete the file) or log in again at any time.
 *
 *   LOST_REPLY       <-> true: a refresh reply can be lost after the server rotated (refresh timeout, hook killed)
 *   GRACE            <-> true: a rotated-out refresh token is still accepted while a process that read it before the
 *                        rotation has not written its reply (the spike saw the old one work right after); false: never
 *   Auth             <-> the token file (portal.json): NotLoggedIn | Valid | Expired
 *   Sess             <-> the session file in the agent's data dir; Stale(id) is one the Portal dropped (lapse);
 *                        re-initialize always opens a new session and never re-reads the session file; the file is
 *                        keyed by the login's client, so after login or logout no saved session is read (NoSession)
 *   Proc             <-> one MCPClient.call: Calling / Initializing / Refreshing (sent) / Writing (reply in hand)
 *   start / callPortal / initialize / refreshReply / writeBack <-> read the files, tools/call, initialize, the token
 *                        endpoint's answer, the atomic write of portal.json
 *   login / logout / revoke <-> login.ts login / login.ts logout / Access revoking the grant (Portal sign-out)
 *
 * Without GRACE, two processes that read the same refresh token both send it and the second is rejected while the
 * user is still logged in (noSpuriousLogout fails on authNoGrace): if the grace turns out shorter than a refresh
 * round trip, refresh needs a lock around re-read, send and write.
 * A reply lost after the server rotated leaves a spent refresh token in the file; once the grace ends the user
 * reads as logged out and must log in again, lock or not (authLostReply). The design accepts this as rare.
 * A refresh in flight across logout + login can write the old grant over the new one (neverLoginOverwritten; the
 * implementation re-reads the file right before writing and drops its own result if it changed), and a write
 * after logout can recreate portal.json with a revoked token.
 *
 * Commands (from the repo root, MISE_EXEC_AUTO_INSTALL=0):
 *   mise exec -- quint typecheck specs/memory-auth.qnt
 *   mise exec -- quint run specs/memory-auth.qnt --main=authCorrect --invariant=safety --max-samples=50000 --max-steps=30          # holds
 *   mise exec -- quint run specs/memory-auth.qnt --main=authNoGrace --invariant=lockFree --max-samples=20000 --max-steps=30        # holds
 *   mise exec -- quint run specs/memory-auth.qnt --main=authNoGrace --invariant=noSpuriousLogout --max-samples=20000 --max-steps=30 # violated (bug instance: no lock without a grace)
 *   mise exec -- quint run specs/memory-auth.qnt --main=authLostReply --invariant=lockFree --max-samples=50000 --max-steps=30      # holds
 *   mise exec -- quint run specs/memory-auth.qnt --main=authLostReply --invariant=noSpuriousLogout --max-samples=50000 --max-steps=30 # violated (accepted risk: a lost reply ends in a re-login)
 *   mise exec -- quint run specs/memory-auth.qnt --main=authCorrect --invariant=neverGraceUsed --max-samples=20000 --max-steps=30   # violated by design (witness)
 *   mise exec -- quint run specs/memory-auth.qnt --main=authCorrect --invariant=neverAdopted --max-samples=20000 --max-steps=30     # violated by design (witness)
 *   mise exec -- quint run specs/memory-auth.qnt --main=authCorrect --invariant=neverReinit --max-samples=20000 --max-steps=30      # violated by design (witness)
 *   mise exec -- quint run specs/memory-auth.qnt --main=authCorrect --invariant=neverRevokedOut --max-samples=20000 --max-steps=30  # violated by design (witness)
 *   mise exec -- quint run specs/memory-auth.qnt --main=authCorrect --invariant=neverLoginOverwritten --max-samples=20000 --max-steps=30 # violated by design (witness)
 */
module memoryAuth {
  /** true: a rotated-out refresh token stays accepted while a concurrent refresh still holds it. */
  const GRACE: bool
  /** true: the hook can lose a refresh reply after the server rotated (it fails without writing). */
  const LOST_REPLY: bool

  pure val PIDS = Set("A", "B")
  pure val MAX_CALLS = 4
  pure val MAX_LOGINS = 2

  /** One token endpoint answer. access and refresh are separate so a mixed value would show. */
  type Token = { grant: int, access: int, refresh: int }
  type Auth = NotLoggedIn | Valid(Token) | Expired(Token)
  type Sess = NoSession | Session(int) | Stale(int)
  /** sess is the session id the call uses (-1: none yet); sent is the refresh token sent (-1: none); counters are per call. */
  type Ctx = { tok: Token, sess: int, sent: int, refreshes: int, reinits: int }
  type Proc = Idle | Calling(Ctx) | Initializing(Ctx) | Refreshing(Ctx) | Writing(Ctx) | Done | Unauthorized | Failed
  type Net = Ok | Transient | Lost

  type World = {
    auth: Auth,
    session: Sess,
    procs: str -> Proc,
    /** what the authorization server ever returned (login or refresh). */
    issued: Set[Token],
    /** refresh tokens not used yet, and rotated-out ones still accepted under GRACE. */
    fresh: Set[int],
    grace: Set[int],
    expired: Set[int],
    /** grants (one per login) Access has not revoked. */
    grants: Set[int],
    logins: int,
    tokens: int,
    sessions: int,
    live: Set[int],
    calls: int,
    /** who opened a browser / registered an OAuth client. */
    browserOpenedBy: Set[str],
    registeredBy: Set[str],
    /** refreshes rejected for a token of the current, unrevoked login. */
    spurious: int,
    graceUses: int,
    adoptions: int,
    reinitsDone: int,
    revokedOuts: int,
    loginOverwrites: int,
  }

  var w: World

  pure val NO_TOKEN: Token = { grant: -1, access: -1, refresh: -1 }

  pure def fileToken(a: Auth): Token = match a { | Valid(t) => t | Expired(t) => t | NotLoggedIn => NO_TOKEN }
  pure def sessionID(s: Sess): int = match s { | Session(i) => i | Stale(i) => i | NoSession => -1 }
  pure def ctxOf(p: Proc): Ctx = match p {
    | Calling(c) => c
    | Initializing(c) => c
    | Refreshing(c) => c
    | Writing(c) => c
    | _ => { tok: NO_TOKEN, sess: -1, sent: -1, refreshes: 0, reinits: 0 }
  }
  pure def isIdle(p: Proc): bool = match p { | Idle => true | _ => false }
  pure def isCalling(p: Proc): bool = match p { | Calling(_) => true | _ => false }
  pure def isInitializing(p: Proc): bool = match p { | Initializing(_) => true | _ => false }
  pure def isRefreshing(p: Proc): bool = match p { | Refreshing(_) => true | _ => false }
  pure def isWriting(p: Proc): bool = match p { | Writing(_) => true | _ => false }
  pure def isOver(p: Proc): bool = match p { | Done => true | Unauthorized => true | Failed => true | _ => false }

  pure def accessOK(st: World, t: Token): bool = st.grants.contains(t.grant) and not(st.expired.contains(t.access))
  pure def refreshOK(st: World, t: Token): bool = st.grants.contains(t.grant) and (st.fresh.contains(t.refresh) or st.grace.contains(t.refresh))

  pure def settle(st: World, pid: str, p: Proc): World = { ...st, procs: st.procs.set(pid, p) }
  /** After a token is in hand: initialize when the call has no session yet, else call. */
  pure def resume(c: Ctx): Proc = if (c.sess < 0) Initializing(c) else Calling(c)

  /** Refresh path: re-read the file; take another process's token, else send the stored refresh token. */
  pure def enterRefresh(st: World, pid: str, c: Ctx): World =
    if (c.refreshes >= 1) settle(st, pid, Unauthorized)
    else match st.auth {
      | NotLoggedIn => settle(st, pid, Unauthorized)
      | Valid(t) =>
          if (t != c.tok) settle({ ...st, adoptions: st.adoptions + 1 }, pid, resume({ ...c, tok: t, refreshes: c.refreshes + 1 }))
          else settle(st, pid, Refreshing({ ...c, tok: t, sent: t.refresh, refreshes: c.refreshes + 1 }))
      | Expired(t) => settle(st, pid, Refreshing({ ...c, tok: t, sent: t.refresh, refreshes: c.refreshes + 1 }))
    }

  action init = all {
    w' = {
      auth: NotLoggedIn,
      session: NoSession,
      procs: PIDS.mapBy(_ => Idle),
      issued: Set(),
      fresh: Set(),
      grace: Set(),
      expired: Set(),
      grants: Set(),
      logins: 0,
      tokens: 0,
      sessions: 0,
      live: Set(),
      calls: 0,
      browserOpenedBy: Set(),
      registeredBy: Set(),
      spurious: 0,
      graceUses: 0,
      adoptions: 0,
      reinitsDone: 0,
      revokedOuts: 0,
      loginOverwrites: 0,
    },
  }

  // --- the hook ---

  /** A hook calls a tool: read portal.json and the session file; an expired token refreshes first. */
  action start = {
    nondet pid = PIDS.oneOf()
    val st = { ...w, calls: w.calls + 1 }
    val c0 = { tok: fileToken(w.auth), sess: sessionID(w.session), sent: -1, refreshes: 0, reinits: 0 }
    all {
      isIdle(w.procs.get(pid)),
      w.calls < MAX_CALLS,
      w' = match w.auth {
        | NotLoggedIn => settle(st, pid, Unauthorized)
        | Valid(t) => settle(st, pid, resume(c0))
        | Expired(_) => enterRefresh(st, pid, c0)
      },
    }
  }

  /** tools/call with Bearer and mcp-session-id: Access checks the token first, then the Portal the session. */
  action callPortal = {
    nondet pid = PIDS.oneOf()
    nondet net = Set(Ok, Transient).oneOf()
    val c = ctxOf(w.procs.get(pid))
    all {
      isCalling(w.procs.get(pid)),
      w' =
        if (net == Transient) settle(w, pid, Failed)
        else if (not(accessOK(w, c.tok))) enterRefresh(w, pid, c)
        else if (w.live.contains(c.sess)) settle(w, pid, Done)
        else if (c.reinits < 1) settle({ ...w, reinitsDone: w.reinitsDone + 1 }, pid, Initializing({ ...c, sess: -1, reinits: c.reinits + 1 }))
        else settle(w, pid, Failed),
    }
  }

  /** initialize + notifications/initialized: a new session id, saved for the next processes. */
  action initialize = {
    nondet pid = PIDS.oneOf()
    nondet net = Set(Ok, Transient).oneOf()
    val c = ctxOf(w.procs.get(pid))
    val id = w.sessions
    all {
      isInitializing(w.procs.get(pid)),
      w' =
        if (net == Transient) settle(w, pid, Failed)
        else if (not(accessOK(w, c.tok))) enterRefresh(w, pid, c)
        else settle({ ...w, sessions: id + 1, live: w.live.union(Set(id)), session: Session(id) }, pid, Calling({ ...c, sess: id })),
    }
  }

  /** The server side of an accepted refresh: r is rotated out (kept in grace under GRACE) and reply is issued. */
  pure def rotate(st: World, r: int, reply: Token): World = {
    ...st,
    tokens: st.tokens + 1,
    issued: st.issued.union(Set(reply)),
    fresh: st.fresh.exclude(Set(r)).union(Set(reply.refresh)),
    grace: if (GRACE and st.fresh.contains(r)) st.grace.union(Set(r)) else st.grace,
    graceUses: if (st.fresh.contains(r)) st.graceUses else st.graceUses + 1,
  }

  /** The token endpoint's answer to the refresh token sent: rotate and hand back a new pair, or reject it. */
  action refreshReply = {
    nondet pid = PIDS.oneOf()
    nondet net = (if (LOST_REPLY) Set(Ok, Transient, Lost) else Set(Ok, Transient)).oneOf()
    val c = ctxOf(w.procs.get(pid))
    val r = c.tok.refresh
    val n = w.tokens
    val reply = { grant: c.tok.grant, access: n, refresh: n }
    val current = c.tok.grant == w.logins and w.grants.contains(c.tok.grant)
    all {
      isRefreshing(w.procs.get(pid)),
      w' =
        if (net == Transient) settle(w, pid, Failed)
        else if (not(refreshOK(w, c.tok)))
          settle({ ...w, spurious: if (current) w.spurious + 1 else w.spurious, revokedOuts: if (current) w.revokedOuts else w.revokedOuts + 1 }, pid, Unauthorized)
        else if (net == Lost) settle(rotate(w, r, reply), pid, Failed)
        else settle(rotate(w, r, reply), pid, Writing({ ...c, tok: reply })),
    }
  }

  /** Write the reply over portal.json (tmp + rename) whatever is there now: the last writer wins. */
  action writeBack = {
    nondet pid = PIDS.oneOf()
    val c = ctxOf(w.procs.get(pid))
    val overwrites = fileToken(w.auth).grant > c.tok.grant
    all {
      isWriting(w.procs.get(pid)),
      w' = settle({ ...w, auth: Valid(c.tok), loginOverwrites: if (overwrites) w.loginOverwrites + 1 else w.loginOverwrites }, pid, resume(c)),
    }
  }

  /** The call is over; the hook may call again. */
  action finish = {
    nondet pid = PIDS.oneOf()
    all { isOver(w.procs.get(pid)), w' = settle(w, pid, Idle) }
  }

  // --- the environment ---

  /** 900 s pass for one access token. */
  action tick = {
    val live = w.issued.map(t => t.access).exclude(w.expired)
    all {
      live.size() > 0,
      {
        nondet a = live.oneOf()
        w' = {
          ...w,
          expired: w.expired.union(Set(a)),
          auth: match w.auth { | Valid(t) => if (t.access == a) Expired(t) else w.auth | _ => w.auth },
        }
      },
    }
  }

  /** The grace of a rotated-out token ends once no process that sent it is still between send and write. */
  action graceEnds = {
    val held = PIDS.filter(p => isRefreshing(w.procs.get(p)) or isWriting(w.procs.get(p))).map(p => ctxOf(w.procs.get(p)).sent)
    val ending = w.grace.exclude(held)
    all {
      ending.size() > 0,
      { nondet r = ending.oneOf() w' = { ...w, grace: w.grace.exclude(Set(r)) } },
    }
  }

  /** The Portal drops a session (idle timeout, deploy). */
  action lapse = all {
    w.live.size() > 0,
    {
      nondet i = w.live.oneOf()
      w' = { ...w, live: w.live.exclude(Set(i)), session: if (w.session == Session(i)) Stale(i) else w.session }
    },
  }

  /** The user runs login.ts login: browser, client registration, code exchange; saved only once tokens arrive. */
  action login = {
    val g = w.logins + 1
    val n = w.tokens
    val tok = { grant: g, access: n, refresh: n }
    all {
      w.logins < MAX_LOGINS,
      w' = {
        ...w,
        logins: g,
        tokens: n + 1,
        grants: w.grants.union(Set(g)),
        fresh: w.fresh.union(Set(n)),
        issued: w.issued.union(Set(tok)),
        auth: Valid(tok),
        session: NoSession,
        browserOpenedBy: w.browserOpenedBy.union(Set("user")),
        registeredBy: w.registeredBy.union(Set("user")),
      },
    }
  }

  /** The user runs login.ts logout: revoke the stored refresh token (its whole grant), then delete the file. */
  action logout = all {
    w.auth != NotLoggedIn,
    w' = { ...w, grants: w.grants.exclude(Set(fileToken(w.auth).grant)), auth: NotLoggedIn, session: NoSession },
  }

  /** Access revokes every grant (Portal sign-out); the file stays. */
  action revoke = all { w.grants.size() > 0, w' = { ...w, grants: Set() } }

  action step = any { start, callPortal, initialize, refreshReply, writeBack, finish, tick, graceEnds, lapse, login, logout, revoke }

  // --- invariants ---
  /** Only the user's login opens a browser or registers a client; no hook action does. */
  val hookNeverLogsIn = w.browserOpenedBy.subseteq(Set("user")) and w.registeredBy.subseteq(Set("user"))
  /** The file holds a pair one login or refresh actually returned (not necessarily the newest one). */
  val storedIsIssued = match w.auth { | NotLoggedIn => true | Valid(t) => w.issued.contains(t) | Expired(t) => w.issued.contains(t) }
  /** One call sends at most one refresh (or takes one re-read token) and initializes again at most once. */
  val boundedRetries = PIDS.forall(p => ctxOf(w.procs.get(p)).refreshes <= 1 and ctxOf(w.procs.get(p)).reinits <= 1)
  /** No refresh is rejected for a token of the current, unrevoked login. */
  val noSpuriousLogout = w.spurious == 0
  val lockFree = hookNeverLogsIn and storedIsIssued and boundedRetries
  val safety = lockFree and noSpuriousLogout

  // --- reachability witnesses (violated by design) ---
  /** A rotated-out refresh token was accepted for a concurrent refresh. */
  val neverGraceUsed = w.graceUses == 0
  /** A refresh took the token another process had written instead of sending one. */
  val neverAdopted = w.adoptions == 0
  val neverReinit = w.reinitsDone == 0
  /** A refresh was rejected after logout or revoke (a legitimate not-logged-in). */
  val neverRevokedOut = w.revokedOuts == 0
  /** A refresh in flight across logout + login wrote the old login's token over the new one. */
  val neverLoginOverwritten = w.loginOverwrites == 0
}

module authCorrect {
  import memoryAuth(GRACE = true, LOST_REPLY = false).*
}

module authNoGrace {
  import memoryAuth(GRACE = false, LOST_REPLY = false).*
}

module authLostReply {
  import memoryAuth(GRACE = true, LOST_REPLY = true).*
}
