import type { Result } from './result.ts';

export type FileOptions = { readonly mode?: number };

export type FileStat = { readonly size: number; readonly mtimeMs: number };

/** Every call rejects as node:fs does: with an error whose `code` names the errno (ENOENT, EEXIST, ...). */
export interface PlatformFS {
  readonly read: (path: string) => Promise<Uint8Array>;
  /** Writes the whole file; the parent directory must exist. */
  readonly write: (path: string, data: string | Uint8Array, options?: FileOptions) => Promise<void>;
  readonly append: (path: string, data: string | Uint8Array, options?: FileOptions) => Promise<void>;
  /**
   * One step: the target is replaced, and a missing source rejects. On Windows two renames of one source can both
   * succeed (the later one moves the file the earlier one took), so a rename is no lock: see createExclusive.
   */
  readonly rename: (from: string, to: string) => Promise<void>;
  /**
   * Creates an empty file only when nothing is at the path. Of concurrent creates of one path, from any process,
   * exactly one resolves; the others reject EEXIST. A missing parent rejects ENOENT. Without it, the spool claim is rename alone.
   */
  readonly createExclusive?: (path: string, options?: FileOptions) => Promise<void>;
  /** createExclusive with the text in place from the start: whoever reads the file sees all of it. */
  readonly createWith: (path: string, text: string, options?: FileOptions) => Promise<void>;
  /** Rejects ENOENT when the file is missing. */
  readonly remove: (path: string) => Promise<void>;
  /** A directory and everything in it; a missing one is not an error. */
  readonly removeTree: (path: string) => Promise<void>;
  readonly list: (dir: string) => Promise<readonly string[]>;
  readonly stat: (path: string) => Promise<FileStat>;
  /** The path with every symlink followed; a missing one rejects ENOENT. */
  readonly realPath: (path: string) => Promise<string>;
  /** Creates the directory and its parents; an existing one keeps its mode. */
  readonly mkdir: (path: string, options?: FileOptions) => Promise<void>;
  readonly makeTempDir: (prefix: string) => Promise<string>;
  readonly chmod: (path: string, mode: number) => Promise<void>;
  readonly truncate: (path: string, length: number) => Promise<void>;
  readonly setMtime: (path: string, mtimeMs: number) => Promise<void>;
}

/** The part of RequestInit the plugin sends. redirect is always 'manual': a 3xx never resends a token. */
export type HttpRequest = {
  readonly method: string;
  readonly headers?: Readonly<Record<string, string>>;
  readonly body?: string;
  readonly redirect: 'manual';
  readonly signal?: AbortSignal;
};

/** The part of Response the plugin reads. */
export interface HttpReply {
  readonly status: number;
  /** A 2xx status. */
  readonly ok: boolean;
  readonly headers: { readonly get: (name: string) => string | null };
  readonly text: () => Promise<string>;
  /** fetch's Response has one: an answer dropped unread is cancelled through it. */
  readonly body?: { readonly cancel: () => Promise<void> } | null;
}

/** The global fetch is one. */
export type HttpFetch = (url: string, init: HttpRequest) => Promise<HttpReply>;

/** env replaces the inherited environment; withoutEnv only drops names from it, and addEnv sets names over either. */
export type RunInit = {
  readonly cwd: string;
  readonly timeoutMS: number;
  readonly stdin?: string;
  readonly env?: Readonly<Record<string, string>>;
  readonly withoutEnv?: ReadonlySet<string>;
  readonly addEnv?: Readonly<Record<string, string>>;
};

/** Any exit code is an answer. */
export type RunOutput = { readonly exitCode: number; readonly stdout: string };

/** timeout: killed at the deadline; failed: it did not start, died of a signal, or overflowed the output cap. */
export type RunError = { readonly kind: 'timeout' } | { readonly kind: 'failed'; readonly message: string };

export type RunProcess = (argv: readonly [string, ...string[]], init: RunInit) => Promise<Result<RunOutput, RunError>>;

export type Platform = {
  readonly fs: PlatformFS;
  readonly http: { readonly fetch: HttpFetch };
  readonly process: { readonly run: RunProcess };
  readonly clock: { readonly now: () => number };
  readonly env: { readonly get: (name: string) => string | undefined };
  readonly home: string;
};
