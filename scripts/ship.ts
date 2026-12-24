// pnpm ship [branch]: checks HEAD with both gates, then pushes it to origin/<branch> (default: the current branch).
// `git push` opens its connection before the pre-push hook runs, and GitHub may close it during a long check; here
// the checks come first. A second ship from any worktree of this clone waits until the first one has pushed.
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { callers, isBusy, isStillCalledBy, lockCommand, passReceipt, readProcesses, shipRefusal, shipTarget, tryLockCommand, type LockTool } from './lib/ship';

const LOCKED = '--locked';
const STOPPED = 'the command was stopped, so nothing was pushed.';
const GATES = ['scripts/push-gate.ts', 'scripts/pre-push-mutate.ts'];

const git = (...args: readonly string[]): string => execFileSync('git', args, { encoding: 'utf8' }).trim();
const gitSucceeds = (...args: readonly string[]): boolean => spawnSync('git', args, { stdio: 'ignore' }).status === 0;
const stop = (reason: string): number => {
  console.error(`ship: ${reason}`);
  return 1;
};

/** Runs a command on this terminal and answers its exit code (1 when a signal ended it or it did not start). */
const run = ([command = '', ...args]: readonly string[], env: NodeJS.ProcessEnv = process.env): number => spawnSync(command, args, { stdio: 'inherit', env }).status ?? 1;

const installed = (tool: LockTool): boolean => spawnSync('sh', ['-c', `command -v ${tool}`], { stdio: 'ignore' }).status === 0;
const LOCK_TOOLS: readonly LockTool[] = ['lockf', 'flock'];

/** This process and those waiting for it. */
const callerChain = (): readonly number[] => callers(readProcesses(execFileSync('ps', ['-Awwo', 'pid=,ppid=,command='], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })), process.pid);

const shipInTurn = (target: string): number => {
  const self = [process.execPath, ...process.execArgv, fileURLToPath(import.meta.url), LOCKED, target, callerChain().join()];
  const tool = LOCK_TOOLS.find(installed);
  if (tool === undefined) {
    console.warn('ship: neither lockf nor flock is installed, so this does not wait for other ships.');
    return run(self);
  }
  const lock = `${git('rev-parse', '--path-format=absolute', '--git-common-dir')}/ship.lock`;
  const [command = '', ...args] = tryLockCommand(tool, lock);
  if (isBusy(tool, spawnSync(command, args, { stdio: 'inherit' }).status)) console.warn('ship: waiting for the ship from another worktree to finish.');
  return run(lockCommand(tool, lock, self));
};

/** The gates read the pushed refs on stdin as the hook does; an empty one stands for HEAD. */
const passesGate = (script: string): boolean => spawnSync('pnpm', ['exec', 'tsx', script], { input: '', stdio: ['pipe', 'inherit', 'inherit'] }).status === 0;

const contains = (ref: string): boolean => gitSucceeds('merge-base', '--is-ancestor', ref, 'HEAD');
const isDirty = (): boolean => git('status', '--porcelain') !== '';
const currentBranch = (): string => git('branch', '--show-current');
const checkedOut = (): string => `${git('rev-parse', 'HEAD')} ${currentBranch()}`;

const refusalFor = (target: string): string | undefined => {
  const remoteTarget = `refs/remotes/origin/${target}`;
  return shipRefusal({
    target,
    dirty: isDirty(),
    hasMain: contains('refs/remotes/origin/main'),
    hasTarget: !gitSucceeds('rev-parse', '--verify', '--quiet', remoteTarget) || contains(remoteTarget),
  });
};

const shipNow = (target: string, calledBy: readonly number[]): number => {
  // Killing a caller, even while this waited for the lock, must not lead to a push behind its back.
  const isStopped = (): boolean => !isStillCalledBy(callerChain(), calledBy);
  if (isStopped()) return stop(STOPPED);
  if (run(['git', 'fetch', 'origin']) !== 0) return 1;
  const refusal = refusalFor(target);
  if (refusal !== undefined) return stop(refusal);
  const checked = checkedOut();
  const receipt = passReceipt(git('rev-parse', 'HEAD'), git('merge-base', 'refs/remotes/origin/main', 'HEAD'));
  for (const gate of GATES) {
    if (!passesGate(gate)) return 1;
    if (isStopped()) return stop(STOPPED);
  }
  if (checkedOut() !== checked || isDirty()) return stop('the checkout changed while the gates ran, so nothing was pushed. Ship again.');
  const upstream = target === currentBranch() ? ['-u'] : [];
  return run(['git', 'push', ...upstream, 'origin', `HEAD:refs/heads/${target}`], { ...process.env, GATE_PASSED: receipt });
};

/** `--branch` alone also takes `@{-1}`, which it expands. */
const isBranchName = (name: string): boolean => gitSucceeds('check-ref-format', `refs/heads/${name}`) && gitSucceeds('check-ref-format', '--branch', name);

const shipFromCommandLine = (args: readonly string[]): number => {
  const target = shipTarget(args);
  if (target.kind === 'current') return shipInTurn(currentBranch());
  if (target.kind === 'usage' || !isBranchName(target.branch)) return stop('usage: pnpm ship [branch]   (a branch of origin; default: the current one)');
  return shipInTurn(target.branch);
};

const [first, target = '', calledBy = ''] = process.argv.slice(2);
process.exitCode = first === LOCKED ? shipNow(target, calledBy.split(',').filter(Boolean).map(Number)) : shipFromCommandLine(process.argv.slice(2));
