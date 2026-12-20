import { createHash, randomUUID } from 'node:crypto';

import { fieldOf } from './values.ts';

export const FAKE_PORTAL_URL = 'https://portal.example.com/mcp';
export const FAKE_ISSUER = 'https://example.cloudflareaccess.com';
export const FAKE_WELL_KNOWN_RESOURCE_URL = 'https://portal.example.com/.well-known/oauth-protected-resource/mcp';
export const FAKE_ENDPOINTS = {
  authorization: `${FAKE_ISSUER}/cdn-cgi/access/oauth/authorization`,
  token: `${FAKE_ISSUER}/cdn-cgi/access/oauth/token`,
  registration: `${FAKE_ISSUER}/cdn-cgi/access/oauth/registration`,
  revocation: `${FAKE_ISSUER}/cdn-cgi/access/oauth/revoke`,
} as const;

export type FakeEndpoint = 'portal' | 'resourceMetadata' | 'authorizationServerMetadata' | 'registration' | 'token' | 'revocation';

export type RecordedRequest = {
  readonly endpoint: FakeEndpoint | null;
  readonly url: string;
  readonly method: string;
  readonly headers: Headers;
  readonly body: string;
  readonly redirect: Request['redirect'];
  readonly signal: AbortSignal | null;
};

export type IssuedTokens = { readonly clientID: string; readonly accessToken: string; readonly refreshToken: string; readonly grant: 'authorization_code' | 'refresh_token' | 'seeded' };

/** Runs once, in place of the endpoint's answer; `next` gives the answer the fake would have sent. */
export type FakeIntercept = (request: RecordedRequest, next: () => Promise<Response>) => Promise<Response>;

export type FakeOAuthOptions = {
  /** false leaves resource_metadata out of the 401's WWW-Authenticate. */
  readonly resourceMetadataHeader?: boolean;
  /** Where the protected resource metadata is served (and what the header names). */
  readonly resourceMetadataURL?: string;
  /** The `resource` the metadata claims. */
  readonly resource?: string;
  readonly codeChallengeMethods?: readonly string[];
  readonly registration?: boolean;
  readonly revocation?: boolean;
  readonly expiresIn?: number;
};

export type FakeOAuth = {
  readonly fetchFn: typeof fetch;
  readonly requests: () => readonly RecordedRequest[];
  readonly requestsTo: (endpoint: FakeEndpoint) => readonly RecordedRequest[];
  readonly issued: () => readonly IssuedTokens[];
  readonly revoked: () => readonly string[];
  readonly clients: () => readonly string[];
  /** The user approving in the browser: returns the code the callback would carry. Throws on a malformed URL. */
  readonly approve: (authorizationURL: URL) => string;
  /** A login done before the test: a registered client and a live token pair. */
  readonly seed: () => IssuedTokens;
  readonly intercept: (endpoint: FakeEndpoint, handler: FakeIntercept) => void;
  readonly isLiveAccessToken: (token: string) => boolean;
};

type Settings = Required<FakeOAuthOptions>;

type PendingCode = { readonly code: string; readonly clientID: string; readonly redirectURI: string; readonly challenge: string; readonly resource: string };

const defaults = (options: FakeOAuthOptions): Settings => ({
  resourceMetadataHeader: true,
  resourceMetadataURL: FAKE_WELL_KNOWN_RESOURCE_URL,
  resource: FAKE_PORTAL_URL,
  codeChallengeMethods: ['S256'],
  registration: true,
  revocation: true,
  expiresIn: 900,
  ...options,
});

const json = (status: number, body: unknown): Response => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

const oauthError = (error: string): Response => json(400, { error });

const s256 = (verifier: string): string => createHash('sha256').update(verifier).digest('base64url');

const endpointOf = (settings: Settings, method: string, url: string): FakeEndpoint | null => {
  if (method === 'POST' && url === FAKE_PORTAL_URL) return 'portal';
  if (method === 'GET' && url === settings.resourceMetadataURL) return 'resourceMetadata';
  if (method === 'GET' && url === `${FAKE_ISSUER}/.well-known/oauth-authorization-server`) return 'authorizationServerMetadata';
  if (method !== 'POST') return null;
  const byURL: Readonly<Record<string, FakeEndpoint>> = { [FAKE_ENDPOINTS.registration]: 'registration', [FAKE_ENDPOINTS.token]: 'token', [FAKE_ENDPOINTS.revocation]: 'revocation' };
  return byURL[url] ?? null;
};

const record = async (settings: Settings, input: string | URL | Request, init: RequestInit | undefined): Promise<RecordedRequest> => {
  const request = new Request(input, { ...init, signal: null });
  const body = await request.text();
  return {
    endpoint: endpointOf(settings, request.method, request.url),
    url: request.url,
    method: request.method,
    headers: request.headers,
    body,
    redirect: request.redirect,
    signal: init?.signal ?? null,
  };
};

const portalAnswer = (settings: Settings): Response => {
  const metadata = settings.resourceMetadataHeader ? `, resource_metadata="${settings.resourceMetadataURL}"` : '';
  return new Response(null, { status: 401, headers: { 'www-authenticate': `Bearer realm="OAuth", error="invalid_token"${metadata}` } });
};

const authorizationServerMetadata = (settings: Settings): Response =>
  json(200, {
    issuer: FAKE_ISSUER,
    authorization_endpoint: FAKE_ENDPOINTS.authorization,
    token_endpoint: FAKE_ENDPOINTS.token,
    ...(settings.registration ? { registration_endpoint: FAKE_ENDPOINTS.registration } : {}),
    ...(settings.revocation ? { revocation_endpoint: FAKE_ENDPOINTS.revocation } : {}),
    grant_types_supported: ['authorization_code', 'refresh_token'],
    response_types_supported: ['code'],
    code_challenge_methods_supported: settings.codeChallengeMethods,
  });

const stringParam = (params: URLSearchParams, key: string): string => params.get(key) ?? '';

const parseJSONBody = (body: string): unknown => {
  try {
    return JSON.parse(body) as unknown;
  } catch {
    return null;
  }
};

const redirectURIsOf = (body: string): readonly string[] | null => {
  const uris = fieldOf(parseJSONBody(body), 'redirect_uris');
  return Array.isArray(uris) && uris.every((uri) => typeof uri === 'string') ? uris : null;
};

/** A fake protected resource (the Portal's unauthenticated 401 only) and authorization server, kept in memory. */
// oxlint-disable-next-line max-lines-per-function, max-statements -- one closure holds the fake server's state
export const createFakeOAuth = (options: FakeOAuthOptions = {}): FakeOAuth => {
  const settings = defaults(options);
  let requests: readonly RecordedRequest[] = [];
  let intercepts: readonly { readonly endpoint: FakeEndpoint; readonly handler: FakeIntercept }[] = [];
  let issued: readonly IssuedTokens[] = [];
  let revoked: readonly string[] = [];
  let clients: ReadonlyMap<string, readonly string[]> = new Map();
  let codes: readonly PendingCode[] = [];
  let liveRefresh: ReadonlySet<string> = new Set();
  let liveAccess: ReadonlySet<string> = new Set();

  const issue = (clientID: string, grant: IssuedTokens['grant']): IssuedTokens => {
    const tokens: IssuedTokens = { clientID, accessToken: `access-${randomUUID()}`, refreshToken: `refresh-${randomUUID()}`, grant };
    issued = [...issued, tokens];
    liveRefresh = new Set([...liveRefresh, tokens.refreshToken]);
    liveAccess = new Set([...liveAccess, tokens.accessToken]);
    return tokens;
  };

  const tokenAnswer = (tokens: IssuedTokens): Response =>
    json(200, { access_token: tokens.accessToken, token_type: 'bearer', expires_in: settings.expiresIn, scope: '', resource: settings.resource, refresh_token: tokens.refreshToken });

  const register = (body: string): Response => {
    const redirectURIs = redirectURIsOf(body);
    if (redirectURIs === null) return oauthError('invalid_client_metadata');
    const clientID = `client-${randomUUID()}`;
    clients = new Map([...clients, [clientID, redirectURIs]]);
    return json(201, { client_id: clientID, registration_client_uri: `${FAKE_ENDPOINTS.registration}/${clientID}`, redirect_uris: redirectURIs });
  };

  const exchange = (params: URLSearchParams): Response => {
    const code = codes.find((pending) => pending.code === stringParam(params, 'code'));
    if (code === undefined) return oauthError('invalid_grant');
    codes = codes.filter((pending) => pending !== code);
    const matches =
      code.clientID === params.get('client_id') &&
      code.redirectURI === params.get('redirect_uri') &&
      code.resource === params.get('resource') &&
      code.challenge === s256(stringParam(params, 'code_verifier'));
    return matches ? tokenAnswer(issue(code.clientID, 'authorization_code')) : oauthError('invalid_grant');
  };

  const refresh = (params: URLSearchParams): Response => {
    const refreshToken = stringParam(params, 'refresh_token');
    const owner = issued.find((tokens) => tokens.refreshToken === refreshToken);
    if (owner === undefined || !liveRefresh.has(refreshToken) || owner.clientID !== params.get('client_id') || params.get('resource') !== FAKE_PORTAL_URL) return oauthError('invalid_grant');
    liveRefresh = new Set([...liveRefresh].filter((token) => token !== refreshToken));
    return tokenAnswer(issue(owner.clientID, 'refresh_token'));
  };

  const token = (body: string): Response => {
    const params = new URLSearchParams(body);
    const grant = params.get('grant_type');
    if (grant === 'authorization_code') return exchange(params);
    return grant === 'refresh_token' ? refresh(params) : oauthError('unsupported_grant_type');
  };

  const revoke = (body: string): Response => {
    const value = stringParam(new URLSearchParams(body), 'token');
    revoked = [...revoked, value];
    liveRefresh = new Set([...liveRefresh].filter((live) => live !== value));
    liveAccess = new Set([...liveAccess].filter((live) => live !== value));
    return new Response(null, { status: 200 });
  };

  const answer = (request: RecordedRequest): Response => {
    switch (request.endpoint) {
      case 'portal':
        return portalAnswer(settings);
      case 'resourceMetadata':
        return json(200, { resource: settings.resource, authorization_servers: [FAKE_ISSUER] });
      case 'authorizationServerMetadata':
        return authorizationServerMetadata(settings);
      case 'registration':
        return register(request.body);
      case 'token':
        return token(request.body);
      case 'revocation':
        return revoke(request.body);
      case null:
        return new Response('not found', { status: 404 });
    }
  };

  const takeIntercept = (endpoint: FakeEndpoint | null): FakeIntercept | null => {
    const found = intercepts.find((entry) => entry.endpoint === endpoint);
    if (found === undefined) return null;
    intercepts = intercepts.filter((entry) => entry !== found);
    return found.handler;
  };

  const fetchFn: typeof fetch = async (input, init) => {
    init?.signal?.throwIfAborted();
    const request = await record(settings, input, init);
    requests = [...requests, request];
    const handler = takeIntercept(request.endpoint);
    const response = handler === null ? answer(request) : await handler(request, async () => answer(request));
    init?.signal?.throwIfAborted();
    return response;
  };

  const approve = (authorizationURL: URL): string => {
    const params = authorizationURL.searchParams;
    const clientID = stringParam(params, 'client_id');
    const redirectURI = stringParam(params, 'redirect_uri');
    const valid =
      params.get('response_type') === 'code' && params.get('code_challenge_method') === 'S256' && params.get('resource') === FAKE_PORTAL_URL && (clients.get(clientID) ?? []).includes(redirectURI);
    if (!valid) throw new Error('the fake authorization server refuses this authorization URL');
    const code = `code-${randomUUID()}`;
    codes = [...codes, { code, clientID, redirectURI, challenge: stringParam(params, 'code_challenge'), resource: stringParam(params, 'resource') }];
    return code;
  };

  const seed = (): IssuedTokens => {
    const clientID = `client-${randomUUID()}`;
    clients = new Map([...clients, [clientID, []]]);
    return issue(clientID, 'seeded');
  };

  return {
    fetchFn,
    requests: () => requests,
    requestsTo: (endpoint) => requests.filter((request) => request.endpoint === endpoint),
    issued: () => issued,
    revoked: () => revoked,
    clients: () => [...clients.keys()],
    approve,
    seed,
    intercept: (endpoint, handler) => {
      intercepts = [...intercepts, { endpoint, handler }];
    },
    isLiveAccessToken: (value) => liveAccess.has(value),
  };
};

/** An intercept that never answers until the request's signal aborts, as a stalled server would. */
export const stall: FakeIntercept = (request) =>
  new Promise((_resolve, reject) => {
    request.signal?.addEventListener('abort', () => reject(request.signal?.reason));
  });
