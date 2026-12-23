import { isApproved } from './approvals.ts';
import { detectAgent, isIncluded, resolveConfig, type Agent, type MemoryConfig } from './config.ts';
import { joinPath } from './path.ts';
import type { PlatformFS } from './platform.ts';
import { readProjectCached } from './project-cache.ts';
import { gitTimeoutOf, readProject, type ProjectIO } from './project.ts';
import { fromPromise, fromThrowable } from './result.ts';

type Env = Readonly<Record<string, string | undefined>>;

export type Gate =
  | { readonly kind: 'off' }
  | { readonly kind: 'notRecorded'; readonly key: string }
  /** The project has its own marker, but the person approved no such project: a marker can come with a folder. */
  | { readonly kind: 'unapproved'; readonly key: string; readonly dataDir: string }
  /** git failed or ran past its deadline: whether the project is recorded is not known. */
  | { readonly kind: 'unknown'; readonly reason: string }
  /** The mod's data dir is not known to be the owner's alone, so nothing is written into it. */
  | { readonly kind: 'insecureDir'; readonly dir: string }
  | { readonly kind: 'recorded'; readonly config: MemoryConfig; readonly agent: Agent; readonly key: string; readonly root: string; readonly dataDir: string };

/** gitTimeoutMS is the deadline when the env sets none; gitCapMS bounds it whatever the env says (the mod's flush budget). */
export type GateOptions = { readonly gitTimeoutMS?: number; readonly gitCapMS?: number };

/** The flush child runs detached, so it can wait out a git slowed by a cold start (issue #38). */
export const FLUSH_GIT_TIMEOUT_MS = 5000;

const RECALL_SOURCES: ReadonlySet<string> = new Set(['startup', 'resume', 'clear', 'compact']);

const OFF: Gate = { kind: 'off' };

const nonEmpty = (value: string | undefined): string | undefined => (value === '' ? undefined : value);

export const configDir = (home: string): string => joinPath(home, '.config', 'bot-2ch');

export const dataDirOf = (env: Env, home: string): string => nonEmpty(env['CLAUDE_PLUGIN_DATA']) ?? nonEmpty(env['PLUGIN_DATA']) ?? joinPath(configDir(home), 'data');

export const configFileOf = (home: string): string => joinPath(configDir(home), 'memory.json');

/** A broken file configures nothing; resolveConfig reads anything that is not an object as {}. */
export const parseConfigFile = (text: string): unknown => {
  const parsed = fromThrowable(() => JSON.parse(text) as unknown, String);
  return parsed.ok ? parsed.value : {};
};

// An agent that sends no source is starting a session all the same.
export const isRecallSource = (source: string | undefined): boolean => source === undefined || RECALL_SOURCES.has(source);

export const readConfigFile = async (fs: PlatformFS, path: string): Promise<unknown> => {
  const read = await fromPromise(fs.read(path), String);
  return read.ok ? parseConfigFile(new TextDecoder().decode(read.value)) : {};
};

/**
 * The same three gates for the hook and the flush child: a board URL, a git answer, and the person's opt-in
 * (the include list, or the project's marker with an approval; the approval is read each time, never cached).
 * With projectMaxAgeMS the git answer may come from the cache (0 asks git and caches); without it git always answers.
 * gitTimeoutMS is the deadline when BOT2CH_MEMORY_GIT_TIMEOUT_MS sets none.
 */
export const loadGate = async (io: ProjectIO, env: Env, home: string, cwd: string, projectMaxAgeMS?: number, options: GateOptions = {}): Promise<Gate> => {
  const agent = detectAgent(env);
  const config = resolveConfig(env, await readConfigFile(io.fs, configFileOf(home)), agent);
  if (config === null) return OFF;
  const read = async (dir: string) => readProject(io, dir, gitTimeoutOf(env, options.gitTimeoutMS));
  const dataDir = dataDirOf(env, home);
  const project = projectMaxAgeMS === undefined ? await read(cwd) : await readProjectCached(io.fs, dataDir, cwd, projectMaxAgeMS, io.now, read);
  if (!project.ok) return { kind: 'unknown', reason: project.error.message };
  const { key, root, hasMarker } = project.value;
  const recorded: Gate = { kind: 'recorded', config, agent, key, root, dataDir };
  if (isIncluded(key, config.include)) return recorded;
  if (!hasMarker) return { kind: 'notRecorded', key };
  return (await isApproved(io.fs, dataDir, { cwd, root, key })) ? recorded : { kind: 'unapproved', key, dataDir };
};
