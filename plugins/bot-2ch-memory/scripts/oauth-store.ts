import { randomUUID } from 'node:crypto';
import { dirname, join } from 'node:path';

import type { PlatformFS } from './platform.ts';
import { err, fromPromise, ok, type Result } from './result.ts';
import { configDir } from './runtime.ts';
import { fieldOf, toIOError } from './values.ts';

export type PortalAuth = {
  readonly resource: string;
  readonly issuer: string;
  readonly tokenEndpoint: string;
  readonly revocationEndpoint: string | null;
  readonly clientID: string;
  readonly accessToken: string;
  readonly refreshToken: string | null;
  readonly expiresAtMS: number | null;
};

/** The message holds the path and the errno code only, never a token. */
export type StoreError = { readonly kind: 'io'; readonly message: string };

export const EXPIRY_MARGIN_MS = 60_000;

const FILE_MODE = 0o600;
const DIR_MODE = 0o700;

export const authFileOf = (home: string): string => join(configDir(home), 'auth', 'portal.json');

const stringField = (value: unknown, key: string): string | null => {
  const field = fieldOf(value, key);
  return typeof field === 'string' ? field : null;
};

/** A field that may be null but not misshapen: undefined means the field is wrong. */
const nullableString = (value: unknown, key: string): string | null | undefined => {
  const field = fieldOf(value, key);
  if (field === null) return null;
  return typeof field === 'string' ? field : undefined;
};

const nullableNumber = (value: unknown, key: string): number | null | undefined => {
  const field = fieldOf(value, key);
  if (field === null) return null;
  return typeof field === 'number' && Number.isFinite(field) ? field : undefined;
};

const toPortalAuth = (value: unknown): PortalAuth | null => {
  const resource = stringField(value, 'resource');
  const issuer = stringField(value, 'issuer');
  const tokenEndpoint = stringField(value, 'tokenEndpoint');
  const clientID = stringField(value, 'clientID');
  const accessToken = stringField(value, 'accessToken');
  const revocationEndpoint = nullableString(value, 'revocationEndpoint');
  const refreshToken = nullableString(value, 'refreshToken');
  const expiresAtMS = nullableNumber(value, 'expiresAtMS');
  if (resource === null || issuer === null || tokenEndpoint === null || clientID === null || accessToken === null) return null;
  if (revocationEndpoint === undefined || refreshToken === undefined || expiresAtMS === undefined) return null;
  return { resource, issuer, tokenEndpoint, revocationEndpoint, clientID, accessToken, refreshToken, expiresAtMS };
};

export const parsePortalAuth = (text: string): PortalAuth | null => {
  try {
    return toPortalAuth(JSON.parse(text) as unknown);
  } catch {
    return null;
  }
};

export const loadPortalAuth = async (fs: PlatformFS, file: string): Promise<PortalAuth | null> => {
  const read = await fromPromise(fs.read(file), toIOError);
  return read.ok ? parsePortalAuth(new TextDecoder().decode(read.value)) : null;
};

const storeError =
  (file: string) =>
  (e: unknown): StoreError => ({ kind: 'io', message: `${file}: ${toIOError(e).code ?? 'unknown'}` });

// A new file renamed over the old one: a reader never sees half a file, and the mode is always the private one.
// mkdir leaves an existing dir alone, so chmod; a failed write or rename must not leave a token copy behind.
const persist = async (fs: PlatformFS, file: string, body: string): Promise<void> => {
  const temp = join(dirname(file), `.portal-${randomUUID()}.tmp`);
  await fs.mkdir(dirname(file), { mode: DIR_MODE });
  await fs.chmod(dirname(file), DIR_MODE);
  try {
    await fs.write(temp, body, { mode: FILE_MODE });
    await fs.rename(temp, file);
  } catch (e) {
    await fromPromise(fs.remove(temp), toIOError);
    throw e;
  }
};

export const savePortalAuth = (fs: PlatformFS, file: string, auth: PortalAuth): Promise<Result<void, StoreError>> => fromPromise(persist(fs, file, JSON.stringify(auth)), storeError(file));

export const removePortalAuth = async (fs: PlatformFS, file: string): Promise<Result<void, StoreError>> => {
  const removed = await fromPromise(fs.remove(file), (e) => e);
  if (removed.ok || toIOError(removed.error).code === 'ENOENT') return ok(undefined);
  return err(storeError(file)(removed.error));
};

export const isUsableFor = (auth: PortalAuth | null, portalURL: string): auth is PortalAuth => auth !== null && auth.resource === portalURL;

export const needsRefresh = (auth: PortalAuth, nowMS: number): boolean => auth.expiresAtMS !== null && auth.expiresAtMS - EXPIRY_MARGIN_MS <= nowMS;
