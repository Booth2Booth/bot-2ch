// -*- mode: Bluespec; -*-
/**
 * Which projects the memory plugin records (plugins/bot-2ch-memory/scripts/approvals.ts, runtime.ts, mod-gate.ts).
 *
 * A marker or the include setting opts a project in, and only with an approval kept in the plugin's data dir.
 * An approval comes from the person (approve.ts), or from the one import of the cache that versions before
 * approvals wrote (projects.json).
 * The import is done once the approvals file exists, whatever is in it.
 *
 *   SHARES_CACHE  <-> false: this version caches git's answers in a file of its own; true: in the imported one (bug instance)
 *   REIMPORTS     <-> false: a broken approvals file approves nothing; true: it is imported again (bug instance)
 *   INCLUDE_SKIPS <-> false: a project in include needs an approval as well; true: the glob alone is enough (bug instance)
 *   IMPORTS_SEEN  <-> false: only projects with a marker are imported; true: every folder in projects.json is (bug instance)
 *   included      <-> the projects whose name matches include; seen <-> the projects in projects.json without a marker
 *   marked        <-> the projects with a marker of their own; recorded <-> the gate answers recorded
 *   file          <-> approvals.json: Absent / Broken / Kept(projects)
 *   legacy        <-> the projects with hasMarker in projects.json
 *   hooks         <-> hooks running at once: Idle / Importing(what it read from projects.json)
 *   readLegacy    <-> loadApprovals finds no file and reads the old cache; publish <-> fs.createWith (one of them wins)
 *   seeMarker     <-> a marker is placed and readProjectCached sees it; approve / revoke <-> approve.ts / the person edits the file; breakFile <-> a cut-off write
 *
 * Commands (from the repo root, MISE_EXEC_AUTO_INSTALL=0):
 *   mise exec -- quint typecheck specs/memory-approval.qnt
 *   mise exec -- quint run specs/memory-approval.qnt --main=approvalCorrect --invariant=safety --max-samples 10000 --max-steps 20               # holds
 *   mise exec -- quint run specs/memory-approval.qnt --main=approvalSharesCache --invariant=onlyThePerson --max-samples 10000 --max-steps 20    # violated (bug instance)
 *   mise exec -- quint run specs/memory-approval.qnt --main=approvalReimports --invariant=revokedStays --max-samples 10000 --max-steps 20       # violated (bug instance)
 *   mise exec -- quint run specs/memory-approval.qnt --main=approvalCorrect --invariant=neverImported --max-samples 10000 --max-steps 20        # violated by design (witness)
 *   mise exec -- quint run specs/memory-approval.qnt --main=approvalIncludeSkips --invariant=recordsOnlyApproved --max-samples 10000 --max-steps 20  # violated (bug instance)
 *   mise exec -- quint run specs/memory-approval.qnt --main=approvalImportsSeen --invariant=onlyThePerson --max-samples 10000 --max-steps 20    # violated (bug instance)
 *   mise exec -- quint run specs/memory-approval.qnt --main=approvalCorrect --invariant=neverByInclude --max-samples 10000 --max-steps 20       # violated by design (witness)
 */
module memoryApproval {
  const SHARES_CACHE: bool
  const REIMPORTS: bool
  const INCLUDE_SKIPS: bool
  const IMPORTS_SEEN: bool

  pure val PROJECTS = Set("mine", "other", "opened")
  pure val HOOKS = Set(1, 2)

  type File = Absent | Broken | Kept(Set[str])
  type Hook = Idle | Importing(Set[str])

  var file: File
  var legacy: Set[str]
  var hooks: int -> Hook
  var marked: Set[str]
  // Neither changes: the setting, and what an older version left in its cache.
  var included: Set[str]
  var seen: Set[str]
  // Recorded before this version, approved by the person since, and taken back by the person.
  var before: Set[str]
  var approved: Set[str]
  var revoked: Set[str]

  // "opened" is a project the person never approves: its own content asks for it, by a marker or by its name.
  action init = {
    nondet known = Set("mine", "other").powerset().oneOf()
    nondet named = PROJECTS.powerset().oneOf()
    all {
      file' = Absent,
      legacy' = known,
      marked' = known,
      included' = named,
      seen' = PROJECTS.exclude(known),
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
    hooks' = hooks.set(h, Importing(if (IMPORTS_SEEN) legacy.union(seen) else legacy)),
    file' = file, legacy' = legacy, before' = before, approved' = approved, revoked' = revoked,
    marked' = marked, included' = included, seen' = seen,
  }

  // Creates the file only when there is none; the one that lost reads the winner's file.
  action publish(h: int): bool = match hooks.get(h) {
    | Idle => all {
        false,
        file' = file, legacy' = legacy, hooks' = hooks, before' = before, approved' = approved, revoked' = revoked,
        marked' = marked, included' = included, seen' = seen,
      }
    | Importing(read) => all {
        file' = if (isDue) Kept(read) else file,
        legacy' = if (isDue and not(REIMPORTS)) Set() else legacy,
        hooks' = hooks.set(h, Idle),
        before' = before, approved' = approved, revoked' = revoked,
        marked' = marked, included' = included, seen' = seen,
      }
  }

  action seeMarker(p: str): bool = all {
    legacy' = if (SHARES_CACHE) legacy.union(Set(p)) else legacy,
    marked' = marked.union(Set(p)),
    file' = file, hooks' = hooks, before' = before, approved' = approved, revoked' = revoked,
    included' = included, seen' = seen,
  }

  // approve.ts imports first, so a file it makes holds the import too.
  action approve(p: str): bool = all {
    p != "opened",
    file' = Kept((if (isDue) legacy else keptOf(file)).union(Set(p))),
    approved' = approved.union(Set(p)),
    revoked' = revoked.exclude(Set(p)),
    legacy' = legacy, hooks' = hooks, before' = before,
    marked' = marked, included' = included, seen' = seen,
  }

  action revoke(p: str): bool = all {
    keptOf(file).contains(p),
    file' = Kept(keptOf(file).exclude(Set(p))),
    revoked' = revoked.union(Set(p)),
    legacy' = legacy, hooks' = hooks, before' = before, approved' = approved,
    marked' = marked, included' = included, seen' = seen,
  }

  action breakFile = all {
    file != Absent,
    file' = Broken,
    legacy' = legacy, hooks' = hooks, before' = before, approved' = approved, revoked' = revoked,
    marked' = marked, included' = included, seen' = seen,
  }

  action step = {
    nondet h = HOOKS.oneOf()
    nondet p = PROJECTS.oneOf()
    any { readLegacy(h), publish(h), seeMarker(p), approve(p), revoke(p), breakFile }
  }

  val recorded = marked.union(included).intersect(keptOf(file)).union(if (INCLUDE_SKIPS) included else Set())

  val onlyThePerson = keptOf(file).subseteq(before.union(approved))
  val revokedStays = keptOf(file).intersect(revoked) == Set()
  val recordsOnlyApproved = recorded.subseteq(before.union(approved).exclude(revoked))
  val safety = all { onlyThePerson, revokedStays, recordsOnlyApproved }

  val neverImported = not(approved == Set() and keptOf(file) != Set())
  val neverByInclude = recorded.exclude(marked) == Set()
}

module approvalCorrect {
  import memoryApproval(SHARES_CACHE = false, REIMPORTS = false, INCLUDE_SKIPS = false, IMPORTS_SEEN = false).*
}

module approvalSharesCache {
  import memoryApproval(SHARES_CACHE = true, REIMPORTS = false, INCLUDE_SKIPS = false, IMPORTS_SEEN = false).*
}

module approvalReimports {
  import memoryApproval(SHARES_CACHE = false, REIMPORTS = true, INCLUDE_SKIPS = false, IMPORTS_SEEN = false).*
}

module approvalIncludeSkips {
  import memoryApproval(SHARES_CACHE = false, REIMPORTS = false, INCLUDE_SKIPS = true, IMPORTS_SEEN = false).*
}

module approvalImportsSeen {
  import memoryApproval(SHARES_CACHE = false, REIMPORTS = false, INCLUDE_SKIPS = false, IMPORTS_SEEN = true).*
}
