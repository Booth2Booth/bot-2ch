import { randomBytes } from 'node:crypto';
import { parseArgs } from 'node:util';

import { loginPortalURL, type Env } from './config.ts';
import type { CallbackError, CallbackListener, listenForCallback } from './oauth-callback.ts';
import {
  authorizationURL,
  createPKCEPair,
  discover,
  endpointProblem,
  exchangeCode,
  registerClient,
  revokeToken,
  toPortalAuth,
  type Discovery,
  type EndpointProblem,
  type OAuthError,
} from './oauth-flow.ts';
import { authFileOf, isUsableFor, loadPortalAuth, removePortalAuth, savePortalAuth, type PortalAuth } from './oauth-store.ts';
import type { HttpFetch, PlatformFS } from './platform.ts';
import { fromThrowable } from './result.ts';
import { configFileOf, readConfigFile } from './runtime.ts';
import { terminalText } from './terminal-text.ts';

/** print is for the user (stderr); output is the one result line (stdout). Neither ever gets a token, code or verifier. */
export type LoginDeps = {
  readonly fs: PlatformFS;
  readonly env: Env;
  readonly home: string;
  readonly argv: readonly string[];
  readonly fetchFn: HttpFetch;
  readonly now: () => number;
  readonly openBrowser: (url: URL) => void;
  readonly print: (line: string) => void;
  readonly output: (line: string) => void;
  readonly listen: typeof listenForCallback;
};

export type LoginStatus = { readonly portalURL: string; readonly loggedIn: boolean; readonly accessTokenExpiresAt?: string; readonly hasRefreshToken: boolean };

type Command = { readonly name: 'login' | 'status' | 'logout'; readonly portalURLFlag: string | null };

export const LOGIN_TIMEOUT_MS = 5 * 60_000;

const USAGE = '使い方: node login.ts <login|status|logout> [--portal-url <Portal の MCP URL>]';
const NOT_SET = 'portal_url が設定されていません。--portal-url <Portal の MCP URL> を付けるか、BOT2CH_PORTAL_URL か ~/.config/bot-2ch/memory.json の portalURL に書いてください';

const fail = (deps: LoginDeps, message: string): number => {
  deps.print(`bot-2ch-memory: ${message}`);
  return 1;
};

// cmd.exe passes '…' through as part of the value: one surrounding pair is the user's quoting, not the URL.
const unquoted = (value: string): string => (value.length >= 2 && value.startsWith("'") && value.endsWith("'") ? value.slice(1, -1) : value);

const toCommand = (positionals: readonly string[], portalURLFlag: string | undefined): Command | null => {
  const [name, ...rest] = positionals;
  if (rest.length > 0) return null;
  return name === 'login' || name === 'status' || name === 'logout' ? { name, portalURLFlag: portalURLFlag === undefined ? null : unquoted(portalURLFlag) } : null;
};

export const parseCommand = (argv: readonly string[]): Command | null => {
  const parsed = fromThrowable(() => parseArgs({ args: [...argv], options: { 'portal-url': { type: 'string' } }, allowPositionals: true, strict: true }), String);
  return parsed.ok ? toCommand(parsed.value.positionals, parsed.value.values['portal-url']) : null;
};

// A login URL fits in a line; a server's own text gets less.
const MAX_LINE_CHARS = 4096;
const MAX_TOLD_CHARS = 200;

const told = (text: string): string => terminalText(text, MAX_TOLD_CHARS);

const oauthMessage = (error: OAuthError): string => {
  switch (error.kind) {
    case 'network':
      return `Portal か認可サーバーに届きませんでした（${told(error.message)}）`;
    case 'discovery':
      return `Portal の OAuth の設定を読めませんでした（${told(error.message)}）`;
    case 'rejected':
      return `認可サーバーに断られました（${error.status}${error.error === null ? '' : ` ${told(error.error)}`}）`;
  }
};

const callbackMessage = (error: CallbackError): string => {
  switch (error.kind) {
    case 'denied':
      return `ログインが許可されませんでした（${told(error.error)}）`;
    case 'codeMissing':
      return 'ログインの応答に code がありませんでした';
    case 'timeout':
      return '5 分のうちにログインが終わりませんでした';
    case 'listen':
      return `ログインの受け口を開けませんでした（${error.message}）`;
  }
};

const PROBLEM_TEXT: Readonly<Record<EndpointProblem, string>> = { insecure: 'https ではない', otherOrigin: 'issuer と別の origin' };

/** The endpoint comes from remote metadata and goes to the OS opener. */
export const authorizationEndpointProblem = (endpoint: string, issuer: string): string | null => {
  const problem = endpointProblem(endpoint, issuer);
  return problem === null ? null : PROBLEM_TEXT[problem];
};

type Flow = { readonly deps: LoginDeps; readonly portalURL: string; readonly discovery: Discovery; readonly listener: CallbackListener; readonly state: string };

/** Nothing is written until the tokens arrive, so a failed or abandoned login keeps the one before it. */
const finish = async (flow: Flow, clientID: string, verifier: string, code: string): Promise<number> => {
  const { deps, portalURL, discovery: d, listener } = flow;
  const tokens = await exchangeCode(d, { clientID, redirectURI: listener.redirectURI, code, verifier, resource: portalURL }, deps.fetchFn);
  if (!tokens.ok) return fail(deps, oauthMessage(tokens.error));
  const saved = await savePortalAuth(deps.fs, authFileOf(deps.home), toPortalAuth(d, clientID, portalURL, tokens.value, deps.now()));
  if (!saved.ok) return fail(deps, `ログインの結果を保存できませんでした（${saved.error.message}）`);
  deps.output(`ログインしました（${portalURL}）`);
  return 0;
};

const authorize = async (flow: Flow): Promise<number> => {
  const { deps, portalURL, discovery: d, listener, state } = flow;
  const clientID = await registerClient(d.registrationEndpoint, listener.redirectURI, deps.fetchFn);
  if (!clientID.ok) return fail(deps, oauthMessage(clientID.error));
  const pkce = createPKCEPair();
  const url = authorizationURL(d, { clientID: clientID.value, redirectURI: listener.redirectURI, state, challenge: pkce.challenge, resource: portalURL });
  deps.print('ブラウザでログインしてください。開かないときは次の URL を開いてください（5 分待ちます）:');
  deps.print(url.href);
  deps.openBrowser(url);
  const code = await listener.code;
  return code.ok ? finish(flow, clientID.value, pkce.verifier, code.value) : fail(deps, callbackMessage(code.error));
};

const login = async (deps: LoginDeps, portalURL: string): Promise<number> => {
  const d = await discover(portalURL, deps.fetchFn);
  if (!d.ok) return fail(deps, oauthMessage(d.error));
  const problem = authorizationEndpointProblem(d.value.authorizationEndpoint, d.value.issuer);
  if (problem !== null) return fail(deps, `認可サーバーの authorization_endpoint が${problem}ので開きません`);
  const state = randomBytes(32).toString('base64url');
  const listener = await deps.listen(state, LOGIN_TIMEOUT_MS);
  if (!listener.ok) return fail(deps, callbackMessage(listener.error));
  try {
    return await authorize({ deps, portalURL, discovery: d.value, listener: listener.value, state });
  } finally {
    listener.value.close();
  }
};

/** Says whether a login is there and until when, never the values. */
export const statusOf = (portalURL: string, auth: PortalAuth | null): LoginStatus => {
  if (!isUsableFor(auth, portalURL)) return { portalURL, loggedIn: false, hasRefreshToken: false };
  const expiry = auth.expiresAtMS === null ? {} : { accessTokenExpiresAt: new Date(auth.expiresAtMS).toISOString() };
  return { portalURL, loggedIn: true, ...expiry, hasRefreshToken: auth.refreshToken !== null };
};

const status = async (deps: LoginDeps, portalURL: string): Promise<number> => {
  deps.output(JSON.stringify(statusOf(portalURL, await loadPortalAuth(deps.fs, authFileOf(deps.home)))));
  return 0;
};

const revokeRefreshToken = async (deps: LoginDeps, auth: PortalAuth | null): Promise<void> => {
  if (auth === null || auth.revocationEndpoint === null || auth.refreshToken === null) return;
  const revoked = await revokeToken(auth.revocationEndpoint, { clientID: auth.clientID, token: auth.refreshToken }, deps.fetchFn);
  if (!revoked.ok) deps.print(`bot-2ch-memory: refresh token を無効にできませんでした（${oauthMessage(revoked.error)}）。ファイルは消します`);
};

const logout = async (deps: LoginDeps): Promise<number> => {
  const file = authFileOf(deps.home);
  const auth = await loadPortalAuth(deps.fs, file);
  await revokeRefreshToken(deps, auth);
  const removed = await removePortalAuth(deps.fs, file);
  if (!removed.ok) return fail(deps, `ログインのファイルを消せませんでした（${removed.error.message}）`);
  deps.output(auth === null ? 'ログインしていませんでした' : 'ログアウトしました');
  return 0;
};

const withPortalURL = async (deps: LoginDeps, command: Command, act: (deps: LoginDeps, portalURL: string) => Promise<number>): Promise<number> => {
  const portalURL = loginPortalURL(command.portalURLFlag, deps.env, await readConfigFile(deps.fs, configFileOf(deps.home)));
  return portalURL === null ? fail(deps, NOT_SET) : act(deps, portalURL);
};

// Every line for the terminal passes here, whoever wrote the text in it.
const plainPrinting = (deps: LoginDeps): LoginDeps => ({ ...deps, print: (line) => deps.print(terminalText(line, MAX_LINE_CHARS)) });

const run = async (deps: LoginDeps): Promise<number> => {
  const command = parseCommand(deps.argv);
  if (command === null) {
    deps.print(USAGE);
    return 1;
  }
  switch (command.name) {
    case 'login':
      return withPortalURL(deps, command, login);
    case 'status':
      return withPortalURL(deps, command, status);
    case 'logout':
      return logout(deps);
  }
};

/** `login` / `status` / `logout`; the exit code comes back. */
export const runLoginCommand = async (deps: LoginDeps): Promise<number> => run(plainPrinting(deps));
