import { existsSync, readFileSync } from 'node:fs';
import { delimiter, join } from 'node:path';

import { parseMiseToml, type PreflightFacts } from './preflight.ts';
import { fromThrowable, type Result } from './result.ts';

export type Probe = {
  /** The file's text, or an empty string when it cannot be read. */
  readonly read: (path: string) => string;
  readonly exists: (path: string) => boolean;
  readonly onPATH: (name: string) => boolean;
};

// The variables `cf deploy` has no usable default for; the others in apps/web/src/config/deployment.ts are optional.
export const REQUIRED_VARS = ['BOT2CH_D1_ID', 'BOT2CH_FILES_BUCKET', 'BOT2CH_BODIES_BUCKET', 'BOT2CH_DOMAINS'] as const;

const DEPLOY_ENV_FILE = join('apps', 'web', '.env.deploy');

// A set variable is NAME= followed by something other than nothing, whitespace or an empty pair of quotes.
const isSetIn = (text: string, name: string): boolean => new RegExp(`^\\s*(?:export\\s+)?${name}=[ \\t]*(?!(?:""|'')[ \\t]*$)\\S`, 'm').test(text);

/** A variable counts as set when the environment or apps/web/.env.deploy gives it a non-empty value. */
export const missingVarsOf = (env: Readonly<Record<string, string | undefined>>, deployFile: string): readonly string[] =>
  REQUIRED_VARS.filter((name) => (env[name] ?? '') === '' && !isSetIn(deployFile, name));

export const gatherFacts = (root: string, env: Readonly<Record<string, string | undefined>>, nodeVersion: string, probe: Probe): PreflightFacts => ({
  miseOnPATH: probe.onPATH('mise'),
  node: nodeVersion.replace(/^v/, ''),
  wantedNode: parseMiseToml(probe.read(join(root, 'mise.toml'))).node,
  hasNodeModules: probe.exists(join(root, 'node_modules')),
  missingVars: missingVarsOf(env, probe.read(join(root, DEPLOY_ENV_FILE))),
});

const DEFAULT_PATHEXT = '.COM;.EXE;.BAT;.CMD';

export type LookupEnv = {
  readonly platform: string;
  /** The PATHEXT value; Windows tries each of its extensions after the bare name. */
  readonly pathExt: string | undefined;
};

const namesToTry = (name: string, { platform, pathExt }: LookupEnv): readonly string[] =>
  platform === 'win32' ? [name, ...(pathExt ?? DEFAULT_PATHEXT).split(';').map((ext) => `${name}${ext}`)] : [name];

const unquote = (dir: string): string => dir.replace(/^"(.*)"$/, '$1');

/** Whether a file called name sits in one of the PATH directories; it is looked up, never run. */
export const onPATH = (path: string | undefined, name: string, lookup: LookupEnv): boolean => {
  const names = namesToTry(name, lookup);
  return (path?.split(delimiter) ?? []).map(unquote).some((dir) => dir !== '' && names.some((candidate) => existsSync(join(dir, candidate))));
};

const readText = (path: string): string => {
  const read: Result<string, string> = fromThrowable(() => readFileSync(path, 'utf8'), String);
  return read.ok ? read.value : '';
};

export const createProbe = (env: Readonly<Record<string, string | undefined>>, platform: string = process.platform): Probe => ({
  read: readText,
  exists: existsSync,
  onPATH: (name) => onPATH(env['PATH'], name, { platform, pathExt: env['PATHEXT'] }),
});
