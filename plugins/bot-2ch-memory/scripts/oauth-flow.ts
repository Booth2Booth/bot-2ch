import { createHash, randomBytes } from 'node:crypto';

import type { PortalAuth } from './oauth-store.ts';
import { err, fromPromise, fromThrowable, ok, type Result } from './result.ts';
import { fieldOf } from './values.ts';

/** Messages hold URLs, statuses and fetch's own error text only: never a request or response body. */
export type OAuthError =
  | { readonly kind: 'network'; readonly message: string }
  | { readonly kind: 'discovery'; readonly message: string }
  | { readonly kind: 'rejected'; readonly status: number; readonly error: string | null };

export type Discovery = {
  readonly issuer: string;
  readonly authorizationEndpoint: string;
  readonly tokenEndpoint: string;
  readonly registrationEndpoint: string;
  readonly revocationEndpoint: string | null;
};

export type TokenSet = { readonly accessToken: string; readonly refreshToken: string | null; readonly expiresIn: number | null };

export const OAUTH_TIMEOUT_MS = 10_000;

const defaultSignal = (): AbortSignal => AbortSignal.timeout(OAUTH_TIMEOUT_MS);

const network = (message: string): OAuthError => ({ kind: 'network', message });
const discovery = (message: string): OAuthError => ({ kind: 'discovery', message });
const toNetworkError = (e: unknown): OAuthError => network(e instanceof Error ? e.message : String(e));

// redirect 'manual': a 307 / 308 would resend the body (a code, verifier or refresh token) to its Location.
const send = (fetchFn: typeof fetch, url: string, init: RequestInit, signal: AbortSignal): Promise<Result<Response, OAuthError>> =>
  fromPromise(fetchFn(url, { ...init, redirect: 'manual', signal }), toNetworkError);

const readJSON = async (response: Response, onBadJSON: () => OAuthError): Promise<Result<unknown, OAuthError>> => {
  const text = await fromPromise(response.text(), toNetworkError);
  if (!text.ok) return text;
  return fromThrowable(() => JSON.parse(text.value) as unknown, onBadJSON);
};

const stringOf = (value: unknown, key: string): string | null => {
  const field = fieldOf(value, key);
  return typeof field === 'string' ? field : null;
};

const getMetadata = async (fetchFn: typeof fetch, url: string, signal: AbortSignal): Promise<Result<unknown, OAuthError>> => {
  const response = await send(fetchFn, url, { method: 'GET', headers: { accept: 'application/json' } }, signal);
  if (!response.ok) return response;
  if (response.value.status !== 200) return err(discovery(`${url} answered ${response.value.status}`));
  return readJSON(response.value, () => discovery(`${url} answered without JSON`));
};

const LOOPBACK_HOSTS: ReadonlySet<string> = new Set(['127.0.0.1', 'localhost', '[::1]']);

const isSecure = (url: URL | null): url is URL => url !== null && (url.protocol === 'https:' || (url.protocol === 'http:' && LOOPBACK_HOSTS.has(url.hostname)));

export type EndpointProblem = 'insecure' | 'otherOrigin';

/** An endpoint from remote metadata: https (http on loopback only) on the issuer's origin. */
export const endpointProblem = (endpoint: string, issuer: string): EndpointProblem | null => {
  const url = URL.parse(endpoint);
  if (!isSecure(url)) return 'insecure';
  return url.origin === URL.parse(issuer)?.origin ? null : 'otherOrigin';
};

const resourceMetadataOf = (header: string | null): string | null => header?.match(/resource_metadata="([^"]+)"/)?.[1] ?? null;

const wellKnownResourceURL = (portalURL: string): string => {
  const url = new URL(portalURL);
  return `${url.origin}/.well-known/oauth-protected-resource${url.pathname === '/' ? '' : url.pathname}`;
};

const probeMetadataURL = async (portalURL: string, fetchFn: typeof fetch, signal: AbortSignal): Promise<Result<string, OAuthError>> => {
  const init = { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' }, body: '{}' };
  const probe = await send(fetchFn, portalURL, init, signal);
  if (!probe.ok) return probe;
  return ok(resourceMetadataOf(probe.value.headers.get('www-authenticate')) ?? wellKnownResourceURL(portalURL));
};

const issuerOf = (metadata: unknown, portalURL: string): Result<string, OAuthError> => {
  if (fieldOf(metadata, 'resource') !== portalURL) return err(discovery(`the protected resource metadata is not for ${portalURL}`));
  const servers = fieldOf(metadata, 'authorization_servers');
  const first: unknown = Array.isArray(servers) ? servers[0] : undefined;
  return typeof first === 'string' ? ok(first.replace(/\/$/, '')) : err(discovery('the protected resource metadata names no authorization server'));
};

const supportsS256 = (metadata: unknown): boolean => {
  const methods = fieldOf(metadata, 'code_challenge_methods_supported');
  return Array.isArray(methods) && methods.includes('S256');
};

// RFC 8414 §3.3: the metadata names the issuer it was asked for.
const isForIssuer = (metadata: unknown, issuer: string): boolean => stringOf(metadata, 'issuer')?.replace(/\/$/, '') === issuer;

const untrustedEndpoint = (issuer: string, key: string, endpoint: string | null): OAuthError | null => {
  const problem = endpoint === null ? null : endpointProblem(endpoint, issuer);
  return problem === null ? null : discovery(`the ${key} of ${issuer} ${problem === 'insecure' ? 'is not https' : 'is on another origin'}`);
};

const toDiscovery = (issuer: string, metadata: unknown): Result<Discovery, OAuthError> => {
  if (!isForIssuer(metadata, issuer)) return err(discovery(`the authorization server metadata is not for ${issuer}`));
  const authorizationEndpoint = stringOf(metadata, 'authorization_endpoint');
  const tokenEndpoint = stringOf(metadata, 'token_endpoint');
  const registrationEndpoint = stringOf(metadata, 'registration_endpoint');
  const revocationEndpoint = stringOf(metadata, 'revocation_endpoint');
  if (authorizationEndpoint === null || tokenEndpoint === null) return err(discovery(`${issuer} names no authorization or token endpoint`));
  if (registrationEndpoint === null) return err(discovery(`${issuer} has no registration endpoint`));
  if (!supportsS256(metadata)) return err(discovery(`${issuer} does not support S256`));
  const untrusted = untrustedEndpoint(issuer, 'token_endpoint', tokenEndpoint) ?? untrustedEndpoint(issuer, 'revocation_endpoint', revocationEndpoint);
  return untrusted === null ? ok({ issuer, authorizationEndpoint, tokenEndpoint, registrationEndpoint, revocationEndpoint }) : err(untrusted);
};

/** The Portal's 401 names its metadata; that names the authorization server, whose metadata names the endpoints. */
export const discover = async (portalURL: string, fetchFn: typeof fetch, signal: AbortSignal = defaultSignal()): Promise<Result<Discovery, OAuthError>> => {
  if (!isSecure(URL.parse(portalURL))) return err(discovery(`${portalURL} is not https`));
  const metadataURL = await probeMetadataURL(portalURL, fetchFn, signal);
  if (!metadataURL.ok) return metadataURL;
  const resource = await getMetadata(fetchFn, metadataURL.value, signal);
  if (!resource.ok) return resource;
  const issuer = issuerOf(resource.value, portalURL);
  if (!issuer.ok) return issuer;
  const server = await getMetadata(fetchFn, `${issuer.value}/.well-known/oauth-authorization-server`, signal);
  return server.ok ? toDiscovery(issuer.value, server.value) : server;
};

const errorCodeOf = async (response: Response): Promise<string | null> => {
  const text = await fromPromise(response.text(), toNetworkError);
  const parsed = text.ok
    ? fromThrowable(
        () => JSON.parse(text.value) as unknown,
        () => null,
      )
    : text;
  return parsed.ok ? stringOf(parsed.value, 'error') : null;
};

/** 400 / 401 is the server refusing the grant or client; anything else (408, 429, 5xx, 3xx) is a failure on the way, so callers keep what they have. */
const failureOf = async (url: string, response: Response): Promise<OAuthError> => {
  if (response.status !== 400 && response.status !== 401) return network(`${url} answered ${response.status}`);
  return { kind: 'rejected', status: response.status, error: await errorCodeOf(response) };
};

const answerOf = async (url: string, response: Result<Response, OAuthError>): Promise<Result<unknown, OAuthError>> => {
  if (!response.ok) return response;
  if (!response.value.ok) return err(await failureOf(url, response.value));
  return readJSON(response.value, () => network(`${url} answered without JSON`));
};

const postForm = (fetchFn: typeof fetch, url: string, form: Readonly<Record<string, string>>, signal: AbortSignal): Promise<Result<Response, OAuthError>> =>
  send(fetchFn, url, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' }, body: new URLSearchParams(form).toString() }, signal);

export const registerClient = async (registrationEndpoint: string, redirectURI: string, fetchFn: typeof fetch, signal: AbortSignal = defaultSignal()): Promise<Result<string, OAuthError>> => {
  const body = { client_name: 'bot-2ch-memory', redirect_uris: [redirectURI], grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'], token_endpoint_auth_method: 'none' };
  const init = { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json' }, body: JSON.stringify(body) };
  const answer = await answerOf(registrationEndpoint, await send(fetchFn, registrationEndpoint, init, signal));
  if (!answer.ok) return answer;
  const clientID = stringOf(answer.value, 'client_id');
  return clientID === null ? err(network(`${registrationEndpoint} answered without a client_id`)) : ok(clientID);
};

export const createPKCEPair = (): { readonly verifier: string; readonly challenge: string } => {
  const verifier = randomBytes(32).toString('base64url');
  return { verifier, challenge: createHash('sha256').update(verifier).digest('base64url') };
};

export const authorizationURL = (d: Discovery, p: { clientID: string; redirectURI: string; state: string; challenge: string; resource: string }): URL => {
  const url = new URL(d.authorizationEndpoint);
  const query = { response_type: 'code', client_id: p.clientID, redirect_uri: p.redirectURI, state: p.state, code_challenge: p.challenge, code_challenge_method: 'S256', resource: p.resource };
  for (const [key, value] of Object.entries(query)) url.searchParams.set(key, value);
  return url;
};

const expiresInOf = (value: unknown): number | null => {
  const field = fieldOf(value, 'expires_in');
  return Number.isFinite(field) ? Number(field) : null;
};

const toTokenSet = (url: string, value: unknown): Result<TokenSet, OAuthError> => {
  const accessToken = stringOf(value, 'access_token');
  if (accessToken === null) return err(network(`${url} answered without an access_token`));
  return ok({ accessToken, refreshToken: stringOf(value, 'refresh_token'), expiresIn: expiresInOf(value) });
};

const requestTokens = async (tokenEndpoint: string, form: Readonly<Record<string, string>>, fetchFn: typeof fetch, signal: AbortSignal): Promise<Result<TokenSet, OAuthError>> => {
  const answer = await answerOf(tokenEndpoint, await postForm(fetchFn, tokenEndpoint, form, signal));
  return answer.ok ? toTokenSet(tokenEndpoint, answer.value) : answer;
};

export const exchangeCode = (
  d: Discovery,
  p: { clientID: string; redirectURI: string; code: string; verifier: string; resource: string },
  fetchFn: typeof fetch,
  signal: AbortSignal = defaultSignal(),
): Promise<Result<TokenSet, OAuthError>> =>
  requestTokens(
    d.tokenEndpoint,
    { grant_type: 'authorization_code', code: p.code, redirect_uri: p.redirectURI, client_id: p.clientID, code_verifier: p.verifier, resource: p.resource },
    fetchFn,
    signal,
  );

export const refreshTokens = (
  tokenEndpoint: string,
  p: { clientID: string; refreshToken: string; resource: string },
  fetchFn: typeof fetch,
  signal: AbortSignal = defaultSignal(),
): Promise<Result<TokenSet, OAuthError>> => requestTokens(tokenEndpoint, { grant_type: 'refresh_token', refresh_token: p.refreshToken, client_id: p.clientID, resource: p.resource }, fetchFn, signal);

export const revokeToken = async (
  revocationEndpoint: string,
  p: { clientID: string; token: string },
  fetchFn: typeof fetch,
  signal: AbortSignal = defaultSignal(),
): Promise<Result<void, OAuthError>> => {
  const response = await postForm(fetchFn, revocationEndpoint, { token: p.token, client_id: p.clientID }, signal);
  if (!response.ok) return response;
  return response.value.ok ? ok(undefined) : err(await failureOf(revocationEndpoint, response.value));
};

export const expiresAtMSOf = (tokens: TokenSet, nowMS: number): number | null => (tokens.expiresIn === null ? null : nowMS + tokens.expiresIn * 1000);

export const toPortalAuth = (d: Discovery, clientID: string, resource: string, tokens: TokenSet, nowMS: number): PortalAuth => ({
  resource,
  issuer: d.issuer,
  tokenEndpoint: d.tokenEndpoint,
  revocationEndpoint: d.revocationEndpoint,
  clientID,
  accessToken: tokens.accessToken,
  refreshToken: tokens.refreshToken,
  expiresAtMS: expiresAtMSOf(tokens, nowMS),
});
