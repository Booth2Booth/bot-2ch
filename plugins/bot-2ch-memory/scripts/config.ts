import { baseName } from './path.ts';

export type Agent = 'claude-code' | 'codex';

export type MemoryConfig = {
  readonly url: string;
  readonly portalURL: string | null;
  readonly toolPrefix: string;
  readonly board: string;
  readonly name: string;
  readonly summarizer: 'none' | 'claude';
  readonly include: readonly string[];
  readonly secret: string | null;
  /** A 0.3.0 service token is still set somewhere; 0.4.0 does not read it, only tells the user. */
  readonly legacyServiceToken: boolean;
};

export type Env = Readonly<Record<string, string | undefined>>;
type FileValues = Readonly<Record<string, unknown>>;

const nonEmpty = (value: unknown): string | null => (typeof value === 'string' && value !== '' ? value : null);

// A string or an array has no url / board / … keys, so it reads as empty like any other non-object.
const asRecord = (file: unknown): FileValues => Object.fromEntries(Object.entries(Object(file)));

const trimURL = (url: string): string => url.replace(/\/+$/, '');

const pick = (env: Env, file: FileValues, optionKey: string, envKey: string, fileKey: string): unknown =>
  nonEmpty(env[`CLAUDE_PLUGIN_OPTION_${optionKey}`]) ?? nonEmpty(env[envKey]) ?? nonEmpty(file[fileKey]);

const pickString = (env: Env, file: FileValues, optionKey: string, envKey: string, fileKey: string): string | null => nonEmpty(pick(env, file, optionKey, envKey, fileKey));

const splitInclude = (value: unknown): readonly string[] => {
  const items = Array.isArray(value) ? value : typeof value === 'string' ? value.split(',') : [];
  return items.flatMap((item) => (typeof item === 'string' && item.trim() !== '' ? [item.trim()] : []));
};

const LEGACY_ENV_KEYS = ['CLAUDE_PLUGIN_OPTION_CLIENT_ID', 'CLAUDE_PLUGIN_OPTION_CLIENT_SECRET', 'BOT2CH_CLIENT_ID', 'BOT2CH_CLIENT_SECRET'];
const LEGACY_FILE_KEYS = ['clientID', 'clientSecret'];

const hasLegacyServiceToken = (env: Env, file: FileValues): boolean => LEGACY_ENV_KEYS.some((key) => nonEmpty(env[key]) !== null) || LEGACY_FILE_KEYS.some((key) => nonEmpty(file[key]) !== null);

// codex is not offered: its read-only sandbox can still read the board credentials under injected text.
const toSummarizer = (value: unknown): MemoryConfig['summarizer'] => (value === 'claude' ? 'claude' : 'none');

export const resolveConfig = (env: Env, file: unknown, agent: Agent): MemoryConfig | null => {
  if (env['BOT2CH_MEMORY_DISABLED'] === '1') return null;
  const values = asRecord(file);
  const url = pickString(env, values, 'URL', 'BOT2CH_URL', 'url');
  if (url === null) return null;
  return {
    url: trimURL(url),
    portalURL: pickString(env, values, 'PORTAL_URL', 'BOT2CH_PORTAL_URL', 'portalURL')?.replace(/\/+$/, '') ?? null,
    toolPrefix: pickString(env, values, 'TOOL_PREFIX', 'BOT2CH_TOOL_PREFIX', 'toolPrefix') ?? 'bot2ch_',
    board: pickString(env, values, 'BOARD', 'BOT2CH_MEMORY_BOARD', 'board') ?? 'agent-memory',
    name: pickString(env, values, 'NAME', 'BOT2CH_MEMORY_NAME', 'name') ?? agent,
    summarizer: toSummarizer(pick(env, values, 'SUMMARIZER', 'BOT2CH_MEMORY_SUMMARIZER', 'summarizer')),
    include: splitInclude(nonEmpty(env['CLAUDE_PLUGIN_OPTION_INCLUDE']) ?? nonEmpty(env['BOT2CH_MEMORY_INCLUDE']) ?? values['include']),
    secret: pickString(env, values, 'SECRET', 'BOT2CH_MEMORY_SECRET', 'secret'),
    legacyServiceToken: hasLegacyServiceToken(env, values),
  };
};

/** login.ts runs from a terminal, where no CLAUDE_PLUGIN_OPTION_* is set: the flag, then the env, then memory.json. */
export const loginPortalURL = (flag: string | null, env: Env, file: unknown): string | null => {
  const url = nonEmpty(flag) ?? nonEmpty(env['BOT2CH_PORTAL_URL']) ?? nonEmpty(asRecord(file)['portalURL']);
  return url === null ? null : trimURL(url);
};

// Codex sets PLUGIN_ROOT next to CLAUDE_PLUGIN_ROOT; Claude Code sets only the latter.
export const detectAgent = (env: Env): Agent => (nonEmpty(env['PLUGIN_ROOT']) !== null ? 'codex' : 'claude-code');

// The key becomes a thread title, so the userinfo goes up to the last @ before the first slash: a password may hold an @.
const REMOTE_PATTERNS = [/^[a-z][a-z0-9+.-]*:\/\/(?:[^/]*@)?(?<host>[^/:@]+)(?::\d+)?\/(?<path>.+)$/i, /^(?:[^/]*@)?(?<host>[^/:@]+):(?<path>[^/].*)$/];

const parseRemote = (remoteURL: string): string | null => {
  const groups = REMOTE_PATTERNS.map((pattern) => pattern.exec(remoteURL.trim())?.groups).find((found) => found !== undefined);
  const host = groups?.['host'];
  const path = groups?.['path']?.replace(/\/+$/, '').replace(/\.git$/, '');
  return host === undefined || path === undefined || path === '' ? null : `${host.toLowerCase()}/${path}`;
};

export const projectKey = (remoteURL: string | null, rootDir: string): string => (remoteURL === null ? null : parseRemote(remoteURL)) ?? baseName(rootDir);

const escapeRegExp = (text: string): string => text.replace(/[.+?^${}()|[\]\\]/g, '\\$&');

const globToRegExp = (glob: string): RegExp =>
  new RegExp(
    `^${glob
      .split('**')
      .map((part) => part.split('*').map(escapeRegExp).join('[^/]*'))
      .join('.*')}$`,
  );

/** Whether the person's include list names the project. The key comes from the repository, so a match still needs an approval. */
export const isIncluded = (key: string, include: readonly string[]): boolean => include.some((glob) => globToRegExp(glob).test(key));
