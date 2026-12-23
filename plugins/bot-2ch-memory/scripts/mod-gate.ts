import { isApproved } from './approvals.ts';
import { isIncluded, projectKey, resolveConfig, type Env, type MemoryConfig } from './config.ts';
import { authFileOf } from './oauth-store.ts';
import { dirName } from './path.ts';
import { modDataDir, MOD_ENV_NAMES, type ModHost, type ModPlatform, type VcsCheckout } from './platform-mod.ts';
import { gitTimeoutOf, hasOwnMarker, makeRunGit } from './project.ts';
import { fromPromise } from './result.ts';
import { configFileOf, readConfigFile, type Gate, type GateOptions } from './runtime.ts';

/** The part of `$` the gate reads: the session's checkout and the data dir. */
export type ModGateHost = Pick<ModHost, 'session' | 'vcs'> & { readonly process: Pick<ModHost['process'], 'hookEnv'> };

type Repo = VcsCheckout;

type Recorded = Extract<Gate, { readonly kind: 'recorded' }>;

/** What the repository says before the data dir is looked at. */
type ProjectAnswer = { readonly kind: 'included' | 'marked'; readonly key: string } | Extract<Gate, { readonly kind: 'notRecorded' | 'unknown' }>;

const OFF: Gate = { kind: 'off' };

/** register's options under the names the command hook read them by (CLAUDE_PLUGIN_OPTION_URL, …). */
export const optionsEnv = (options: Readonly<Record<string, unknown>>): Env =>
  Object.fromEntries(Object.entries(options).flatMap(([name, value]) => (typeof value === 'string' ? [[`CLAUDE_PLUGIN_OPTION_${name.toUpperCase()}`, value]] : [])));

const envOf = (platform: ModPlatform, options: Readonly<Record<string, unknown>>): Env => ({
  ...Object.fromEntries(MOD_ENV_NAMES.map((name) => [name, platform.env.get(name)])),
  ...optionsEnv(options),
});

const exists = async (platform: ModPlatform, path: string): Promise<boolean> => (await fromPromise(platform.fs.stat(path), String)).ok;

// The include globs need no git; otherwise one ls-files run tells the user's own marker from a committed one.
const projectAnswer = async (platform: ModPlatform, env: Env, config: MemoryConfig, repo: Repo, options: GateOptions): Promise<ProjectAnswer> => {
  const key = projectKey(repo.remote, repo.root);
  if (isIncluded(key, config.include)) return { kind: 'included', key };
  const io = { run: platform.process.run, fs: platform.fs, now: platform.clock.now, outside: platform.home };
  const marker = await hasOwnMarker(io, makeRunGit(io, io.now() + Math.min(gitTimeoutOf(env, options.gitTimeoutMS), options.gitCapMS ?? Number.POSITIVE_INFINITY)), repo.root, true);
  if (!marker.ok) return { kind: 'unknown', reason: marker.error.message };
  return { kind: marker.value ? 'marked' : 'notRecorded', key };
};

// chmod runs only for a project that is opted in or marked; the auth dir only when login made it, as the mod makes none.
// The approvals are read after the check: in a dir others can write to, anyone could have approved.
const privateGate = async (platform: ModPlatform, recorded: Recorded, isAllowed: () => Promise<boolean>): Promise<Gate> => {
  if (!(await platform.privateDir(recorded.dataDir))) return { kind: 'insecureDir', dir: recorded.dataDir };
  if (!(await isAllowed())) return { kind: 'unapproved', key: recorded.key, dataDir: recorded.dataDir };
  const authDir = dirName(authFileOf(platform.home));
  if (await exists(platform, authDir)) await platform.privateDir(authDir);
  return recorded;
};

/**
 * Whether the mod records the session's project: a board URL, the git checkout the session runs in, the opt-in, and a data dir only the owner can read.
 * A git that cannot answer is unknown, never a no: a flush then leaves the spool for the next turn.
 */
// oxlint-disable-next-line func-style -- validate follows $ past an import only into a function declaration
export async function modGate(host: ModGateHost, platform: ModPlatform, options: Readonly<Record<string, unknown>>, gateOptions: GateOptions = {}): Promise<Gate> {
  const env = envOf(platform, options);
  const config = resolveConfig(env, await readConfigFile(platform.fs, configFileOf(platform.home)), 'claude-code');
  if (config === null) return OFF;
  // $.session.repo() would answer a worktree's main checkout, whose marker is not this worktree's.
  const cwd = await host.session.root();
  const repo = await host.vcs.detect({ path: cwd });
  if (repo?.vcs !== 'git') return OFF;
  const answer = await projectAnswer(platform, env, config, repo, gateOptions);
  if (answer.kind === 'notRecorded' || answer.kind === 'unknown') return answer;
  const dataDir = await modDataDir(host);
  if (dataDir === null) return OFF;
  const isAllowed = async (): Promise<boolean> => answer.kind === 'included' || isApproved(platform.fs, dataDir, { cwd, root: repo.root, key: answer.key });
  return privateGate(platform, { kind: 'recorded', config, agent: 'claude-code', key: answer.key, root: repo.root, dataDir }, isAllowed);
}
