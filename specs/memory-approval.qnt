// -*- mode: Bluespec; -*-
/**
 * Which projects the memory plugin records by their marker (plugins/bot-2ch-memory/scripts/approvals.ts).
 *
 * A marker opts a project in only with an approval kept in the plugin's data dir. An approval comes from the person
 * (approve.ts), or from the one import of the cache that versions before approvals wrote (projects.json).
 * The import is done once the approvals file exists, whatever is in it.
 *
 *   SHARES_CACHE  <-> false: this version caches git's answers in a file of its own; true: in the imported one (bug instance)
 *   REIMPORTS     <-> false: a broken approvals file approves nothing; true: it is imported again (bug instance)
 *   file          <-> approvals.json: Absent / Broken / Kept(projects)
 *   legacy        <-> the projects with hasMarker in projects.json
 *   hooks         <-> hooks running at once: Idle / Importing(what it read from projects.json)
 *   readLegacy    <-> loadApprovals finds no file and reads the old cache; publish <-> fs.createWith (one of them wins)
 *   seeMarker     <-> readProjectCached; approve / revoke <-> approve.ts / the person edits the file; breakFile <-> a cut-off write
 *
 * Commands (from the repo root, MISE_EXEC_AUTO_INSTALL=0):
 *   mise exec -- quint typecheck specs/memory-approval.qnt
 *   mise exec -- quint run specs/memory-approval.qnt --main=approvalCorrect --invariant=safety --max-samples 10000 --max-steps 20               # holds
 *   mise exec -- quint run specs/memory-approval.qnt --main=approvalSharesCache --invariant=onlyThePerson --max-samples 10000 --max-steps 20    # violated (bug instance)
 *   mise exec -- quint run specs/memory-approval.qnt --main=approvalReimports --invariant=revokedStays --max-samples 10000 --max-steps 20       # violated (bug instance)
 *   mise exec -- quint run specs/memory-approval.qnt --main=approvalCorrect --invariant=neverImported --max-samples 10000 --max-steps 20        # violated by design (witness)
 */
module memoryApproval {
  const SHARES_CACHE: bool
  const REIMPORTS: bool

  pure val PROJECTS = Set("mine", "other", "opened")
  pure val HOOKS = Set(1, 2)

  type File = Absent | Broken | Kept(Set[str])
  type Hook = Idle | Importing(Set[str])

  var file: File
  var legacy: Set[str]
  var hooks: int -> Hook
  // Recorded before this version, approved by the person since, and taken back by the person.
  var before: Set[str]
  var approved: Set[str]
  var revoked: Set[str]

  // "opened" is a project the person never opted in: only its own content asks for it.
  action init = {
    nondet known = Set("mine", "other").powerset().oneOf()
    all {
      file' = Absent,
      legacy' = known,
      hooks' = HOOKS.mapBy(_ => Idle),
      before' = known,
      approved' = Set(),
      revoked' = Set(),
    }
  }

  pure def keptOf(f: File): Set[str] = match f {
    | Kept(projects) => projects
    | Absent => Set()
    | Broken => Set()
  }

  val isDue = match file {
    | Absent => true
    | Broken => REIMPORTS
    | Kept(_) => false
  }

  action readLegacy(h: int): bool = all {
    hooks.get(h) == Idle,
    isDue,
    hooks' = hooks.set(h, Importing(legacy)),
    file' = file, legacy' = legacy, before' = before, approved' = approved, revoked' = revoked,
  }

  // Creates the file only when there is none; the one that lost reads the winner's file.
  action publish(h: int): bool = match hooks.get(h) {
    | Idle => all { false, file' = file, legacy' = legacy, hooks' = hooks, before' = before, approved' = approved, revoked' = revoked }
    | Importing(read) => all {
        file' = if (isDue) Kept(read) else file,
        legacy' = if (isDue and not(REIMPORTS)) Set() else legacy,
        hooks' = hooks.set(h, Idle),
        before' = before, approved' = approved, revoked' = revoked,
      }
  }

  action seeMarker(p: str): bool = all {
    legacy' = if (SHARES_CACHE) legacy.union(Set(p)) else legacy,
    file' = file, hooks' = hooks, before' = before, approved' = approved, revoked' = revoked,
  }

  // approve.ts imports first, so a file it makes holds the import too.
  action approve(p: str): bool = all {
    p != "opened",
    file' = Kept((if (isDue) legacy else keptOf(file)).union(Set(p))),
    approved' = approved.union(Set(p)),
    revoked' = revoked.exclude(Set(p)),
    legacy' = legacy, hooks' = hooks, before' = before,
  }

  action revoke(p: str): bool = all {
    keptOf(file).contains(p),
    file' = Kept(keptOf(file).exclude(Set(p))),
    revoked' = revoked.union(Set(p)),
    legacy' = legacy, hooks' = hooks, before' = before, approved' = approved,
  }

  action breakFile = all {
    file != Absent,
    file' = Broken,
    legacy' = legacy, hooks' = hooks, before' = before, approved' = approved, revoked' = revoked,
  }

  action step = {
    nondet h = HOOKS.oneOf()
    nondet p = PROJECTS.oneOf()
    any { readLegacy(h), publish(h), seeMarker(p), approve(p), revoke(p), breakFile }
  }

  val onlyThePerson = keptOf(file).subseteq(before.union(approved))
  val revokedStays = keptOf(file).intersect(revoked) == Set()
  val safety = all { onlyThePerson, revokedStays }

  val neverImported = not(approved == Set() and keptOf(file) != Set())
}

module approvalCorrect {
  import memoryApproval(SHARES_CACHE = false, REIMPORTS = false).*
}

module approvalSharesCache {
  import memoryApproval(SHARES_CACHE = true, REIMPORTS = false).*
}

module approvalReimports {
  import memoryApproval(SHARES_CACHE = false, REIMPORTS = true).*
}
