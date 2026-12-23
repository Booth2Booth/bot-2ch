import { execFile, type ChildProcess, type ExecFileException } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { realpathSync } from 'node:fs';
import { appendFile, chmod, link, mkdir, mkdtemp, readdir, readFile, realpath, rename, rm, stat, truncate, unlink, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';

import type { Platform, PlatformFS, RunError, RunInit, RunOutput, RunProcess } from './platform.ts';
import { err, fromThrowable, ok, type Result } from './result.ts';

// link refuses an existing name, and the file it names is written already.
const createWith: PlatformFS['createWith'] = async (path, text, options) => {
  const temp = `${path}.${randomUUID()}.tmp`;
  await writeFile(temp, text, options);
  try {
    await link(temp, path);
  } finally {
    await unlink(temp);
  }
};

export const nodeFS: PlatformFS = {
  read: async (path) => new Uint8Array(await readFile(path)),
  write: async (path, data, options) => writeFile(path, data, options),
  append: async (path, data, options) => appendFile(path, data, options),
  rename: async (from, to) => rename(from, to),
  // 'wx' is O_CREAT | O_EXCL, CREATE_NEW on Windows: atomic against every other create of the path.
  createExclusive: async (path, options) => writeFile(path, '', { ...options, flag: 'wx' }),
  createWith,
  remove: async (path) => unlink(path),
  removeTree: async (path) => rm(path, { recursive: true, force: true }),
  list: async (dir) => readdir(dir),
  stat: async (path) => {
    const info = await stat(path);
    return { size: info.size, mtimeMs: info.mtimeMs };
  },
  realPath: async (path) => realpath(path),
  mkdir: async (path, options) => {
    await mkdir(path, { ...options, recursive: true });
  },
  makeTempDir: async (prefix) => mkdtemp(join(tmpdir(), prefix)),
  chmod: async (path, mode) => chmod(path, mode),
  truncate: async (path, length) => truncate(path, length),
  setMtime: async (path, mtimeMs) => {
    const seconds = mtimeMs / 1000;
    await utimes(path, seconds, seconds);
  },
};

/** The file a path names with every symlink followed (native: an 8.3 short name spelled out); a new file has only a real parent; else the path as written. */
export const nodeRealPath = (path: string): string => {
  const real = fromThrowable(() => realpathSync.native(path), String);
  if (real.ok) return real.value;
  const parent = fromThrowable(() => realpathSync.native(dirname(path)), String);
  return parent.ok ? join(parent.value, basename(path)) : path;
};

const MAX_OUTPUT_BYTES = 1024 * 1024;

const inheritedEnv = (without: ReadonlySet<string>): NodeJS.ProcessEnv => Object.fromEntries(Object.entries(process.env).filter(([name]) => !without.has(name)));

const envOf = (init: RunInit): NodeJS.ProcessEnv => ({ ...(init.env ?? inheritedEnv(init.withoutEnv ?? new Set())), ...init.addEnv });

/** A number is the child's own exit; execFile kills the child only at the deadline (or on killAll); anything else is a failed run. */
const outcomeOf = (error: ExecFileException | null, stdout: string): Result<RunOutput, RunError> => {
  if (error === null) return ok({ exitCode: 0, stdout });
  if (typeof error.code === 'number') return ok({ exitCode: error.code, stdout });
  return error.killed === true ? err({ kind: 'timeout' }) : err({ kind: 'failed', message: error.message });
};

const ignore = (): void => undefined;

export type NodeProcess = { readonly run: RunProcess; readonly killAll: () => void; readonly running: () => number };

/** Keeps a handle on every child it starts, so a hard stop can kill the ones still running. Windows: no console window. */
export const createNodeProcess = (): NodeProcess => {
  let children: readonly ChildProcess[] = [];
  const run: RunProcess = ([cmd, ...args], init) =>
    new Promise((resolve) => {
      const options = { env: envOf(init), cwd: init.cwd, timeout: init.timeoutMS, maxBuffer: MAX_OUTPUT_BYTES, encoding: 'utf8', windowsHide: true } as const;
      const child = execFile(cmd, args, options, (error, stdout) => {
        children = children.filter((running) => running !== child);
        resolve(outcomeOf(error, stdout));
      });
      children = [...children, child];
      child.stdin?.on('error', ignore);
      child.stdin?.end(init.stdin ?? '');
    });
  const killAll = (): void => {
    const killing = children;
    children = [];
    for (const child of killing) child.kill('SIGKILL');
  };
  return { run, killAll, running: () => children.length };
};

export const createNodePlatform = (runner: NodeProcess, home: string): Platform => ({
  fs: nodeFS,
  http: { fetch },
  process: { run: runner.run },
  clock: { now: Date.now },
  env: { get: (name) => process.env[name] },
  home,
});
