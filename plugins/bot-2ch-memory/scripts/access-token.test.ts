import { existsSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { nodeFS } from './platform-node.ts';
import { createTokenSource } from './access-token.ts';
import { createFakeOAuth, FAKE_ENDPOINTS, FAKE_ISSUER, FAKE_PORTAL_URL, stall, type IssuedTokens } from './oauth.fixture.ts';
import { EXPIRY_MARGIN_MS, loadPortalAuth, removePortalAuth, savePortalAuth, type PortalAuth } from './oauth-store.ts';

const NOW = 10_000_000;

let made: readonly string[] = [];
const freshFile = async (): Promise<string> => {
  const dir = await mkdtemp(join(tmpdir(), 'bot2ch-token-'));
  made = [...made, dir];
  return join(dir, 'auth', 'portal.json');
};
afterEach(async () => {
  for (const dir of made) await rm(dir, { recursive: true, force: true });
  made = [];
});

const authOf = (tokens: IssuedTokens, expiresAtMS: number | null): PortalAuth => ({
  resource: FAKE_PORTAL_URL,
  issuer: FAKE_ISSUER,
  tokenEndpoint: FAKE_ENDPOINTS.token,
  revocationEndpoint: FAKE_ENDPOINTS.revocation,
  clientID: tokens.clientID,
  accessToken: tokens.accessToken,
  refreshToken: tokens.refreshToken,
  expiresAtMS,
});

const FRESH = NOW + EXPIRY_MARGIN_MS + 1;
const NEAR = NOW + EXPIRY_MARGIN_MS;

const setup = async (expiresAtMS: number | null, change: (auth: PortalAuth) => PortalAuth = (auth) => auth) => {
  const fake = createFakeOAuth();
  const seeded = fake.seed();
  const file = await freshFile();
  const stored = change(authOf(seeded, expiresAtMS));
  await savePortalAuth(nodeFS, file, stored);
  const source = createTokenSource({ fs: nodeFS, file, portalURL: FAKE_PORTAL_URL, fetchFn: fake.fetchFn, now: () => NOW, timeoutMS: 1_000 });
  return { fake, seeded, file, stored, source };
};

describe('createTokenSource current', () => {
  it('returns a token with time left without refreshing', async () => {
    const { fake, seeded, source } = await setup(FRESH);
    expect(await source.current()).toEqual({ ok: true, value: { token: seeded.accessToken, refreshed: false } });
    expect(fake.requests()).toEqual([]);
  });

  it('returns a token without an expiry without refreshing', async () => {
    const { fake, seeded, source } = await setup(null);
    expect(await source.current()).toEqual({ ok: true, value: { token: seeded.accessToken, refreshed: false } });
    expect(fake.requests()).toEqual([]);
  });

  it('refreshes a token close to its expiry and saves the rotated pair', async () => {
    const { fake, seeded, file, stored, source } = await setup(NEAR);
    const result = await source.current();
    const rotated = fake.issued()[1];
    expect(result).toEqual({ ok: true, value: { token: rotated?.accessToken, refreshed: true } });
    expect(await loadPortalAuth(nodeFS, file)).toEqual({ ...stored, accessToken: rotated?.accessToken, refreshToken: rotated?.refreshToken, expiresAtMS: NOW + 900_000 });
    const [request] = fake.requestsTo('token');
    expect(Object.fromEntries(new URLSearchParams(request?.body))).toEqual({ grant_type: 'refresh_token', client_id: seeded.clientID, refresh_token: seeded.refreshToken, resource: FAKE_PORTAL_URL });
    expect(request?.signal).toBeInstanceOf(AbortSignal);
  });

  it('keeps the stored refresh token when the server does not rotate it', async () => {
    const { fake, file, stored, source } = await setup(NEAR);
    fake.intercept('token', async () => new Response(JSON.stringify({ access_token: 'access-unrotated', token_type: 'bearer', expires_in: 60 }), { status: 200 }));
    expect(await source.current()).toEqual({ ok: true, value: { token: 'access-unrotated', refreshed: true } });
    expect(await loadPortalAuth(nodeFS, file)).toEqual({ ...stored, accessToken: 'access-unrotated', expiresAtMS: NOW + 60_000 });
  });

  it('reads a refresh answered 400 as not logged in and keeps the file', async () => {
    const { fake, file, stored, source } = await setup(NEAR);
    fake.intercept('token', async () => new Response(JSON.stringify({ error: 'invalid_grant' }), { status: 400 }));
    expect(await source.current()).toEqual({ ok: false, error: 'notLoggedIn' });
    expect(await loadPortalAuth(nodeFS, file)).toEqual(stored);
  });

  it('fails as network when the refresh fails on the way, and keeps the file', async () => {
    const { fake, file, stored, source } = await setup(NEAR);
    fake.intercept('token', async () => new Response('busy', { status: 503 }));
    expect(await source.current()).toEqual({ ok: false, error: 'network' });
    expect(await loadPortalAuth(nodeFS, file)).toEqual(stored);
  });

  it('gives up a stalled refresh after timeoutMS as network', async () => {
    const fake = createFakeOAuth();
    const seeded = fake.seed();
    const file = await freshFile();
    await savePortalAuth(nodeFS, file, authOf(seeded, NEAR));
    fake.intercept('token', stall);
    const source = createTokenSource({ fs: nodeFS, file, portalURL: FAKE_PORTAL_URL, fetchFn: fake.fetchFn, now: () => NOW, timeoutMS: 20 });
    expect(await source.current()).toEqual({ ok: false, error: 'network' });
  });

  it('reads a near-expiry token without a refresh token as not logged in, without fetching', async () => {
    const { fake, source } = await setup(NEAR, (auth) => ({ ...auth, refreshToken: null }));
    expect(await source.current()).toEqual({ ok: false, error: 'notLoggedIn' });
    expect(fake.requests()).toEqual([]);
  });
});

describe('createTokenSource with a caller signal', () => {
  it('refreshes under the signal current is given, in place of its own timeout', async () => {
    const { fake, source } = await setup(NEAR);
    const { signal } = new AbortController();
    await source.current(signal);
    expect(fake.requestsTo('token')[0]?.signal).toBe(signal);
  });

  it('refreshes under the signal renew is given', async () => {
    const { fake, seeded, source } = await setup(FRESH);
    const { signal } = new AbortController();
    await source.renew(seeded.accessToken, signal);
    expect(fake.requestsTo('token')[0]?.signal).toBe(signal);
  });

  it('keeps its own timeout without a signal', async () => {
    const { fake, source } = await setup(NEAR);
    await source.current();
    const sent = fake.requestsTo('token')[0]?.signal;
    expect(sent).toBeInstanceOf(AbortSignal);
    expect(sent?.aborted).toBe(false);
  });
});

describe('createTokenSource renew', () => {
  it('refreshes the rejected token even with time left', async () => {
    const { fake, seeded, source } = await setup(FRESH);
    expect(await source.renew(seeded.accessToken)).toEqual({ ok: true, value: fake.issued()[1]?.accessToken });
    expect(fake.requestsTo('token')).toHaveLength(1);
  });

  it('uses a token another process saved instead of refreshing again', async () => {
    const { fake, seeded, file, stored, source } = await setup(FRESH);
    await savePortalAuth(nodeFS, file, { ...stored, accessToken: 'access-from-another-process' });
    expect(await source.renew(seeded.accessToken)).toEqual({ ok: true, value: 'access-from-another-process' });
    expect(fake.requests()).toEqual([]);
  });

  it('counts a token another process saved before current refreshed as refreshed', async () => {
    const { fake, seeded, file, stored, source } = await setup(NEAR);
    fake.intercept('token', async (_request, next) => {
      const response = await next();
      await savePortalAuth(nodeFS, file, { ...stored, accessToken: 'access-from-another-process', expiresAtMS: NOW + 900_000 });
      return response;
    });
    expect(await source.current()).toEqual({ ok: true, value: { token: 'access-from-another-process', refreshed: true } });
    expect(seeded.accessToken).not.toBe('access-from-another-process');
  });

  it('reads a rejected refresh as not logged in and keeps the file', async () => {
    const { file, stored, seeded, fake, source } = await setup(FRESH);
    fake.intercept('token', async () => new Response(JSON.stringify({ error: 'invalid_grant' }), { status: 400 }));
    expect(await source.renew(seeded.accessToken)).toEqual({ ok: false, error: 'notLoggedIn' });
    expect(await loadPortalAuth(nodeFS, file)).toEqual(stored);
  });

  it.each([408, 429])('reads a refresh answered %i as network, not as a logout, and keeps the file', async (code) => {
    const { file, stored, seeded, fake, source } = await setup(FRESH);
    fake.intercept('token', async () => new Response(JSON.stringify({ error: 'slow_down' }), { status: code }));
    expect(await source.renew(seeded.accessToken)).toEqual({ ok: false, error: 'network' });
    expect(await loadPortalAuth(nodeFS, file)).toEqual(stored);
  });

  it('fails as network when the refresh cannot be sent', async () => {
    const { seeded, fake, source } = await setup(FRESH);
    fake.intercept('token', async () => {
      throw new TypeError('connect refused');
    });
    expect(await source.renew(seeded.accessToken)).toEqual({ ok: false, error: 'network' });
  });

  it('drops its refresh when the file changed while refreshing', async () => {
    const { fake, seeded, file, source } = await setup(FRESH);
    const relogin = fake.seed();
    const other = authOf(relogin, NOW + 900_000);
    fake.intercept('token', async (_request, next) => {
      const response = await next();
      await savePortalAuth(nodeFS, file, other);
      return response;
    });
    expect(await source.renew(seeded.accessToken)).toEqual({ ok: true, value: relogin.accessToken });
    expect(await loadPortalAuth(nodeFS, file)).toEqual(other);
    expect(fake.requestsTo('token')).toHaveLength(1);
  });

  it('drops its refresh when the user logged out while refreshing', async () => {
    const { fake, seeded, file, source } = await setup(FRESH);
    fake.intercept('token', async (_request, next) => {
      const response = await next();
      await removePortalAuth(nodeFS, file);
      return response;
    });
    expect(await source.renew(seeded.accessToken)).toEqual({ ok: false, error: 'notLoggedIn' });
    expect(existsSync(file)).toBe(false);
  });
});

describe('createTokenSource clientID', () => {
  it('reads the client of the stored login', async () => {
    const { seeded, source, fake } = await setup(FRESH);
    expect(await source.clientID()).toBe(seeded.clientID);
    expect(fake.requests()).toEqual([]);
  });

  it('is null without a login or for a login to another Portal', async () => {
    const fake = createFakeOAuth();
    const missing = createTokenSource({ fs: nodeFS, file: await freshFile(), portalURL: FAKE_PORTAL_URL, fetchFn: fake.fetchFn, now: () => NOW, timeoutMS: 1_000 });
    expect(await missing.clientID()).toBeNull();
    const { source } = await setup(FRESH, (auth) => ({ ...auth, resource: 'https://other.example.com/mcp' }));
    expect(await source.clientID()).toBeNull();
  });
});

describe('createTokenSource without a usable login', () => {
  it('reads a missing file as not logged in without fetching', async () => {
    const fake = createFakeOAuth();
    const source = createTokenSource({ fs: nodeFS, file: await freshFile(), portalURL: FAKE_PORTAL_URL, fetchFn: fake.fetchFn, now: () => NOW, timeoutMS: 1_000 });
    expect(await source.current()).toEqual({ ok: false, error: 'notLoggedIn' });
    expect(await source.renew('access-x')).toEqual({ ok: false, error: 'notLoggedIn' });
    expect(fake.requests()).toEqual([]);
  });

  it('reads a login for another Portal as not logged in without fetching', async () => {
    const { fake, seeded, source } = await setup(NEAR, (auth) => ({ ...auth, resource: 'https://other.example.com/mcp' }));
    expect(await source.current()).toEqual({ ok: false, error: 'notLoggedIn' });
    expect(await source.renew(seeded.accessToken)).toEqual({ ok: false, error: 'notLoggedIn' });
    expect(fake.requests()).toEqual([]);
  });
});
