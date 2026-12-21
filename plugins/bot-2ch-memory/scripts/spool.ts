import { isSHA } from './checkout.ts';
import type { Agent } from './config.ts';
import type { SessionMeta } from './digest.ts';
import type { SpoolEvent } from './events.ts';
import { joinPath } from './path.ts';
import type { PlatformFS } from './platform.ts';
import { err, fromPromise, ok, type Result } from './result.ts';
import type { ThreadCache, ThreadRef } from './thread.ts';
import { fieldOf, sha16, toIOError, type IOError } from './values.ts';

export type SpoolError = IOError;

/** bytes is how much of the file the claim read: a writer that opened the spool before the rename can still append past it. */
export type ClaimedBatch = { readonly batchID: string; readonly events: readonly SpoolEvent[]; readonly meta: SessionMeta | null; readonly bytes: number };

/** Where the lines appended after a claim go before its file is deleted or parked: the claiming session's spool. */
export type Rescue = { readonly sessionID: string; readonly bytes: number };

const SAFE_SESSION = /^[A-Za-z0-9_-]{1,64}$/;
const RESERVED_PREFIX = /^(?:pending|flushing)-/;
const STAMP = /-([0-9]+)$/;

const isMissing = (error: SpoolError): boolean => error.code === 'ENOENT';

// The session ID names files and goes into the idempotency key, so anything not filename-safe is hashed.
const sessionToken = (sessionID: string): string => (SAFE_SESSION.test(sessionID) && !RESERVED_PREFIX.test(sessionID) ? sessionID : sha16(sessionID));

export const batchIDOf = (sessionID: string, now: number): string => `${sessionToken(sessionID)}-${now}`;

export const spoolDirOf = (dataDir: string): string => joinPath(dataDir, 'spool');
type Stage = 'session' | 'pending' | 'flushing';

// The data dir is shared by every project, so every spool file carries its project and only that project's flush touches it.
const stagePrefix = (stage: Stage, key: string): string => `${stage}-${sha16(key)}-`;
const stageFile = (dataDir: string, stage: Stage, key: string, id: string): string => joinPath(spoolDirOf(dataDir), `${stagePrefix(stage, key)}${id}.jsonl`);

// Spool lines carry prompt text: only this user may read them.
const DIR_MODE = 0o700;
const FILE_MODE = 0o600;

type MetaLine = { readonly kind: 'meta' } & SessionMeta;

/** mkdir's own failure shows up again as appendFile's, so only the append is checked. */
const appendLine = async (fs: PlatformFS, dataDir: string, sessionID: string, key: string, line: SpoolEvent | MetaLine): Promise<Result<void, SpoolError>> => {
  await fromPromise(fs.mkdir(spoolDirOf(dataDir), { mode: DIR_MODE }), toIOError);
  return fromPromise(fs.append(stageFile(dataDir, 'session', key, sessionToken(sessionID)), `${JSON.stringify(line)}\n`, { mode: FILE_MODE }), toIOError);
};

export const appendEvent = async (fs: PlatformFS, dataDir: string, sessionID: string, key: string, event: SpoolEvent): Promise<Result<void, SpoolError>> =>
  appendLine(fs, dataDir, sessionID, key, event);

export const appendMeta = async (fs: PlatformFS, dataDir: string, key: string, meta: SessionMeta): Promise<Result<void, SpoolError>> =>
  appendLine(fs, dataDir, meta.sessionID, key, { kind: 'meta', ...meta });

type Build = (value: unknown) => SpoolEvent | null;

const withString =
  (key: string, build: (text: string) => SpoolEvent): Build =>
  (value) => {
    const field = fieldOf(value, key);
    return typeof field === 'string' ? build(field) : null;
  };

const toCheckout: Build = (value) => {
  const branch = fieldOf(value, 'branch');
  const sha = fieldOf(value, 'sha');
  return typeof sha === 'string' && isSHA(sha) && (branch === null || typeof branch === 'string') ? { kind: 'checkout', branch, sha } : null;
};

const BUILDERS: Readonly<Record<SpoolEvent['kind'], Build>> = {
  prompt: withString('text', (text) => ({ kind: 'prompt', text })),
  last: withString('text', (text) => ({ kind: 'last', text })),
  edit: withString('path', (path) => ({ kind: 'edit', path })),
  command: withString('command', (command) => ({ kind: 'command', command })),
  tool: withString('name', (name) => ({ kind: 'tool', name })),
  checkout: toCheckout,
};

const KINDS: ReadonlySet<unknown> = new Set(Object.keys(BUILDERS));

const isKind = (kind: unknown): kind is SpoolEvent['kind'] => KINDS.has(kind);

const toEvent = (value: unknown): SpoolEvent | null => {
  const kind = fieldOf(value, 'kind');
  return isKind(kind) ? BUILDERS[kind](value) : null;
};

const AGENTS: ReadonlySet<unknown> = new Set<Agent>(['claude-code', 'codex']);

const isAgent = (value: unknown): value is Agent => AGENTS.has(value);

const toMeta = (value: unknown): SessionMeta | null => {
  const sessionID = fieldOf(value, 'sessionID');
  const agent = fieldOf(value, 'agent');
  const model = fieldOf(value, 'model') ?? null;
  if (fieldOf(value, 'kind') !== 'meta' || typeof sessionID !== 'string' || !isAgent(agent)) return null;
  return model === null || typeof model === 'string' ? { sessionID, agent, model } : null;
};

/** The last line names the session; a line without a model keeps the one an earlier line knew. */
const foldMeta = (acc: SessionMeta | null, next: SessionMeta | null): SessionMeta | null => (next === null ? acc : { ...next, model: next.model ?? acc?.model ?? null });

const parseLine = (line: string): unknown => {
  try {
    return JSON.parse(line);
  } catch {
    return null;
  }
};

const parseSpool = (text: string): Pick<ClaimedBatch, 'events' | 'meta'> => {
  const values = text.split('\n').map(parseLine);
  return { events: values.flatMap((value) => toEvent(value) ?? []), meta: values.map(toMeta).reduce(foldMeta, null) };
};

/** A flush that has held its batch this long has crashed, and a session that has not written for this long is idle. */
export const STALE_FLUSH_MS = 5 * 60_000;

const readBatch = async (fs: PlatformFS, dataDir: string, key: string, batchID: string): Promise<Result<ClaimedBatch, SpoolError>> => {
  const text = await fromPromise(fs.read(stageFile(dataDir, 'flushing', key, batchID)), toIOError);
  if (text.ok) return ok({ batchID, ...parseSpool(new TextDecoder().decode(text.value)), bytes: text.value.length });
  await fromPromise(fs.rename(stageFile(dataDir, 'flushing', key, batchID), stageFile(dataDir, 'pending', key, batchID)), toIOError);
  return text;
};

/** go: rename, then release (a no-op without createExclusive); skip: take nothing from this source; failed: an I/O error. */
type Lock = { readonly kind: 'go'; readonly release: () => Promise<void> } | { readonly kind: 'skip' } | { readonly kind: 'failed'; readonly error: SpoolError };

// Not a .jsonl name, so no stage ever lists a lock as a batch.
const lockOf = (source: string): string => `${source}.lock`;

const SKIP: Lock = { kind: 'skip' };

/**
 * Windows answers EPERM for a lock whose delete is still pending, which clears in moments; an EPERM on a spool older
 * than STALE_FLUSH_MS is a real refusal and fails the claim (#67). EBUSY is kept in case the create meets a sharing violation.
 */
const refusedLock = async (fs: PlatformFS, source: string, error: SpoolError, now: number): Promise<Lock> => {
  if (isMissing(error) || error.code === 'EBUSY') return SKIP;
  if (error.code === 'EPERM' && !isStale(await mtimeOf(fs, source), now)) return SKIP;
  return { kind: 'failed', error };
};

const unlocked = async (): Promise<void> => undefined;

/** A lock is held only for one rename; one older than STALE_FLUSH_MS belongs to a claim that crashed or was suspended, so it is removed and this claim takes nothing. */
const breakIfStale = async (fs: PlatformFS, path: string, now: number): Promise<Lock> => {
  if (isStale(await mtimeOf(fs, path), now)) await fromPromise(fs.remove(path), toIOError);
  return SKIP;
};

/** Creates `<source>.lock`; release removes it. A lock a failed remove leaves behind is broken once stale, so it only delays a claim. */
const takeLock = async (fs: PlatformFS, source: string, now: number): Promise<Lock> => {
  if (fs.createExclusive === undefined) return { kind: 'go', release: unlocked };
  const path = lockOf(source);
  const created = await fromPromise(fs.createExclusive(path, { mode: FILE_MODE }), toIOError);
  if (created.ok)
    return {
      kind: 'go',
      release: async () => {
        await fromPromise(fs.remove(path), toIOError);
      },
    };
  if (created.error.code === 'EEXIST') return breakIfStale(fs, path, now);
  return refusedLock(fs, source, created.error, now);
};

const renameLocked = async (fs: PlatformFS, from: string, target: string, release: () => Promise<void>): Promise<Result<void, SpoolError>> => {
  const renamed = await fromPromise(fs.rename(from, target), toIOError);
  await release();
  return renamed;
};

/**
 * Only the holder of `<source>.lock` renames: on Windows two renames of one source can both succeed (#55), so the
 * rename alone is no lock. A missing source means another flush took it. The mtime then marks when it was claimed.
 */
const claimFile = async (fs: PlatformFS, dataDir: string, key: string, from: string, batchID: string, now: () => number): Promise<Result<ClaimedBatch | null, SpoolError>> => {
  const lock = await takeLock(fs, from, now());
  switch (lock.kind) {
    case 'skip':
      return ok(null);
    case 'failed':
      return err(lock.error);
    case 'go': {
      const target = stageFile(dataDir, 'flushing', key, batchID);
      const renamed = await renameLocked(fs, from, target, lock.release);
      if (!renamed.ok) return isMissing(renamed.error) ? ok(null) : renamed;
      await fromPromise(fs.setMtime(target, now()), toIOError);
      return readBatch(fs, dataDir, key, batchID);
    }
    default: {
      const _exhaustive: never = lock;
      return _exhaustive;
    }
  }
};

const stampOf = (batchID: string): number => {
  const digits = STAMP.exec(batchID)?.[1];
  return digits === undefined ? 0 : Number(digits);
};

/** The session token a batch ID was minted from, without its claim time. */
export const sessionOfBatch = (batchID: string): string => batchID.replace(STAMP, '');

const byStamp = (a: string, b: string): number => stampOf(a) - stampOf(b);

const stageIDs = (names: readonly string[], stage: Stage, key: string): readonly string[] => {
  const pattern = new RegExp(`^${stagePrefix(stage, key)}(.+)\\.jsonl$`);
  return names.flatMap((name) => pattern.exec(name)?.[1] ?? []);
};

const mtimeOf = async (fs: PlatformFS, file: string): Promise<number | null> => {
  const info = await fromPromise(fs.stat(file), toIOError);
  return info.ok ? info.value.mtimeMs : null;
};

const isStale = (mtime: number | null, now: number): mtime is number => mtime !== null && now - mtime > STALE_FLUSH_MS;

/** Parks the batches of crashed flushes (same batch ID) and returns the IDs it parked; rename keeps two reclaimers apart. */
const parkStale = async (fs: PlatformFS, dataDir: string, key: string, batchIDs: readonly string[], now: number): Promise<readonly string[]> => {
  const [first, ...rest] = batchIDs;
  if (first === undefined) return [];
  const from = stageFile(dataDir, 'flushing', key, first);
  const parked = isStale(await mtimeOf(fs, from), now) && (await fromPromise(fs.rename(from, stageFile(dataDir, 'pending', key, first)), toIOError)).ok;
  const others = await parkStale(fs, dataDir, key, rest, now);
  return parked ? [first, ...others] : others;
};

type Idle = { readonly token: string; readonly mtime: number };

const idleSessions = async (fs: PlatformFS, dataDir: string, key: string, tokens: readonly string[], now: number): Promise<readonly Idle[]> => {
  const [first, ...rest] = tokens;
  if (first === undefined) return [];
  const mtime = await mtimeOf(fs, stageFile(dataDir, 'session', key, first));
  const others = await idleSessions(fs, dataDir, key, rest, now);
  return isStale(mtime, now) ? [{ token: first, mtime }, ...others] : others;
};

type Claim = Result<ClaimedBatch | null, SpoolError>;

const orNext = async (claimed: Claim, next: () => Promise<Claim>): Promise<Claim> => (!claimed.ok || claimed.value !== null ? claimed : next());

const claimPending = async (fs: PlatformFS, dataDir: string, key: string, batchIDs: readonly string[], now: () => number): Promise<Claim> => {
  const [first, ...rest] = batchIDs;
  if (first === undefined) return ok(null);
  const claimed = await claimFile(fs, dataDir, key, stageFile(dataDir, 'pending', key, first), first, now);
  return orNext(claimed, () => claimPending(fs, dataDir, key, rest, now));
};

const claimSessions = async (fs: PlatformFS, dataDir: string, key: string, tokens: readonly string[], now: () => number): Promise<Claim> => {
  const [first, ...rest] = tokens;
  if (first === undefined) return ok(null);
  const claimed = await claimFile(fs, dataDir, key, stageFile(dataDir, 'session', key, first), `${first}-${now()}`, now);
  return orNext(claimed, () => claimSessions(fs, dataDir, key, rest, now));
};

const claimCrashed = async (fs: PlatformFS, dataDir: string, key: string, names: readonly string[], now: () => number): Promise<Claim> =>
  claimPending(fs, dataDir, key, [...(await parkStale(fs, dataDir, key, stageIDs(names, 'flushing', key), now()))].sort(byStamp), now);

const claimIdle = async (fs: PlatformFS, dataDir: string, key: string, names: readonly string[], now: () => number): Promise<Claim> => {
  const idle = await idleSessions(fs, dataDir, key, stageIDs(names, 'session', key), now());
  return claimSessions(
    fs,
    dataDir,
    key,
    [...idle].sort((a, b) => a.mtime - b.mtime).map((session) => session.token),
    now,
  );
};

/**
 * In order, this project's: own session spool (new batch ID, so a batch that keeps failing never blocks new turns);
 * oldest parked batch; oldest batch of a crashed flush; oldest spool of an idle session (new batch ID).
 */
export const claim = async (fs: PlatformFS, dataDir: string, sessionID: string, key: string, now: () => number): Promise<Claim> => {
  const own = await claimFile(fs, dataDir, key, stageFile(dataDir, 'session', key, sessionToken(sessionID)), batchIDOf(sessionID, now()), now);
  if (!own.ok || own.value !== null) return own;
  const listed = await fromPromise(fs.list(spoolDirOf(dataDir)), toIOError);
  if (!listed.ok) return isMissing(listed.error) ? ok(null) : listed;
  const names = listed.value;
  const pending = await claimPending(fs, dataDir, key, [...stageIDs(names, 'pending', key)].sort(byStamp), now);
  return orNext(pending, async () => orNext(await claimCrashed(fs, dataDir, key, names, now), async () => claimIdle(fs, dataDir, key, names, now)));
};

/** Appends whatever was written to the batch file after the claim read it to the session spool; true when there was any. */
const rescueTail = async (fs: PlatformFS, dataDir: string, key: string, file: string, rescue: Rescue): Promise<Result<boolean, SpoolError>> => {
  const content = await fromPromise(fs.read(file), toIOError);
  if (!content.ok) return isMissing(content.error) ? ok(false) : content;
  if (content.value.length <= rescue.bytes) return ok(false);
  const saved = await fromPromise(fs.append(stageFile(dataDir, 'session', key, sessionToken(rescue.sessionID)), content.value.subarray(rescue.bytes), { mode: FILE_MODE }), toIOError);
  return saved.ok ? ok(true) : saved;
};

/** Parks exactly the claimed lines under the batch ID, so a re-send under the same key carries what the first send did. */
export const restore = async (fs: PlatformFS, dataDir: string, batchID: string, key: string, rescue: Rescue): Promise<Result<void, SpoolError>> => {
  const file = stageFile(dataDir, 'flushing', key, batchID);
  const rescued = await rescueTail(fs, dataDir, key, file, rescue);
  if (!rescued.ok) return rescued;
  if (rescued.value) {
    const cut = await fromPromise(fs.truncate(file, rescue.bytes), toIOError);
    if (!cut.ok) return cut;
  }
  const renamed = await fromPromise(fs.rename(file, stageFile(dataDir, 'pending', key, batchID)), toIOError);
  return renamed.ok || isMissing(renamed.error) ? ok(undefined) : renamed;
};

export const discard = async (fs: PlatformFS, dataDir: string, batchID: string, key: string, rescue: Rescue): Promise<Result<void, SpoolError>> => {
  const file = stageFile(dataDir, 'flushing', key, batchID);
  const rescued = await rescueTail(fs, dataDir, key, file, rescue);
  if (!rescued.ok) return rescued;
  const removed = await fromPromise(fs.remove(file), toIOError);
  return removed.ok || isMissing(removed.error) ? ok(undefined) : removed;
};

const toEntry = ([key, value]: [string, unknown]): [string, ThreadRef][] => {
  const threadID = fieldOf(value, 'threadID');
  const part = fieldOf(value, 'part');
  return typeof threadID === 'string' && Number.isInteger(part) && Number(part) >= 1 ? [[key, { threadID, part: Number(part) }]] : [];
};

const readThreads = async (fs: PlatformFS, file: string): Promise<ReadonlyMap<string, ThreadRef>> => {
  try {
    const parsed: unknown = JSON.parse(new TextDecoder().decode(await fs.read(file)));
    return new Map(Object.entries(Object(parsed)).flatMap(toEntry));
  } catch {
    return new Map();
  }
};

const writeThreads = async (fs: PlatformFS, dataDir: string, file: string, threads: ReadonlyMap<string, ThreadRef>): Promise<void> => {
  const temp = `${file}.${crypto.randomUUID()}.tmp`;
  await fs.mkdir(dataDir, { mode: DIR_MODE });
  await fs.write(temp, JSON.stringify(Object.fromEntries(threads)));
  await fs.rename(temp, file);
};

/** threads.json maps a project key to its memory thread; it is only a cache, so a failed write is dropped. */
export const createFileThreadCache = (fs: PlatformFS, dataDir: string): ThreadCache => {
  const file = joinPath(dataDir, 'threads.json');
  return {
    get: async (key) => (await readThreads(fs, file)).get(key) ?? null,
    set: async (key, ref) => {
      try {
        await writeThreads(fs, dataDir, file, new Map([...(await readThreads(fs, file)), [key, ref]]));
      } catch {
        // A lost cache entry is found again with list_threads.
      }
    },
    delete: async (key) => {
      try {
        await writeThreads(fs, dataDir, file, new Map([...(await readThreads(fs, file))].filter(([cached]) => cached !== key)));
      } catch {
        // A stale entry fails its next post again and is dropped then.
      }
    },
  };
};
