import { createHash } from 'node:crypto';

import { describe, expect, it } from 'vitest';

import { createFakeOAuth, FAKE_ENDPOINTS, FAKE_ISSUER, FAKE_PORTAL_URL, FAKE_WELL_KNOWN_RESOURCE_URL, stall, type FakeOAuth } from './oauth.fixture.ts';
import { authorizationURL, createPKCEPair, discover, endpointProblem, exchangeCode, refreshTokens, registerClient, revokeToken, toPortalAuth, type Discovery, type TokenSet } from './oauth-flow.ts';

const REDIRECT_URI = 'http://127.0.0.1:43123/callback';

const DISCOVERY: Discovery = {
  issuer: FAKE_ISSUER,
  authorizationEndpoint: FAKE_ENDPOINTS.authorization,
  tokenEndpoint: FAKE_ENDPOINTS.token,
  registrationEndpoint: FAKE_ENDPOINTS.registration,
  revocationEndpoint: FAKE_ENDPOINTS.revocation,
};

const formOf = (body: string): Record<string, string> => Object.fromEntries(new URLSearchParams(body));

const json = (status: number, body: unknown): Response => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

const failing: typeof fetch = async () => {
  throw new TypeError('connect refused');
};

describe('discover', () => {
  it('follows resource_metadata from the 401 to the authorization server metadata', async () => {
    const fake = createFakeOAuth({ resourceMetadataURL: 'https://portal.example.com/custom/metadata' });
    expect(await discover(FAKE_PORTAL_URL, fake.fetchFn)).toEqual({ ok: true, value: DISCOVERY });
    expect(fake.requests().map((request) => [request.method, request.url])).toEqual([
      ['POST', FAKE_PORTAL_URL],
      ['GET', 'https://portal.example.com/custom/metadata'],
      ['GET', `${FAKE_ISSUER}/.well-known/oauth-authorization-server`],
    ]);
  });

  it('probes the Portal without credentials', async () => {
    const fake = createFakeOAuth();
    await discover(FAKE_PORTAL_URL, fake.fetchFn);
    const [probe] = fake.requestsTo('portal');
    expect(probe?.headers.has('authorization')).toBe(false);
    expect(probe?.headers.get('content-type')).toBe('application/json');
    expect(probe?.headers.get('accept')).toBe('application/json, text/event-stream');
    expect(probe?.body).toBe('{}');
  });

  it('asks for JSON metadata with GET', async () => {
    const fake = createFakeOAuth();
    await discover(FAKE_PORTAL_URL, fake.fetchFn);
    const metadata = [...fake.requestsTo('resourceMetadata'), ...fake.requestsTo('authorizationServerMetadata')];
    expect(metadata.map((request) => [request.method, request.headers.get('accept')])).toEqual([
      ['GET', 'application/json'],
      ['GET', 'application/json'],
    ]);
  });

  it('falls back to the well-known path when the 401 has no WWW-Authenticate', async () => {
    const fake = createFakeOAuth();
    fake.intercept('portal', async () => new Response(null, { status: 401 }));
    expect(await discover(FAKE_PORTAL_URL, fake.fetchFn)).toEqual({ ok: true, value: DISCOVERY });
  });

  it('drops the path for a Portal at the root of its origin', async () => {
    let urls: readonly string[] = [];
    const fetchFn: typeof fetch = async (input) => {
      urls = [...urls, input instanceof Request ? input.url : input.toString()];
      return new Response(null, { status: 401 });
    };
    await discover('https://portal.example.com/', fetchFn);
    expect(urls).toEqual(['https://portal.example.com/', 'https://portal.example.com/.well-known/oauth-protected-resource']);
  });

  it('strips a trailing slash from the authorization server', async () => {
    const fake = createFakeOAuth();
    fake.intercept('resourceMetadata', async () => json(200, { resource: FAKE_PORTAL_URL, authorization_servers: [`${FAKE_ISSUER}/`] }));
    expect(await discover(FAKE_PORTAL_URL, fake.fetchFn)).toEqual({ ok: true, value: DISCOVERY });
  });

  it('falls back to the well-known path of the Portal URL without resource_metadata', async () => {
    const fake = createFakeOAuth({ resourceMetadataHeader: false });
    expect(await discover(FAKE_PORTAL_URL, fake.fetchFn)).toEqual({ ok: true, value: DISCOVERY });
    expect(fake.requestsTo('resourceMetadata')[0]?.url).toBe(FAKE_WELL_KNOWN_RESOURCE_URL);
  });

  it('reads a missing revocation endpoint as null', async () => {
    const fake = createFakeOAuth({ revocation: false });
    expect(await discover(FAKE_PORTAL_URL, fake.fetchFn)).toEqual({ ok: true, value: { ...DISCOVERY, revocationEndpoint: null } });
  });

  it('gives every request a signal', async () => {
    const fake = createFakeOAuth();
    await discover(FAKE_PORTAL_URL, fake.fetchFn);
    expect(fake.requests().map((request) => request.signal instanceof AbortSignal)).toEqual([true, true, true]);
  });

  const refusals: readonly (readonly [string, Parameters<typeof createFakeOAuth>[0], string])[] = [
    ['no S256', { codeChallengeMethods: ['plain'] }, `${FAKE_ISSUER} does not support S256`],
    ['no registration endpoint', { registration: false }, `${FAKE_ISSUER} has no registration endpoint`],
    ['metadata for another resource', { resource: 'https://other.example.com/mcp' }, `the protected resource metadata is not for ${FAKE_PORTAL_URL}`],
  ];
  it.each(refusals)('rejects %s as a discovery error', async (_name, options, message) => {
    const fake = createFakeOAuth(options);
    expect(await discover(FAKE_PORTAL_URL, fake.fetchFn)).toEqual({ ok: false, error: { kind: 'discovery', message } });
  });

  const missingEndpoints: readonly string[] = ['authorization_endpoint', 'token_endpoint'];
  it.each(missingEndpoints)('rejects authorization server metadata without %s', async (key) => {
    const fake = createFakeOAuth();
    fake.intercept('authorizationServerMetadata', async (_request, next) => {
      const metadata = Object.fromEntries(Object.entries((await (await next()).json()) as object).filter(([name]) => name !== key));
      return json(200, metadata);
    });
    expect(await discover(FAKE_PORTAL_URL, fake.fetchFn)).toEqual({ ok: false, error: { kind: 'discovery', message: `${FAKE_ISSUER} names no authorization or token endpoint` } });
  });

  const noServers: readonly (readonly [string, unknown])[] = [
    ['an empty list', []],
    ['a bare string', FAKE_ISSUER],
    ['a non-string entry', [1]],
  ];
  it.each(noServers)('rejects authorization_servers as %s', async (_name, servers) => {
    const fake = createFakeOAuth();
    fake.intercept('resourceMetadata', async () => json(200, { resource: FAKE_PORTAL_URL, authorization_servers: servers }));
    expect(await discover(FAKE_PORTAL_URL, fake.fetchFn)).toEqual({ ok: false, error: { kind: 'discovery', message: 'the protected resource metadata names no authorization server' } });
  });

  it('rejects authorization server metadata that is not JSON', async () => {
    const fake = createFakeOAuth();
    fake.intercept('authorizationServerMetadata', async () => new Response('<html>', { status: 200 }));
    const url = `${FAKE_ISSUER}/.well-known/oauth-authorization-server`;
    expect(await discover(FAKE_PORTAL_URL, fake.fetchFn)).toEqual({ ok: false, error: { kind: 'discovery', message: `${url} answered without JSON` } });
  });

  it('maps a body that breaks off to a network error', async () => {
    const fake = createFakeOAuth();
    const broken = new ReadableStream({
      start: (controller) => {
        controller.error(new TypeError('connection reset'));
      },
    });
    fake.intercept('resourceMetadata', async () => new Response(broken, { status: 200 }));
    expect(await discover(FAKE_PORTAL_URL, fake.fetchFn)).toEqual({ ok: false, error: { kind: 'network', message: 'connection reset' } });
  });

  it('stops at a probe that cannot be sent', async () => {
    const fake = createFakeOAuth();
    fake.intercept('portal', async () => {
      throw new TypeError('probe refused');
    });
    expect(await discover(FAKE_PORTAL_URL, fake.fetchFn)).toEqual({ ok: false, error: { kind: 'network', message: 'probe refused' } });
    expect(fake.requests()).toHaveLength(1);
  });

  it('reads a thrown non-Error as its string', async () => {
    const fetchFn: typeof fetch = async () => {
      // oxlint-disable-next-line no-throw-literal -- a fetch replacement can throw anything
      throw 'boom';
    };
    expect(await discover(FAKE_PORTAL_URL, fetchFn)).toEqual({ ok: false, error: { kind: 'network', message: 'boom' } });
  });

  it('rejects a metadata answer other than 200', async () => {
    const fake = createFakeOAuth();
    fake.intercept('resourceMetadata', async () => new Response('gone', { status: 404 }));
    expect(await discover(FAKE_PORTAL_URL, fake.fetchFn)).toEqual({ ok: false, error: { kind: 'discovery', message: `${FAKE_WELL_KNOWN_RESOURCE_URL} answered 404` } });
  });

  it('maps a fetch failure to a network error', async () => {
    expect(await discover(FAKE_PORTAL_URL, failing)).toEqual({ ok: false, error: { kind: 'network', message: 'connect refused' } });
  });

  const withServerMetadata = (fake: FakeOAuth, change: Readonly<Record<string, unknown>>): void => {
    fake.intercept('authorizationServerMetadata', async (_request, next) => json(200, { ...((await (await next()).json()) as object), ...change }));
  };

  it('accepts metadata whose issuer has one trailing slash', async () => {
    const fake = createFakeOAuth();
    withServerMetadata(fake, { issuer: `${FAKE_ISSUER}/` });
    expect(await discover(FAKE_PORTAL_URL, fake.fetchFn)).toEqual({ ok: true, value: DISCOVERY });
  });

  const otherIssuers: readonly (readonly [string, unknown])[] = [
    ['another issuer', 'https://other.example.com'],
    ['two trailing slashes', `${FAKE_ISSUER}//`],
    ['no issuer', undefined],
  ];
  it.each(otherIssuers)('rejects authorization server metadata with %s', async (_name, issuer) => {
    const fake = createFakeOAuth();
    withServerMetadata(fake, { issuer });
    expect(await discover(FAKE_PORTAL_URL, fake.fetchFn)).toEqual({ ok: false, error: { kind: 'discovery', message: `the authorization server metadata is not for ${FAKE_ISSUER}` } });
  });

  const untrustedEndpoints: readonly (readonly [string, string, string])[] = [
    ['token_endpoint', 'http://example.cloudflareaccess.com/token', 'is not https'],
    ['token_endpoint', 'https://other.example.com/token', 'is on another origin'],
    ['token_endpoint', 'not a url', 'is not https'],
    ['registration_endpoint', 'http://example.cloudflareaccess.com/register', 'is not https'],
    ['registration_endpoint', 'http://127.0.0.1:9999/register', 'is on another origin'],
    ['registration_endpoint', 'https://other.example.com/register', 'is on another origin'],
    ['registration_endpoint', 'not a url', 'is not https'],
    ['revocation_endpoint', 'http://example.cloudflareaccess.com/revoke', 'is not https'],
    ['revocation_endpoint', 'https://other.example.com/revoke', 'is on another origin'],
  ];
  it.each(untrustedEndpoints)('rejects a %s at %s', async (key, endpoint, problem) => {
    const fake = createFakeOAuth();
    withServerMetadata(fake, { [key]: endpoint });
    expect(await discover(FAKE_PORTAL_URL, fake.fetchFn)).toEqual({ ok: false, error: { kind: 'discovery', message: `the ${key} of ${FAKE_ISSUER} ${problem}` } });
  });

  // The Portal, its metadata and the authorization server, each at the URL given; every request is recorded.
  const servers = (portalURL: string, metadataURL: string, issuer: string) => {
    let urls: readonly string[] = [];
    const endpoints = { authorization_endpoint: `${issuer}/authorize`, token_endpoint: `${issuer}/token`, registration_endpoint: `${issuer}/register`, revocation_endpoint: `${issuer}/revoke` };
    const fetchFn: typeof fetch = async (input) => {
      const url = input instanceof Request ? input.url : input.toString();
      urls = [...urls, url];
      if (url === portalURL) return new Response(null, { status: 401, headers: { 'www-authenticate': `Bearer resource_metadata="${metadataURL}"` } });
      if (url === metadataURL) return json(200, { resource: portalURL, authorization_servers: [issuer] });
      return json(200, { issuer, ...endpoints, code_challenge_methods_supported: ['S256'] });
    };
    const value = {
      issuer,
      authorizationEndpoint: endpoints.authorization_endpoint,
      tokenEndpoint: endpoints.token_endpoint,
      registrationEndpoint: endpoints.registration_endpoint,
      revocationEndpoint: endpoints.revocation_endpoint,
    };
    return { fetchFn, urls: () => urls, value };
  };

  const LOCAL_PORTAL = 'http://localhost:8787/mcp';

  it.each([
    ['http on loopback', LOCAL_PORTAL, 'http://127.0.0.1:8787/meta', 'http://[::1]:8788'],
    ['https off it', LOCAL_PORTAL, 'https://portal.example.com/meta', FAKE_ISSUER],
    ['a metadata URL and an issuer each on another origin than the Portal', FAKE_PORTAL_URL, 'https://meta.example.com/meta', 'https://login.example.net/tenant'],
  ])('follows %s', async (_name, portalURL, metadataURL, issuer) => {
    const { fetchFn, value } = servers(portalURL, metadataURL, issuer);
    expect(await discover(portalURL, fetchFn)).toEqual({ ok: true, value });
  });

  const refusedURLs: readonly (readonly [string, string])[] = [
    ['http://portal.example.com', 'is not https'],
    ['http://192.168.0.1', 'is not https'],
    ['ftp://portal.example.com', 'is not https'],
    ['not a url', 'is not https'],
    ['http://127.0.0.1:9999', 'is on loopback, and the Portal is not'],
    ['https://127.0.0.1', 'is on loopback, and the Portal is not'],
    ['https://127.1.2.3', 'is on loopback, and the Portal is not'],
    ['https://localhost', 'is on loopback, and the Portal is not'],
    ['https://a.localhost', 'is on loopback, and the Portal is not'],
    ['https://ab.localhost', 'is on loopback, and the Portal is not'],
    ['https://localhost.', 'is on loopback, and the Portal is not'],
    ['https://[::1]', 'is on loopback, and the Portal is not'],
  ];
  it.each(refusedURLs)('sends nothing to a resource metadata URL at %s', async (url, problem) => {
    const { fetchFn, urls } = servers(FAKE_PORTAL_URL, url, FAKE_ISSUER);
    expect(await discover(FAKE_PORTAL_URL, fetchFn)).toEqual({ ok: false, error: { kind: 'discovery', message: `the resource metadata URL ${url} ${problem}` } });
    expect(urls()).toEqual([FAKE_PORTAL_URL]);
  });

  it.each(refusedURLs)('sends nothing to an authorization server at %s', async (url, problem) => {
    const { fetchFn, urls } = servers(FAKE_PORTAL_URL, FAKE_WELL_KNOWN_RESOURCE_URL, url);
    expect(await discover(FAKE_PORTAL_URL, fetchFn)).toEqual({ ok: false, error: { kind: 'discovery', message: `the authorization server ${url} ${problem}` } });
    expect(urls()).toEqual([FAKE_PORTAL_URL, FAKE_WELL_KNOWN_RESOURCE_URL]);
  });

  it.each(['https://127.example.com', 'https://127.0.0.1.example.com', 'https://notlocalhost.example.com', 'https://localhost.example.com', 'https://notlocalhost'])(
    'takes %s for a host off loopback',
    async (issuer) => {
      const { fetchFn, value } = servers(FAKE_PORTAL_URL, FAKE_WELL_KNOWN_RESOURCE_URL, issuer);
      expect(await discover(FAKE_PORTAL_URL, fetchFn)).toEqual({ ok: true, value });
    },
  );

  it('refuses http off loopback for a Portal on loopback too', async () => {
    const { fetchFn, urls } = servers(LOCAL_PORTAL, 'http://portal.example.com/meta', FAKE_ISSUER);
    expect(await discover(LOCAL_PORTAL, fetchFn)).toMatchObject({ ok: false, error: { message: 'the resource metadata URL http://portal.example.com/meta is not https' } });
    expect(urls()).toEqual([LOCAL_PORTAL]);
  });

  it.each(['http://portal.example.com/mcp', 'not a url'])('refuses the portal URL %s before sending anything', async (portalURL) => {
    const fake = createFakeOAuth();
    expect(await discover(portalURL, fake.fetchFn)).toEqual({ ok: false, error: { kind: 'discovery', message: `${portalURL} is not https` } });
    expect(fake.requests()).toEqual([]);
  });

  it.each(['http://127.0.0.1:8787/mcp', 'http://localhost:8787/mcp', 'http://[::1]:8787/mcp'])('probes a loopback portal URL %s over http', async (portalURL) => {
    let urls: readonly string[] = [];
    const fetchFn: typeof fetch = async (input) => {
      urls = [...urls, input instanceof Request ? input.url : input.toString()];
      return new Response(null, { status: 401 });
    };
    await discover(portalURL, fetchFn);
    expect(urls[0]).toBe(portalURL);
  });

  it('times out through the signal', async () => {
    const fake = createFakeOAuth();
    fake.intercept('authorizationServerMetadata', stall);
    expect(await discover(FAKE_PORTAL_URL, fake.fetchFn, AbortSignal.timeout(20))).toMatchObject({ ok: false, error: { kind: 'network' } });
  });
});

describe('registerClient', () => {
  it('registers a public client for the redirect URI and returns its client_id', async () => {
    const fake = createFakeOAuth();
    const result = await registerClient(FAKE_ENDPOINTS.registration, REDIRECT_URI, fake.fetchFn);
    expect(result).toEqual({ ok: true, value: fake.clients()[0] });
    const [request] = fake.requestsTo('registration');
    expect(request?.headers.get('content-type')).toBe('application/json');
    expect(request?.headers.get('accept')).toBe('application/json');
    expect(JSON.parse(request?.body ?? '')).toEqual({
      client_name: 'bot-2ch-memory',
      redirect_uris: [REDIRECT_URI],
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
      token_endpoint_auth_method: 'none',
    });
    expect(request?.signal).toBeInstanceOf(AbortSignal);
  });

  it('maps a 400 to rejected with the error code', async () => {
    const fake = createFakeOAuth();
    fake.intercept('registration', async () => json(400, { error: 'invalid_redirect_uri' }));
    expect(await registerClient(FAKE_ENDPOINTS.registration, REDIRECT_URI, fake.fetchFn)).toEqual({ ok: false, error: { kind: 'rejected', status: 400, error: 'invalid_redirect_uri' } });
  });

  it('reads a 2xx without client_id as a network error', async () => {
    const fake = createFakeOAuth();
    fake.intercept('registration', async () => json(201, {}));
    const message = `${FAKE_ENDPOINTS.registration} answered without a client_id`;
    expect(await registerClient(FAKE_ENDPOINTS.registration, REDIRECT_URI, fake.fetchFn)).toEqual({ ok: false, error: { kind: 'network', message } });
  });

  it('reads a 2xx that is not JSON as a network error', async () => {
    const fake = createFakeOAuth();
    fake.intercept('registration', async () => new Response('created', { status: 201 }));
    const message = `${FAKE_ENDPOINTS.registration} answered without JSON`;
    expect(await registerClient(FAKE_ENDPOINTS.registration, REDIRECT_URI, fake.fetchFn)).toEqual({ ok: false, error: { kind: 'network', message } });
  });
});

describe('createPKCEPair', () => {
  it('makes an S256 challenge of a long base64url verifier', () => {
    const { verifier, challenge } = createPKCEPair();
    expect(verifier).toMatch(/^[A-Za-z0-9_-]{43,128}$/);
    expect(challenge).toBe(createHash('sha256').update(verifier).digest('base64url'));
  });

  it('makes a new verifier each time', () => {
    expect(createPKCEPair().verifier).not.toBe(createPKCEPair().verifier);
  });
});

describe('authorizationURL', () => {
  it('asks for a code with S256, the state and the resource', () => {
    const url = authorizationURL(DISCOVERY, { clientID: 'client-1', redirectURI: REDIRECT_URI, state: 'state-1', challenge: 'challenge-1', resource: FAKE_PORTAL_URL });
    expect(`${url.origin}${url.pathname}`).toBe(FAKE_ENDPOINTS.authorization);
    expect(Object.fromEntries(url.searchParams)).toEqual({
      response_type: 'code',
      client_id: 'client-1',
      redirect_uri: REDIRECT_URI,
      state: 'state-1',
      code_challenge: 'challenge-1',
      code_challenge_method: 'S256',
      resource: FAKE_PORTAL_URL,
    });
  });
});

const loginTokens = async (fake: ReturnType<typeof createFakeOAuth>): Promise<{ readonly clientID: string; readonly tokens: TokenSet }> => {
  const registered = await registerClient(FAKE_ENDPOINTS.registration, REDIRECT_URI, fake.fetchFn);
  const clientID = registered.ok ? registered.value : '';
  const { verifier, challenge } = createPKCEPair();
  const code = fake.approve(authorizationURL(DISCOVERY, { clientID, redirectURI: REDIRECT_URI, state: 's', challenge, resource: FAKE_PORTAL_URL }));
  const exchanged = await exchangeCode(DISCOVERY, { clientID, redirectURI: REDIRECT_URI, code, verifier, resource: FAKE_PORTAL_URL }, fake.fetchFn);
  return { clientID, tokens: exchanged.ok ? exchanged.value : { accessToken: '', refreshToken: null, expiresIn: null } };
};

describe('exchangeCode', () => {
  it('trades the code and verifier for the tokens the server issued', async () => {
    const fake = createFakeOAuth();
    const { clientID, tokens } = await loginTokens(fake);
    const [issued] = fake.issued();
    expect(tokens).toEqual({ accessToken: issued?.accessToken, refreshToken: issued?.refreshToken, expiresIn: 900 });
    const [request] = fake.requestsTo('token');
    expect(request?.headers.get('content-type')).toBe('application/x-www-form-urlencoded');
    expect(request?.headers.get('accept')).toBe('application/json');
    expect(formOf(request?.body ?? '')).toMatchObject({ grant_type: 'authorization_code', client_id: clientID, redirect_uri: REDIRECT_URI, resource: FAKE_PORTAL_URL });
    expect(request?.signal).toBeInstanceOf(AbortSignal);
  });

  it('maps a wrong verifier to rejected invalid_grant', async () => {
    const fake = createFakeOAuth();
    const registered = await registerClient(FAKE_ENDPOINTS.registration, REDIRECT_URI, fake.fetchFn);
    const clientID = registered.ok ? registered.value : '';
    const code = fake.approve(authorizationURL(DISCOVERY, { clientID, redirectURI: REDIRECT_URI, state: 's', challenge: createPKCEPair().challenge, resource: FAKE_PORTAL_URL }));
    const result = await exchangeCode(DISCOVERY, { clientID, redirectURI: REDIRECT_URI, code, verifier: createPKCEPair().verifier, resource: FAKE_PORTAL_URL }, fake.fetchFn);
    expect(result).toEqual({ ok: false, error: { kind: 'rejected', status: 400, error: 'invalid_grant' } });
  });

  it('maps a 4xx without a JSON error to rejected with a null error', async () => {
    const fake = createFakeOAuth();
    fake.intercept('token', async () => new Response('nope', { status: 401 }));
    const result = await exchangeCode(DISCOVERY, { clientID: 'c', redirectURI: REDIRECT_URI, code: 'x', verifier: 'v', resource: FAKE_PORTAL_URL }, fake.fetchFn);
    expect(result).toEqual({ ok: false, error: { kind: 'rejected', status: 401, error: null } });
  });
  it('maps a 4xx whose body breaks off to rejected with a null error', async () => {
    const fake = createFakeOAuth();
    const broken = new ReadableStream({
      start: (controller) => {
        controller.error(new TypeError('connection reset'));
      },
    });
    fake.intercept('token', async () => new Response(broken, { status: 400 }));
    const result = await exchangeCode(DISCOVERY, { clientID: 'c', redirectURI: REDIRECT_URI, code: 'x', verifier: 'v', resource: FAKE_PORTAL_URL }, fake.fetchFn);
    expect(result).toEqual({ ok: false, error: { kind: 'rejected', status: 400, error: null } });
  });
});

describe('refreshTokens', () => {
  it('sends the refresh grant with the resource and returns the rotated pair', async () => {
    const fake = createFakeOAuth();
    const seeded = fake.seed();
    const result = await refreshTokens(FAKE_ENDPOINTS.token, { clientID: seeded.clientID, refreshToken: seeded.refreshToken, resource: FAKE_PORTAL_URL }, fake.fetchFn);
    const rotated = fake.issued()[1];
    expect(result).toEqual({ ok: true, value: { accessToken: rotated?.accessToken, refreshToken: rotated?.refreshToken, expiresIn: 900 } });
    expect(rotated?.refreshToken).not.toBe(seeded.refreshToken);
    expect(formOf(fake.requestsTo('token')[0]?.body ?? '')).toEqual({ grant_type: 'refresh_token', client_id: seeded.clientID, refresh_token: seeded.refreshToken, resource: FAKE_PORTAL_URL });
  });

  it('maps a rotated-out refresh token to rejected invalid_grant, without the token in the error', async () => {
    const fake = createFakeOAuth();
    const seeded = fake.seed();
    const params = { clientID: seeded.clientID, refreshToken: seeded.refreshToken, resource: FAKE_PORTAL_URL };
    await refreshTokens(FAKE_ENDPOINTS.token, params, fake.fetchFn);
    const again = await refreshTokens(FAKE_ENDPOINTS.token, params, fake.fetchFn);
    expect(again).toEqual({ ok: false, error: { kind: 'rejected', status: 400, error: 'invalid_grant' } });
    expect(JSON.stringify(again)).not.toContain(seeded.refreshToken);
  });

  it('maps a 5xx to a network error, not a rejection', async () => {
    const fake = createFakeOAuth();
    const seeded = fake.seed();
    fake.intercept('token', async () => json(503, { error: 'temporarily_unavailable' }));
    const result = await refreshTokens(FAKE_ENDPOINTS.token, { clientID: seeded.clientID, refreshToken: seeded.refreshToken, resource: FAKE_PORTAL_URL }, fake.fetchFn);
    expect(result).toEqual({ ok: false, error: { kind: 'network', message: `${FAKE_ENDPOINTS.token} answered 503` } });
  });

  it.each([400, 401])('maps a %i to rejected', async (code) => {
    const fake = createFakeOAuth();
    fake.intercept('token', async () => json(code, { error: 'invalid_grant' }));
    const result = await refreshTokens(FAKE_ENDPOINTS.token, { clientID: 'c', refreshToken: 'r', resource: FAKE_PORTAL_URL }, fake.fetchFn);
    expect(result).toEqual({ ok: false, error: { kind: 'rejected', status: code, error: 'invalid_grant' } });
  });

  it.each([399, 402, 403, 404, 408, 429, 499])('maps a %i to a network error, so the login is kept', async (code) => {
    const fake = createFakeOAuth();
    fake.intercept('token', async () => json(code, { error: 'slow_down' }));
    const result = await refreshTokens(FAKE_ENDPOINTS.token, { clientID: 'c', refreshToken: 'r', resource: FAKE_PORTAL_URL }, fake.fetchFn);
    expect(result).toEqual({ ok: false, error: { kind: 'network', message: `${FAKE_ENDPOINTS.token} answered ${code}` } });
  });

  it('reads a 200 without access_token as a network error, without the body in the message', async () => {
    const fake = createFakeOAuth();
    const seeded = fake.seed();
    fake.intercept('token', async () => json(200, { token_type: 'bearer', refresh_token: 'refresh-in-body' }));
    const result = await refreshTokens(FAKE_ENDPOINTS.token, { clientID: seeded.clientID, refreshToken: seeded.refreshToken, resource: FAKE_PORTAL_URL }, fake.fetchFn);
    expect(result).toEqual({ ok: false, error: { kind: 'network', message: `${FAKE_ENDPOINTS.token} answered without an access_token` } });
    expect(JSON.stringify(result)).not.toContain('refresh-in-body');
    expect(JSON.stringify(result)).not.toContain(seeded.refreshToken);
  });

  it('reads a missing refresh_token and expires_in as null', async () => {
    const fake = createFakeOAuth();
    fake.intercept('token', async () => json(200, { access_token: 'access-only', token_type: 'bearer' }));
    const result = await refreshTokens(FAKE_ENDPOINTS.token, { clientID: 'c', refreshToken: 'r', resource: FAKE_PORTAL_URL }, fake.fetchFn);
    expect(result).toEqual({ ok: true, value: { accessToken: 'access-only', refreshToken: null, expiresIn: null } });
  });

  it('reads an expires_in that is not a number as null', async () => {
    const fake = createFakeOAuth();
    fake.intercept('token', async () => json(200, { access_token: 'access-only', expires_in: '900' }));
    const result = await refreshTokens(FAKE_ENDPOINTS.token, { clientID: 'c', refreshToken: 'r', resource: FAKE_PORTAL_URL }, fake.fetchFn);
    expect(result).toEqual({ ok: true, value: { accessToken: 'access-only', refreshToken: null, expiresIn: null } });
  });

  it('maps a redirect to a network error, not a rejection', async () => {
    const fake = createFakeOAuth();
    fake.intercept('token', async () => new Response(null, { status: 302, headers: { location: 'https://example.cloudflareaccess.com/login' } }));
    const result = await refreshTokens(FAKE_ENDPOINTS.token, { clientID: 'c', refreshToken: 'r', resource: FAKE_PORTAL_URL }, fake.fetchFn);
    expect(result).toEqual({ ok: false, error: { kind: 'network', message: `${FAKE_ENDPOINTS.token} answered 302` } });
  });

  it('maps a fetch failure to a network error without the refresh token', async () => {
    const result = await refreshTokens(FAKE_ENDPOINTS.token, { clientID: 'c', refreshToken: 'refresh-secret', resource: FAKE_PORTAL_URL }, failing);
    expect(result).toEqual({ ok: false, error: { kind: 'network', message: 'connect refused' } });
  });

  it('times out through the signal', async () => {
    const fake = createFakeOAuth();
    fake.intercept('token', stall);
    const result = await refreshTokens(FAKE_ENDPOINTS.token, { clientID: 'c', refreshToken: 'r', resource: FAKE_PORTAL_URL }, fake.fetchFn, AbortSignal.timeout(20));
    expect(result).toMatchObject({ ok: false, error: { kind: 'network' } });
  });
});

describe('revokeToken', () => {
  it('posts the token and client_id as a form', async () => {
    const fake = createFakeOAuth();
    const seeded = fake.seed();
    expect(await revokeToken(FAKE_ENDPOINTS.revocation, { clientID: seeded.clientID, token: seeded.refreshToken }, fake.fetchFn)).toEqual({ ok: true, value: undefined });
    expect(fake.revoked()).toEqual([seeded.refreshToken]);
    const [request] = fake.requestsTo('revocation');
    expect(request?.headers.get('content-type')).toBe('application/x-www-form-urlencoded');
    expect(formOf(request?.body ?? '')).toEqual({ token: seeded.refreshToken, client_id: seeded.clientID });
    expect(request?.signal).toBeInstanceOf(AbortSignal);
  });

  it('maps a fetch failure to a network error', async () => {
    expect(await revokeToken(FAKE_ENDPOINTS.revocation, { clientID: 'c', token: 't' }, failing)).toEqual({ ok: false, error: { kind: 'network', message: 'connect refused' } });
  });

  it('maps a 500 to a network error and a 400 to rejected', async () => {
    const fake = createFakeOAuth();
    fake.intercept('revocation', async () => new Response('boom', { status: 500 }));
    fake.intercept('revocation', async () => json(400, { error: 'invalid_request' }));
    expect(await revokeToken(FAKE_ENDPOINTS.revocation, { clientID: 'c', token: 't' }, fake.fetchFn)).toEqual({
      ok: false,
      error: { kind: 'network', message: `${FAKE_ENDPOINTS.revocation} answered 500` },
    });
    expect(await revokeToken(FAKE_ENDPOINTS.revocation, { clientID: 'c', token: 't' }, fake.fetchFn)).toEqual({ ok: false, error: { kind: 'rejected', status: 400, error: 'invalid_request' } });
  });
});

describe('every OAuth request', () => {
  it('never follows a redirect, so a 307 cannot resend a code, verifier or token to another origin', async () => {
    const fake = createFakeOAuth();
    await discover(FAKE_PORTAL_URL, fake.fetchFn);
    const { clientID, tokens } = await loginTokens(fake);
    await refreshTokens(FAKE_ENDPOINTS.token, { clientID, refreshToken: tokens.refreshToken ?? '', resource: FAKE_PORTAL_URL }, fake.fetchFn);
    await revokeToken(FAKE_ENDPOINTS.revocation, { clientID, token: tokens.refreshToken ?? '' }, fake.fetchFn);
    const endpoints = ['portal', 'resourceMetadata', 'authorizationServerMetadata', 'registration', 'token', 'token', 'revocation'];
    expect(fake.requests().map((request) => [request.endpoint, request.redirect])).toEqual(endpoints.map((endpoint) => [endpoint, 'manual']));
  });
});

describe('toPortalAuth', () => {
  it('keeps the endpoints, the client and the tokens, and counts the expiry from now', () => {
    const tokens: TokenSet = { accessToken: 'a', refreshToken: 'r', expiresIn: 900 };
    expect(toPortalAuth(DISCOVERY, 'client-1', FAKE_PORTAL_URL, tokens, 1_000)).toEqual({
      resource: FAKE_PORTAL_URL,
      issuer: FAKE_ISSUER,
      tokenEndpoint: FAKE_ENDPOINTS.token,
      revocationEndpoint: FAKE_ENDPOINTS.revocation,
      clientID: 'client-1',
      accessToken: 'a',
      refreshToken: 'r',
      expiresAtMS: 901_000,
    });
  });

  it('leaves the expiry null without expires_in', () => {
    expect(toPortalAuth(DISCOVERY, 'c', FAKE_PORTAL_URL, { accessToken: 'a', refreshToken: null, expiresIn: null }, 1_000)).toMatchObject({ refreshToken: null, expiresAtMS: null });
  });
});

// The mod's types have no URL.parse: the checks must hold without it.
describe('endpointProblem without URL.parse', () => {
  it.each<[string, string, string | null]>([
    ['https://issuer.example.com/token', 'https://issuer.example.com', null],
    ['https://other.example.com/token', 'https://issuer.example.com', 'otherOrigin'],
    ['http://issuer.example.com/token', 'https://issuer.example.com', 'insecure'],
    ['not a url', 'https://issuer.example.com', 'insecure'],
    ['https://issuer.example.com/token', 'not a url', 'otherOrigin'],
  ])('%s under %s → %s', (endpoint, issuer, expected) => {
    const parse = Reflect.get(URL, 'parse');
    Reflect.deleteProperty(URL, 'parse');
    try {
      expect(endpointProblem(endpoint, issuer)).toBe(expected);
    } finally {
      Reflect.set(URL, 'parse', parse);
    }
  });

  it('refuses a Portal URL that is not https before any request', async () => {
    const parse = Reflect.get(URL, 'parse');
    Reflect.deleteProperty(URL, 'parse');
    try {
      expect(await discover('http://portal.example.com/mcp', async () => Promise.reject(new Error('no request expected')))).toEqual({
        ok: false,
        error: { kind: 'discovery', message: 'http://portal.example.com/mcp is not https' },
      });
    } finally {
      Reflect.set(URL, 'parse', parse);
    }
  });
});
