// `pnpm ship` (scripts/ship.ts) runs the gates before git opens its connection, one ship at a time per clone, and
// tells the pre-push hook what it checked.

/** Names the commit the gates ran on and where it left the base: together they fix the diff that was checked. */
export const passReceipt = (head: string, forkPoint: string): string => `${head}:${forkPoint}`;

/** A receipt counts only for the same diff; without a fork point there is nothing it could have been checked against. */
export const alreadyPassed = (receipt: string | undefined, head: string, forkPoint: string): boolean => forkPoint !== '' && receipt === passReceipt(head, forkPoint);

export type ShipTarget = { readonly kind: 'current' } | { readonly kind: 'named'; readonly branch: string } | { readonly kind: 'usage' };

/** A leading `--` comes from pnpm. `origin main` and `origin/main` are habits of git push that would create a branch of that name. */
export const shipTarget = (args: readonly string[]): ShipTarget => {
  const [branch, ...rest] = args[0] === '--' ? args.slice(1) : args;
  if (branch === undefined) return { kind: 'current' };
  if (rest.length > 0 || /^(?:$|-|origin$|origin\/|refs\/)/.test(branch)) return { kind: 'usage' };
  return { kind: 'named', branch };
};

export type ShipFacts = {
  /** The remote branch to push to; empty on a detached HEAD without an argument. */
  readonly target: string;
  readonly dirty: boolean;
  /** HEAD contains the origin/main just fetched. */
  readonly hasMain: boolean;
  /** HEAD contains the remote target branch just fetched, or the remote has none. */
  readonly hasTarget: boolean;
};

/** Why git or the gates would turn this ship away later, so that it stops before the long checks. */
export const shipRefusal = ({ target, dirty, hasMain, hasTarget }: ShipFacts): string | undefined => {
  if (target === '') return 'HEAD is detached, so name the remote branch: pnpm ship <branch>.';
  if (dirty) return 'the gates check the working tree. Commit or set aside the uncommitted changes first.';
  if (!hasMain) return 'origin/main has commits this branch lacks. Run git merge origin/main, then ship again.';
  if (!hasTarget) return `origin/${target} has commits this branch lacks. Take them in, or run git fetch --prune origin if it was deleted there, then ship again.`;
  return undefined;
};

/** The kernel's file lock, which ends with its holder: lockf on macOS, flock on Linux. */
export type LockTool = 'lockf' | 'flock';

/** `-o` keeps flock's lock out of the command's children; lockf never passes it on. */
export const lockCommand = (tool: LockTool, file: string, command: readonly string[]): readonly string[] => [tool, tool === 'lockf' ? '-k' : '-o', file, ...command];

export const tryLockCommand = (tool: LockTool, file: string): readonly string[] => (tool === 'lockf' ? ['lockf', '-s', '-t', '0', '-k', file, 'true'] : ['flock', '-n', file, 'true']);

/** Whether tryLockCommand failed because another ship holds the lock (lockf answers EX_TEMPFAIL), not because of the file. */
export const isBusy = (tool: LockTool, status: number | null): boolean => status === (tool === 'lockf' ? 75 : 1);

export type ProcessEntry = { readonly pid: number; readonly ppid: number; readonly command: string };

/** Reads `ps -Ao pid=,ppid=,command=`. */
export const readProcesses = (output: string): readonly ProcessEntry[] =>
  Array.from(output.matchAll(/^ *(\d+) +(\d+) (.*)/gm), ([, pid, ppid, command]) => ({ pid: Number(pid), ppid: Number(ppid), command: String(command) }));

/** `pid` and its ancestors that belong to this ship. A killed one hands its child to another parent, which shortens the list. */
export const callers = (processes: readonly ProcessEntry[], pid: number): readonly number[] => {
  const entry = processes.find((candidate) => candidate.pid === pid);
  return entry === undefined || !/ship/.test(entry.command) ? [] : [pid, ...callers(processes, entry.ppid)];
};

/** Whether the callers recorded before the wait for the lock are all still above this process. An empty record proves nothing. */
export const isStillCalledBy = (chain: readonly number[], recorded: readonly number[]): boolean => recorded.length > 0 && chain.slice(-recorded.length).join() === recorded.join();
