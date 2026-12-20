import { randomUUID } from 'node:crypto';
import { join } from 'node:path';

import type { PlatformFS } from './platform.ts';
import type { Project, ProjectError } from './project.ts';
import { fromPromise, fromThrowable, type Result } from './result.ts';
import { fieldOf } from './values.ts';

export type ReadProject = (cwd: string) => Promise<Result<Project, ProjectError>>;

/** How long a git answer serves the hooks of the same cwd. Posting never trusts it: the flush child asks git again. */
export const PROJECT_CACHE_MS = 10 * 60_000;

type Entry = Project & { readonly at: number };
type Entries = Readonly<Record<string, Entry>>;

const DIR_MODE = 0o700;
const FILE_MODE = 0o600;

const cacheFile = (dataDir: string): string => join(dataDir, 'projects.json');

const toEntry = (value: unknown): Entry | null => {
  const at = fieldOf(value, 'at');
  const key = fieldOf(value, 'key');
  const root = fieldOf(value, 'root');
  const hasMarker = fieldOf(value, 'hasMarker');
  return typeof at === 'number' && typeof key === 'string' && typeof root === 'string' && typeof hasMarker === 'boolean' ? { at, key, root, hasMarker } : null;
};

const readEntries = async (fs: PlatformFS, dataDir: string): Promise<Entries> => {
  const read = await fromPromise(fs.read(cacheFile(dataDir)), String);
  const parsed = read.ok ? fromThrowable(() => JSON.parse(new TextDecoder().decode(read.value)) as unknown, String) : null;
  if (parsed?.ok !== true) return {};
  const valid = Object.entries(Object(parsed.value)).flatMap(([cwd, value]) => {
    const entry = toEntry(value);
    return entry === null ? [] : [[cwd, entry] as const];
  });
  return Object.fromEntries(valid);
};

// Renamed over the old file: hooks of parallel tool calls never read half of one.
const persist = async (fs: PlatformFS, dataDir: string, entries: Entries): Promise<void> => {
  const temp = join(dataDir, `.projects-${randomUUID()}.tmp`);
  await fs.mkdir(dataDir, { mode: DIR_MODE });
  await fs.write(temp, JSON.stringify(entries), { mode: FILE_MODE });
  await fs.rename(temp, cacheFile(dataDir));
};

const writeEntries = async (fs: PlatformFS, dataDir: string, entries: Entries): Promise<void> => {
  await fromPromise(persist(fs, dataDir, entries), String);
};

const toProject = ({ key, root, hasMarker }: Entry): Project => ({ key, root, hasMarker });

/** The cwd's project as git told it within maxAgeMS, else as git tells it now (kept for next time when it succeeds). */
export const readProjectCached = async (fs: PlatformFS, dataDir: string, cwd: string, maxAgeMS: number, now: () => number, read: ReadProject): Promise<Result<Project, ProjectError>> => {
  const entries = await readEntries(fs, dataDir);
  const cached = entries[cwd];
  if (cached !== undefined && maxAgeMS > 0 && now() - cached.at <= maxAgeMS) return { ok: true, value: toProject(cached) };
  const project = await read(cwd);
  if (project.ok) await writeEntries(fs, dataDir, { ...entries, [cwd]: { ...project.value, at: now() } });
  return project;
};
