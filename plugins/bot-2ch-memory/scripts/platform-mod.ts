import { dirName } from './path.ts';
import type { FileOptions, HttpFetch, HttpReply, Platform, PlatformFS, RunProcess } from './platform.ts';
import { err, ok } from './result.ts';
import { fieldOf } from './values.ts';

// `claude plugin validate` reads `$` the engine's way: spelled `$.noun.method(...)` at each call, followed past an import
// only into a function declaration. The functions given the host are declarations for that, and never pass a noun on.

/** The part of a mod's `$` this plugin uses, written here: the engine's own types are not visible to the repo's tsgo. */
export interface ModHost {
  readonly fs: {
    readonly read: (path: string, options: { readonly as: 'bytes' }) => Promise<{ readonly base64: string }>;
    readonly write: (path: string, text: string) => Promise<void>;
    readonly rename: (from: string, to: string) => Promise<void>;
    readonly remove: (path: string) => Promise<void>;
    readonly list: (path: string) => Promise<readonly { readonly name: string }[]>;
    /** 2.1.353 tells no mode; a host that does lets private files be written. */
    readonly stat: (path: string) => Promise<{ readonly size: number; readonly mtimeMs: number; readonly mode?: number }>;
  };
  readonly http: {
    readonly fetch: (
      url: string,
      init: { readonly method?: string; readonly headers?: Record<string, string>; readonly body?: string; readonly redirect?: 'manual' },
    ) => Promise<{ readonly status: number; readonly ok: boolean; readonly headers: Record<string, string>; readonly text: string }>;
  };
  readonly process: {
    readonly run: (
      argv: readonly string[],
      init?: { readonly cwd?: string; readonly env?: Record<string, string>; readonly stdin?: string; readonly timeoutMs?: number },
    ) => Promise<{ readonly exitCode: number; readonly stdout: string; readonly stderr: string }>;
    readonly hookEnv: () => Promise<Readonly<Record<string, string | undefined>>>;
  };
  readonly env: { readonly get: (name: string) => Promise<string | undefined> };
}

export type DirPrivacy = 'private' | 'open' | 'unknown';

const WINDOWS_PATH = /^[A-Za-z]:[\\/]/;

const isOwnerOnly = (mode: number): boolean => (mode & 0o077) === 0;

/**
 * Whether only the owner can reach into dir. A Windows path counts as private: POSIX modes do not apply there and the
 * profile directory's ACL keeps it the user's. A missing directory, or a host that tells no mode, is unknown.
 */
// oxlint-disable-next-line func-style -- validate follows $ past an import only into a function declaration
export async function dirPrivacy(host: ModHost, dir: string): Promise<DirPrivacy> {
  if (WINDOWS_PATH.test(dir)) return 'private';
  try {
    const { mode } = await host.fs.stat(dir);
    if (mode === undefined) return 'unknown';
    return isOwnerOnly(mode) ? 'private' : 'open';
  } catch {
    return 'unknown';
  }
}

/** A file Node writes owner-only (0600): identity, the Portal login, the spool. */
const isPrivateFile = (options: FileOptions | undefined): boolean => options?.mode !== undefined && isOwnerOnly(options.mode);

// $.fs.write takes no mode and makes missing directories, so a private file goes only where nobody else can read it.
// oxlint-disable-next-line func-style -- validate follows $ past an import only into a function declaration
async function ensurePrivateDir(host: ModHost, path: string): Promise<void> {
  const dir = dirName(path);
  if ((await dirPrivacy(host, dir)) !== 'private') throw coded(`${dir} is not known to be the owner's alone`, 'EINSECURE');
}

/** What one `$.fs.read` copies at most. */
export const MAX_READ_BYTES = 4 * 1024 * 1024;

/** The variables the config and the git deadline read, and the two a home directory comes from. */
export const MOD_ENV_NAMES = [
  'BOT2CH_MEMORY_DISABLED',
  'BOT2CH_URL',
  'BOT2CH_PORTAL_URL',
  'BOT2CH_TOOL_PREFIX',
  'BOT2CH_MEMORY_BOARD',
  'BOT2CH_MEMORY_NAME',
  'BOT2CH_MEMORY_SUMMARIZER',
  'BOT2CH_MEMORY_INCLUDE',
  'BOT2CH_MEMORY_SECRET',
  'BOT2CH_CLIENT_ID',
  'BOT2CH_CLIENT_SECRET',
  'BOT2CH_MEMORY_GIT_TIMEOUT_MS',
  'HOME',
  'USERPROFILE',
] as const;

type ModEnv = Readonly<Record<(typeof MOD_ENV_NAMES)[number], string | undefined>>;

const ERRNO = /\b(E[A-Z]{2,})\b/;

const coded = (message: string, code: string): Error => Object.assign(new Error(message), { code });

const messageOf = (e: unknown): string => (e instanceof Error ? e.message : String(e));

const hasCode = (e: unknown): boolean => typeof fieldOf(e, 'code') === 'string';

/** The host's HooksError names the errno only in its message; Node's callers read `code`. */
const withCode = (e: unknown): unknown => {
  if (hasCode(e)) return e;
  const code = ERRNO.exec(messageOf(e))?.[1];
  return code === undefined ? e : coded(messageOf(e), code);
};

const mapped = async <T>(call: () => Promise<T>): Promise<T> => {
  try {
    return await call();
  } catch (e) {
    throw withCode(e);
  }
};

const notSupported = async (): Promise<never> => Promise.reject(coded('not available in a mod', 'ENOTSUP'));

const fromBase64 = (base64: string): Uint8Array => Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));

const textOf = (data: string | Uint8Array): string => (typeof data === 'string' ? data : new TextDecoder().decode(data));

const isMissing = (e: unknown): boolean => fieldOf(e, 'code') === 'ENOENT';

// A read the host refuses without an errno is told apart from a broken file by its size.
// oxlint-disable-next-line func-style -- validate follows $ past an import only into a function declaration
async function readBytes(host: ModHost, path: string): Promise<Uint8Array> {
  try {
    return fromBase64((await host.fs.read(path, { as: 'bytes' })).base64);
  } catch (e) {
    const error = withCode(e);
    if (hasCode(error)) throw error;
    const { size } = await mapped(async () => host.fs.stat(path));
    throw size > MAX_READ_BYTES ? coded(messageOf(e), 'EFBIG') : e;
  }
}

// oxlint-disable-next-line func-style -- validate follows $ past an import only into a function declaration
async function readTextOrEmpty(host: ModHost, path: string): Promise<string> {
  try {
    return textOf(await readBytes(host, path));
  } catch (e) {
    if (isMissing(e)) return '';
    throw e;
  }
}

// The earlier append already rejected to its own caller; the next one goes on regardless.
const settle = async (previous: Promise<void> | undefined): Promise<void> => {
  try {
    await previous;
  } catch {
    // Already answered to the append that failed.
  }
};

/** $.fs has no append: each one is a read → write, and those to one path wait for each other. */
// oxlint-disable-next-line func-style -- validate follows $ past an import only into a function declaration
function modAppend(host: ModHost): PlatformFS['append'] {
  let tails: ReadonlyMap<string, Promise<void>> = new Map();
  const appendAfter = async (previous: Promise<void> | undefined, path: string, text: string, options: FileOptions | undefined): Promise<void> => {
    await settle(previous);
    if (isPrivateFile(options)) await ensurePrivateDir(host, path);
    const before = await readTextOrEmpty(host, path);
    await mapped(async () => host.fs.write(path, before + text));
  };
  return async (path, data, options) => {
    const next = appendAfter(tails.get(path), path, textOf(data), options);
    tails = new Map([...tails, [path, next]]);
    return next;
  };
}

// oxlint-disable-next-line func-style -- validate follows $ past an import only into a function declaration
function modFS(host: ModHost): PlatformFS {
  const write = async (path: string, data: string | Uint8Array, options?: FileOptions): Promise<void> => {
    if (isPrivateFile(options)) await ensurePrivateDir(host, path);
    await mapped(async () => host.fs.write(path, textOf(data)));
  };
  // Only the spool is cut or restamped, and it is written owner-only.
  const rewrite = async (path: string, data: Uint8Array): Promise<void> => {
    await ensurePrivateDir(host, path);
    await mapped(async () => host.fs.write(path, textOf(data)));
  };
  return {
    read: async (path) => readBytes(host, path),
    write,
    append: modAppend(host),
    rename: async (from, to) => mapped(async () => host.fs.rename(from, to)),
    remove: async (path) => mapped(async () => host.fs.remove(path)),
    removeTree: notSupported,
    list: async (dir) => (await mapped(async () => host.fs.list(dir))).map((entry) => entry.name),
    stat: async (path) => {
      const info = await mapped(async () => host.fs.stat(path));
      return { size: info.size, mtimeMs: info.mtimeMs };
    },
    mkdir: async () => undefined,
    makeTempDir: notSupported,
    chmod: async () => undefined,
    truncate: async (path, length) => rewrite(path, (await readBytes(host, path)).subarray(0, length)),
    setMtime: async (path) => rewrite(path, await readBytes(host, path)),
  };
}

const toReply = (answer: { readonly status: number; readonly ok: boolean; readonly headers: Readonly<Record<string, string>>; readonly text: string }): HttpReply => ({
  status: answer.status,
  ok: answer.ok,
  headers: { get: (name) => answer.headers[name.toLowerCase()] ?? null },
  text: async () => answer.text,
});

/** The answer, or the signal's reason once it aborts first. */
const untilAborted = async <T>(sent: Promise<T>, signal: AbortSignal): Promise<T> =>
  new Promise((resolve, reject) => {
    signal.addEventListener('abort', () => reject(signal.reason));
    void (async () => {
      try {
        resolve(await sent);
      } catch (e) {
        reject(e);
      }
    })();
  });

/** $.http.fetch takes no signal, so the signal races the answer. `redirect: 'manual'` answers a 3xx as it is and sends nothing on. */
// oxlint-disable-next-line func-style -- validate follows $ past an import only into a function declaration
function modFetch(host: ModHost): HttpFetch {
  return async (url, init) => {
    if (init.signal?.aborted === true) throw init.signal.reason;
    const sent = host.http.fetch(url, {
      method: init.method,
      redirect: init.redirect,
      ...(init.headers === undefined ? {} : { headers: { ...init.headers } }),
      ...(init.body === undefined ? {} : { body: init.body }),
    });
    return toReply(await (init.signal === undefined ? sent : untilAborted(sent, init.signal)));
  };
}

const TIMED_OUT = /timed? ?out/i;

/** $.process.run's env is laid over the host's own, so withoutEnv cannot drop a name there. */
// oxlint-disable-next-line func-style -- validate follows $ past an import only into a function declaration
function modRun(host: ModHost): RunProcess {
  return async (argv, init) => {
    try {
      const answer = await host.process.run(argv, {
        cwd: init.cwd,
        timeoutMs: init.timeoutMS,
        ...(init.stdin === undefined ? {} : { stdin: init.stdin }),
        ...(init.env === undefined ? {} : { env: { ...init.env } }),
      });
      return ok({ exitCode: answer.exitCode, stdout: answer.stdout });
    } catch (e) {
      return TIMED_OUT.test(messageOf(e)) ? err({ kind: 'timeout' }) : err({ kind: 'failed', message: messageOf(e) });
    }
  };
}

// validate refuses a $.env.get whose name is not a literal: one call per name, one after another.
// oxlint-disable-next-line func-style -- validate follows $ past an import only into a function declaration
async function readModEnv(host: ModHost): Promise<ModEnv> {
  return {
    BOT2CH_MEMORY_DISABLED: await host.env.get('BOT2CH_MEMORY_DISABLED'),
    BOT2CH_URL: await host.env.get('BOT2CH_URL'),
    BOT2CH_PORTAL_URL: await host.env.get('BOT2CH_PORTAL_URL'),
    BOT2CH_TOOL_PREFIX: await host.env.get('BOT2CH_TOOL_PREFIX'),
    BOT2CH_MEMORY_BOARD: await host.env.get('BOT2CH_MEMORY_BOARD'),
    BOT2CH_MEMORY_NAME: await host.env.get('BOT2CH_MEMORY_NAME'),
    BOT2CH_MEMORY_SUMMARIZER: await host.env.get('BOT2CH_MEMORY_SUMMARIZER'),
    BOT2CH_MEMORY_INCLUDE: await host.env.get('BOT2CH_MEMORY_INCLUDE'),
    BOT2CH_MEMORY_SECRET: await host.env.get('BOT2CH_MEMORY_SECRET'),
    BOT2CH_CLIENT_ID: await host.env.get('BOT2CH_CLIENT_ID'),
    BOT2CH_CLIENT_SECRET: await host.env.get('BOT2CH_CLIENT_SECRET'),
    BOT2CH_MEMORY_GIT_TIMEOUT_MS: await host.env.get('BOT2CH_MEMORY_GIT_TIMEOUT_MS'),
    HOME: await host.env.get('HOME'),
    USERPROFILE: await host.env.get('USERPROFILE'),
  };
}

const nonEmpty = (value: string | undefined): string | undefined => (value === '' ? undefined : value);

const envGetter =
  (env: ModEnv) =>
  (name: string): string | undefined =>
    Object.hasOwn(env, name) ? Reflect.get(env, name) : undefined;

/** The Platform on a mod's `$`. The env is read once here: the core reads it synchronously. */
// oxlint-disable-next-line func-style -- validate follows $ past an import only into a function declaration
export async function createModPlatform(host: ModHost): Promise<Platform> {
  const env = await readModEnv(host);
  return {
    fs: modFS(host),
    http: { fetch: modFetch(host) },
    process: { run: modRun(host) },
    clock: { now: Date.now },
    env: { get: envGetter(env) },
    home: nonEmpty(env.HOME) ?? nonEmpty(env.USERPROFILE) ?? '',
  };
}

/** The data dir the 0.3.0 command hook used, so its identity and pending spool carry over. Not in `$.env`. */
// oxlint-disable-next-line func-style -- validate follows $ past an import only into a function declaration
export async function modDataDir(host: ModHost): Promise<string | null> {
  return nonEmpty((await host.process.hookEnv())['CLAUDE_PLUGIN_DATA']) ?? null;
}
