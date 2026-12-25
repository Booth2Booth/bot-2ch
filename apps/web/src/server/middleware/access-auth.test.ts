import { Hono } from 'hono';
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT, type JWTPayload } from 'jose';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { fakeEnv, fakeExecutionContext, TEST_AUD, TEST_TEAM_DOMAIN } from '../env.fixture';
import type { HonoEnv } from '../services/types';
import { accessAuth, cachedRemoteKeySets, createJoseVerifier, type GetKeySet } from './access-auth';

type KeyPair = Awaited<ReturnType<typeof generateKeyPair>>;
let signing: KeyPair;
let other: KeyPair;
let getKeySet: GetKeySet;
const requestedCerts = vi.fn<(url: string) => void>();

const sign = async (claims: JWTPayload, options: { key?: KeyPair; issuer?: string; audience?: string; expiresAt?: number } = {}) =>
  new SignJWT(claims)
    .setProtectedHeader({ alg: 'RS256', kid: 'k1' })
    .setIssuer(options.issuer ?? TEST_TEAM_DOMAIN)
    .setAudience(options.audience ?? TEST_AUD)
    .setIssuedAt()
    .setExpirationTime(options.expiresAt ?? '5m')
    .sign((options.key ?? signing).privateKey);

const app = () =>
  new Hono<HonoEnv>()
    .use(accessAuth(createJoseVerifier(getKeySet)))
    .get('/whoami', (c) => c.json({ principal: c.var.principal }))
    .get('/reader', (c) => c.json(c.var.reader))
    .get('/session', (c) => c.json(c.var.sessionEnd));

const call = async (headers: Record<string, string>, env = fakeEnv(), path = '/whoami') => app().request(path, { headers }, env, fakeExecutionContext());

beforeAll(async () => {
  signing = await generateKeyPair('RS256');
  other = await generateKeyPair('RS256');
  const jwks = createLocalJWKSet({ keys: [{ ...(await exportJWK(signing.publicKey)), kid: 'k1', alg: 'RS256' }] });
  getKeySet = (url) => {
    requestedCerts(url);
    return jwks;
  };
});

afterEach(() => {
  vi.restoreAllMocks();
  requestedCerts.mockClear();
});

describe('accessAuth', () => {
  it('sets the email of a verified user token as the principal', async () => {
    const res = await call({ 'cf-access-jwt-assertion': await sign({ email: 'bot@example.com', sub: 'u1' }) });

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ principal: 'bot@example.com' });
    expect(requestedCerts).toHaveBeenCalledWith(`${TEST_TEAM_DOMAIN}/cdn-cgi/access/certs`);
  });

  it('passes on when the verified token expires', async () => {
    const res = await call({ 'cf-access-jwt-assertion': await sign({ email: 'bot@example.com' }, { expiresAt: 4_000_000_000 }) }, fakeEnv(), '/session');

    expect(await res.json()).toEqual({ kind: 'at', ms: 4_000_000_000_000 });
  });

  it('passes on no session end in development', async () => {
    const res = await call({}, fakeEnv({ ENVIRONMENT: 'development' }), '/session');

    expect(await res.json()).toEqual({ kind: 'unbounded' });
  });

  it.each([
    ['a person in a browser', { email: 'a@example.com' }, { 'sec-fetch-site': 'same-origin' }, 'human'],
    ['a person opening a page', { email: 'a@example.com' }, { 'sec-fetch-site': 'cross-site', 'sec-fetch-mode': 'navigate' }, 'human'],
    ["curl with a person's token", { email: 'a@example.com' }, {}, 'bot'],
    ['an empty email', { email: '', common_name: 'client.access' }, { 'sec-fetch-site': 'same-origin' }, 'bot'],
    ['a service token that sends browser headers', { common_name: 'client.access' }, { 'sec-fetch-site': 'same-origin', 'sec-fetch-mode': 'navigate' }, 'bot'],
  ])('tells who reads: %s', async (_name, claims, headers, reader) => {
    const res = await call({ 'cf-access-jwt-assertion': await sign(claims), ...headers } as Record<string, string>, fakeEnv(), '/reader');

    expect(await res.json()).toBe(reader);
  });

  it.each([
    [{ 'sec-fetch-mode': 'navigate' }, 'human'],
    [{ 'sec-fetch-site': 'same-origin' }, 'human'],
    [{}, 'bot'],
  ])('tells who reads in development from the headers alone (%j)', async (headers, reader) => {
    const res = await call(headers as Record<string, string>, fakeEnv({ ENVIRONMENT: 'development' }), '/reader');

    expect(await res.json()).toBe(reader);
  });

  it('sets the client ID of a verified service token as the principal', async () => {
    const res = await call({ 'cf-access-jwt-assertion': await sign({ common_name: 'client.access', sub: '' }) });

    expect(await res.json()).toEqual({ principal: 'client.access' });
  });

  it.each([
    ['no token', async () => ({})],
    ['an expired token', async () => ({ 'cf-access-jwt-assertion': await sign({ email: 'a@example.com' }, { expiresAt: 1 }) })],
    ['another audience', async () => ({ 'cf-access-jwt-assertion': await sign({ email: 'a@example.com' }, { audience: 'other-aud' }) })],
    ['another issuer', async () => ({ 'cf-access-jwt-assertion': await sign({ email: 'a@example.com' }, { issuer: 'https://test.cloudflareaccess.com' }) })],
    ['a foreign signature', async () => ({ 'cf-access-jwt-assertion': await sign({ email: 'a@example.com' }, { key: other }) })],
    ['garbage', async () => ({ 'cf-access-jwt-assertion': 'not-a-jwt' })],
    ['a token without an identity', async () => ({ 'cf-access-jwt-assertion': await sign({ sub: 'u1' }) })],
  ])('rejects %s with 401', async (_name, headers) => {
    const res = await call(await headers());

    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: 'UNAUTHORIZED' });
  });

  it('fails closed and logs when Access is not configured', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    const res = await call({ 'cf-access-jwt-assertion': await sign({ email: 'a@example.com' }) }, fakeEnv({ ACCESS_AUD: '' }));

    expect(res.status).toBe(401);
    expect(error).toHaveBeenCalledOnce();
  });

  // A secret that was never set is absent from env (undefined), not ''.
  it.each([
    ['ACCESS_AUD', { ACCESS_AUD: undefined }],
    ['ACCESS_TEAM_DOMAIN', { ACCESS_TEAM_DOMAIN: undefined }],
    ['both secrets', { ACCESS_AUD: undefined, ACCESS_TEAM_DOMAIN: undefined }],
  ])('fails closed with 401 and logs when %s is missing', async (_name, missing) => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    const res = await call({ 'cf-access-jwt-assertion': await sign({ email: 'a@example.com' }) }, fakeEnv(missing as unknown as Partial<Env>));

    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: 'UNAUTHORIZED' });
    expect(error).toHaveBeenCalledExactlyOnceWith('[accessAuth] ACCESS_TEAM_DOMAIN / ACCESS_AUD are not set; denying every request');
    expect(requestedCerts).not.toHaveBeenCalled();
  });

  it('lets development through even when the secrets are missing', async () => {
    const res = await call({}, fakeEnv({ ENVIRONMENT: 'development', ACCESS_AUD: undefined, ACCESS_TEAM_DOMAIN: undefined } as unknown as Partial<Env>));

    expect(await res.json()).toEqual({ principal: 'dev@localhost' });
  });

  it('does not log a missing token', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    await call({});

    expect(error).not.toHaveBeenCalled();
  });

  it('lets development through with the fixed principal', async () => {
    const res = await call({}, fakeEnv({ ENVIRONMENT: 'development', ACCESS_AUD: '', ACCESS_TEAM_DOMAIN: '' }));

    expect(await res.json()).toEqual({ principal: 'dev@localhost' });
  });
});

describe('createJoseVerifier', () => {
  it('keeps the jose failure as the cause', async () => {
    const result = await createJoseVerifier(getKeySet)('not-a-jwt', { issuer: TEST_TEAM_DOMAIN, audience: TEST_AUD, certsURL: 'https://example.cloudflareaccess.com/cdn-cgi/access/certs' });

    expect(result._unsafeUnwrapErr().cause).toBeInstanceOf(Error);
    expect((result._unsafeUnwrapErr().cause as Error).name).toBe('JWSInvalid');
  });
});

describe('cachedRemoteKeySets', () => {
  it('reuses the key set of a certs URL and keeps URLs apart', () => {
    const keySets = cachedRemoteKeySets();

    const first = keySets('https://a.example.com/cdn-cgi/access/certs');

    expect(keySets('https://a.example.com/cdn-cgi/access/certs')).toBe(first);
    expect(keySets('https://b.example.com/cdn-cgi/access/certs')).not.toBe(first);
  });
});
