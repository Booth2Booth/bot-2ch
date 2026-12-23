import { projectKey } from './config.ts';
import type { PlatformFS, RunError, RunOutput, RunProcess } from './platform.ts';
import { err, fromPromise, ok } from './result.ts';
import type { Result } from './result.ts';

export type ProjectError = { readonly kind: 'git'; readonly message: string };

export type Project = { readonly key: string; readonly root: string; readonly hasMarker: boolean };

/**
 * What reading a project needs: git, the marker's existence and the clock its deadline runs on.
 * outside: the directory git starts in, the user's home. Windows looks for `git` there first, so it is never the opened repository.
 */
export type ProjectIO = { readonly run: RunProcess; readonly fs: PlatformFS; readonly now: () => number; readonly outside: string };

/** What git alone needs: the runner, the clock the shared deadline runs on and the directory to start in. */
export type GitIO = Pick<ProjectIO, 'run' | 'now' | 'outside'>;

export type GitOutcome = Result<RunOutput, RunError>;

export type RunGit = (cwd: string, args: readonly string[]) => Promise<GitOutcome>;

const MARKER = '.bot2ch-memory';

const DEFAULT_TIMEOUT_MS = 1500;

const POSITIVE_INTEGER = /^[1-9][0-9]*$/;

/** The git deadline: BOT2CH_MEMORY_GIT_TIMEOUT_MS when it is a positive integer, else the caller's fallback (1.5 s by default). */
export const gitTimeoutOf = (env: Readonly<Record<string, string | undefined>>, fallback: number = DEFAULT_TIMEOUT_MS): number => {
  const raw = env['BOT2CH_MEMORY_GIT_TIMEOUT_MS'] ?? '';
  const value = Number(raw);
  return POSITIVE_INTEGER.test(raw) && Number.isSafeInteger(value) ? value : fallback;
};

// Room left after git for what the hook still writes before its hard stop.
const HOOK_MARGIN_MS = 500;

/** The git deadline cut to the time the hook has left; at or below 0 there is no time for git. */
export const gitBudgetOf = (env: Readonly<Record<string, string | undefined>>, msLeft: number): number => Math.min(gitTimeoutOf(env), msLeft - HOOK_MARGIN_MS);

// An agent launched from a git hook inherits these; git must read the cwd's repository, not the hook's, and read the marker's pathspec as written.
const REPOSITORY_ENV: ReadonlySet<string> = new Set([
  'GIT_DIR',
  'GIT_WORK_TREE',
  'GIT_INDEX_FILE',
  'GIT_COMMON_DIR',
  'GIT_OBJECT_DIRECTORY',
  'GIT_LITERAL_PATHSPECS',
  'GIT_GLOB_PATHSPECS',
  'GIT_NOGLOB_PATHSPECS',
  'GIT_ICASE_PATHSPECS',
]);

// The opened repository's config is not the user's, and git runs commands it names: core.fsmonitor to read the index,
// and a transport's to fetch an object a partial clone lacks. -c wins over that config.
const NO_REPOSITORY_COMMANDS = ['-c', 'core.fsmonitor=false'];

// GIT_ALLOW_PROTOCOL overrides every protocol.* setting. Its one name is random: a repository could define a transport for a fixed or an empty one.
const noTransport = (): Readonly<Record<string, string>> => ({ GIT_ALLOW_PROTOCOL: crypto.randomUUID(), GIT_NO_LAZY_FETCH: '1' });

const NO_OUTSIDE: RunError = { kind: 'failed', message: 'no home directory to run git from' };

// Every call shares the one deadline, so the calls together never outlast it.
export const makeRunGit =
  (io: GitIO, deadline: number): RunGit =>
  async (cwd, args) =>
    io.outside === ''
      ? err(NO_OUTSIDE)
      : io.run(['git', '-C', cwd, ...NO_REPOSITORY_COMMANDS, ...args], { cwd: io.outside, timeoutMS: Math.max(1, deadline - io.now()), withoutEnv: REPOSITORY_ENV, addEnv: noTransport() });

const gitError = (args: readonly string[], error: RunError): ProjectError => ({ kind: 'git', message: error.kind === 'timeout' ? `timed out: git ${args.join(' ')}` : error.message });

// A non-zero exit (not a repo, no origin) is an answer; only a failure to run git is an error.
export const gitOutput = (args: readonly string[], outcome: GitOutcome): Result<string | null, ProjectError> => {
  if (!outcome.ok) return err(gitError(args, outcome.error));
  const stdout = outcome.value.stdout.trim();
  return ok(outcome.value.exitCode === 0 && stdout !== '' ? stdout : null);
};

// The root's own listing, not a stat: on a case-insensitive disk .Bot2ch-Memory answers to the marker's name too.
const hasMarkerFile = async (fs: PlatformFS, root: string): Promise<boolean> => {
  const names = await fromPromise(fs.list(root), String);
  return names.ok && names.value.includes(MARKER);
};

// Only exit 1 means "not tracked"; any other failure must not opt the user in. A tracked file in any case is repository content, not the opt-in.
// --icase-pathspecs, not :(icase) magic: a literal-pathspec setting that slipped through then makes git exit 128 instead of missing the file.
const isUntracked = async (runGit: RunGit, root: string): Promise<Result<boolean, ProjectError>> => {
  const args = ['--icase-pathspecs', 'ls-files', '--error-unmatch', '--', MARKER];
  const outcome = await runGit(root, args);
  return outcome.ok ? ok(outcome.value.exitCode === 1) : err(gitError(args, outcome.error));
};

// Outside git (an unpacked archive, or a repository git refuses to read) nothing says the file is the user's own.
export const hasOwnMarker = async (io: ProjectIO, runGit: RunGit, root: string, inGit: boolean): Promise<Result<boolean, ProjectError>> => {
  if (!inGit || !(await hasMarkerFile(io.fs, root))) return ok(false);
  return isUntracked(runGit, root);
};

const TOP_ARGS = ['rev-parse', '--show-toplevel'];
const ORIGIN_ARGS = ['remote', 'get-url', 'origin'];

export const readProject = async (io: ProjectIO, cwd: string, timeoutMS: number = DEFAULT_TIMEOUT_MS): Promise<Result<Project, ProjectError>> => {
  // git -C exits 128 for a missing directory, as it does outside a repository: only the latter is an answer.
  const there = await fromPromise(io.fs.stat(cwd), String);
  if (!there.ok) return err({ kind: 'git', message: there.error });
  const runGit = makeRunGit(io, io.now() + timeoutMS);
  const top = gitOutput(TOP_ARGS, await runGit(cwd, TOP_ARGS));
  if (!top.ok) return top;
  const root = top.value ?? cwd;
  const remote = gitOutput(ORIGIN_ARGS, await runGit(root, ORIGIN_ARGS));
  if (!remote.ok) return remote;
  const marker = await hasOwnMarker(io, runGit, root, top.value !== null);
  if (!marker.ok) return marker;
  return ok({ key: projectKey(remote.value, root), root, hasMarker: marker.value });
};
