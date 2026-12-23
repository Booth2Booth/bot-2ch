import { joinPath, samePath, within } from './path.ts';
import type { PlatformFS } from './platform.ts';
import { parseEntries, type Entry } from './project-cache.ts';
import { err, fromPromise, fromThrowable, ok, type Result } from './result.ts';
import { fieldOf, toIOError, type IOError } from './values.ts';

/** A project whose turns the person agreed to record: the root and the key it had then. */
export type Approval = { readonly root: string; readonly key: string };

/** A session's folder, and what git says of it. */
export type Place = { readonly cwd: string; readonly root: string; readonly key: string };

/** What the data dir holds (specs/memory-approval.qnt). imported: from the old cache, and not on disk. */
type Loaded =
  | { readonly kind: 'kept'; readonly approvals: readonly Approval[] }
  | { readonly kind: 'imported'; readonly approvals: readonly Approval[] }
  | { readonly kind: 'unreadable'; readonly error: IOError };

const DIR_MODE = 0o700;
const FILE_MODE = 0o600;

const approvalsFileOf = (dataDir: string): string => joinPath(dataDir, 'approvals.json');

/** Where versions before approvals cached git's answers. This one writes its cache elsewhere, so nothing new gets in here. */
const oldCacheOf = (dataDir: string): string => joinPath(dataDir, 'projects.json');

const toApproval = (value: unknown): readonly Approval[] => {
  const root = fieldOf(value, 'root');
  const key = fieldOf(value, 'key');
  return typeof root === 'string' && typeof key === 'string' ? [{ root, key }] : [];
};

const parseApprovals = (text: string): readonly Approval[] => {
  const parsed = fromThrowable(() => JSON.parse(text) as unknown, String);
  const projects = parsed.ok ? fieldOf(parsed.value, 'projects') : null;
  return Array.isArray(projects) ? projects.flatMap(toApproval) : [];
};

const serialize = (approvals: readonly Approval[]): string => JSON.stringify({ v: 1, projects: approvals });

/** The file's text; null when there is none. */
const readText = async (fs: PlatformFS, path: string): Promise<Result<string | null, IOError>> => {
  const read = await fromPromise(fs.read(path), toIOError);
  if (read.ok) return ok(new TextDecoder().decode(read.value));
  return read.error.code === 'ENOENT' ? ok(null) : read;
};

const realPathOf = async (fs: PlatformFS, path: string): Promise<string | null> => {
  const real = await fromPromise(fs.realPath(path), toIOError);
  return real.ok ? real.value : null;
};

const withApproval = (approvals: readonly Approval[], added: Approval): readonly Approval[] => [...approvals.filter((approval) => !samePath(approval.root, added.root)), added];

// Oldest first, so the key read last stands for a root that several folders were cached for.
const importedFrom = async (fs: PlatformFS, entries: readonly Entry[]): Promise<readonly Approval[]> => {
  const marked = entries.filter((entry) => entry.hasMarker).toSorted((a, b) => a.at - b.at);
  return marked.reduce<Promise<readonly Approval[]>>(async (imported, { root, key }) => {
    const approvals = await imported;
    const real = await realPathOf(fs, root);
    return real === null ? approvals : withApproval(approvals, { root: real, key });
  }, Promise.resolve([]));
};

const persistNew = async (fs: PlatformFS, dataDir: string, approvals: readonly Approval[]): Promise<void> => {
  await fs.mkdir(dataDir, { mode: DIR_MODE });
  await fs.createWith(approvalsFileOf(dataDir), serialize(approvals), { mode: FILE_MODE });
};

const readKept = async (fs: PlatformFS, dataDir: string): Promise<Loaded | null> => {
  const text = await readText(fs, approvalsFileOf(dataDir));
  if (!text.ok) return { kind: 'unreadable', error: text.error };
  return text.value === null ? null : { kind: 'kept', approvals: parseApprovals(text.value) };
};

const importOld = async (fs: PlatformFS, dataDir: string): Promise<Loaded> => {
  const old = await readText(fs, oldCacheOf(dataDir));
  if (!old.ok) return { kind: 'unreadable', error: old.error };
  const approvals = await importedFrom(fs, Object.values(parseEntries(old.value ?? '')));
  const created = await fromPromise(persistNew(fs, dataDir, approvals), toIOError);
  // Another hook's import is there, or a person's approval: that file stands.
  if (!created.ok) return (created.error.code === 'EEXIST' ? await readKept(fs, dataDir) : null) ?? { kind: 'imported', approvals };
  await fromPromise(fs.remove(oldCacheOf(dataDir)), toIOError);
  return { kind: 'kept', approvals };
};

/** The import runs only while there is no approvals file: a broken one approves nothing and is not made again. */
const load = async (fs: PlatformFS, dataDir: string): Promise<Loaded> => (await readKept(fs, dataDir)) ?? importOld(fs, dataDir);

/** The real root of the place; null when it is gone, or when the folder is not in it (a repository can name any work tree). */
export const realRootOf = async (fs: PlatformFS, { cwd, root }: Place): Promise<string | null> => {
  const realRoot = await realPathOf(fs, root);
  const realCWD = await realPathOf(fs, cwd);
  if (realRoot === null || realCWD === null) return null;
  return samePath(realRoot, realCWD) || within(realRoot, realCWD) !== null ? realRoot : null;
};

/** Whether the person approved this root under this key. Whatever keeps that from being read is a no. */
export const isApproved = async (fs: PlatformFS, dataDir: string, place: Place): Promise<boolean> => {
  const root = await realRootOf(fs, place);
  if (root === null) return false;
  const loaded = await load(fs, dataDir);
  return loaded.kind === 'kept' && loaded.approvals.some((approval) => samePath(approval.root, root) && approval.key === place.key);
};

const replaceFile = async (fs: PlatformFS, dataDir: string, approvals: readonly Approval[]): Promise<void> => {
  const file = approvalsFileOf(dataDir);
  const temp = `${file}.${crypto.randomUUID()}.tmp`;
  await fs.mkdir(dataDir, { mode: DIR_MODE });
  try {
    await fs.write(temp, serialize(approvals), { mode: FILE_MODE });
    await fs.rename(temp, file);
  } catch (e) {
    await fromPromise(fs.remove(temp), toIOError);
    throw e;
  }
};

/** Adds an approval; root is a real path (realRootOf). Only approve.ts calls this, for a person who said yes. */
export const approve = async (fs: PlatformFS, dataDir: string, approval: Approval): Promise<Result<void, IOError>> => {
  const loaded = await load(fs, dataDir);
  if (loaded.kind === 'unreadable') return err(loaded.error);
  return fromPromise(replaceFile(fs, dataDir, withApproval(loaded.approvals, approval)), toIOError);
};
