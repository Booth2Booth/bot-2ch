import { statSync } from 'node:fs';
import { chmod, mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { nodeFS } from './platform-node.ts';
import { recordingFS } from './platform.fixture.ts';
import { authFileOf, EXPIRY_MARGIN_MS, isUsableFor, loadPortalAuth, needsRefresh, parsePortalAuth, removePortalAuth, savePortalAuth, type PortalAuth } from './oauth-store.ts';

const PORTAL = 'https://portal.example.com/mcp';
// Windows has no POSIX modes: chmod there only sets or clears read-only.
const isPOSIX = process.platform !== 'win32';

const FULL: PortalAuth = {
  resource: PORTAL,
  issuer: 'https://example.cloudflareaccess.com',
  tokenEndpoint: 'https://example.cloudflareaccess.com/token',
  revocationEndpoint: 'https://example.cloudflareaccess.com/revoke',
  clientID: 'client-1',
  accessToken: 'access-1',
  refreshToken: 'refresh-1',
  expiresAtMS: 1_000_000,
};

let made: readonly string[] = [];
const freshDir = async (): Promise<string> => {
  const dir = await mkdtemp(join(tmpdir(), 'bot2ch-oauth-'));
  made = [...made, dir];
  return dir;
};
afterEach(async () => {
  await Promise.all(made.map((dir) => rm(dir, { recursive: true, force: true })));
  made = [];
});

describe('authFileOf', () => {
  it('lives under the config dir', () => {
    expect(authFileOf('/home/u')).toBe('/home/u/.config/bot-2ch/auth/portal.json');
  });
});

describe('parsePortalAuth', () => {
  const cases: readonly (readonly [string, string, PortalAuth | null])[] = [
    ['a complete record', JSON.stringify(FULL), FULL],
    ['null refreshToken', JSON.stringify({ ...FULL, refreshToken: null }), { ...FULL, refreshToken: null }],
    ['null expiresAtMS', JSON.stringify({ ...FULL, expiresAtMS: null }), { ...FULL, expiresAtMS: null }],
    ['null revocationEndpoint', JSON.stringify({ ...FULL, revocationEndpoint: null }), { ...FULL, revocationEndpoint: null }],
    ['non-string accessToken', JSON.stringify({ ...FULL, accessToken: 1 }), null],
    ['non-string clientID', JSON.stringify({ ...FULL, clientID: null }), null],
    ['non-number expiresAtMS', JSON.stringify({ ...FULL, expiresAtMS: '1' }), null],
    ['non-string refreshToken', JSON.stringify({ ...FULL, refreshToken: 1 }), null],
    ['null issuer', JSON.stringify({ ...FULL, issuer: null }), null],
    ['null tokenEndpoint', JSON.stringify({ ...FULL, tokenEndpoint: null }), null],
    ['non-string revocationEndpoint', JSON.stringify({ ...FULL, revocationEndpoint: 1 }), null],
    ['a number too large to be finite', JSON.stringify(FULL).replace('1000000', '1e999'), null],
    ['missing resource', JSON.stringify({ ...FULL, resource: undefined }), null],
    ['not JSON', '{nope', null],
    ['an array', '[]', null],
    ['null', 'null', null],
  ];
  it.each(cases)('%s', (_name, text, expected) => {
    expect(parsePortalAuth(text)).toEqual(expected);
  });
});

describe('savePortalAuth / loadPortalAuth / removePortalAuth', () => {
  it('round-trips and leaves no temp file', async () => {
    const dir = await freshDir();
    const file = join(dir, 'auth', 'portal.json');
    expect((await savePortalAuth(nodeFS, file, FULL)).ok).toBe(true);
    expect(await loadPortalAuth(nodeFS, file)).toEqual(FULL);
    expect(await readdir(join(dir, 'auth'))).toEqual(['portal.json']);
  });

  it.runIf(isPOSIX)('saves with private modes: the file 0600, its dir 0700', async () => {
    const dir = await freshDir();
    const file = join(dir, 'auth', 'portal.json');
    await savePortalAuth(nodeFS, file, FULL);
    expect(statSync(file).mode & 0o777).toBe(0o600);
    expect(statSync(join(dir, 'auth')).mode & 0o777).toBe(0o700);
  });

  it('overwrites an earlier save', async () => {
    const file = join(await freshDir(), 'auth', 'portal.json');
    await savePortalAuth(nodeFS, file, FULL);
    await savePortalAuth(nodeFS, file, { ...FULL, accessToken: 'access-2' });
    expect((await loadPortalAuth(nodeFS, file))?.accessToken).toBe('access-2');
  });

  it('reads a missing or broken file as null', async () => {
    const dir = await freshDir();
    expect(await loadPortalAuth(nodeFS, join(dir, 'none.json'))).toBeNull();
    await writeFile(join(dir, 'bad.json'), '{nope');
    expect(await loadPortalAuth(nodeFS, join(dir, 'bad.json'))).toBeNull();
  });

  it('removes the file, and a second removal is still ok', async () => {
    const file = join(await freshDir(), 'auth', 'portal.json');
    await savePortalAuth(nodeFS, file, FULL);
    expect((await removePortalAuth(nodeFS, file)).ok).toBe(true);
    expect(await loadPortalAuth(nodeFS, file)).toBeNull();
    expect((await removePortalAuth(nodeFS, file)).ok).toBe(true);
  });

  it('reports an io error naming the path and code, never a token', async () => {
    const dir = await freshDir();
    await writeFile(join(dir, 'blocker'), 'x');
    const file = join(dir, 'blocker', 'portal.json');
    const saved = await savePortalAuth(nodeFS, file, FULL);
    expect(saved.ok).toBe(false);
    if (saved.ok) return;
    expect(saved.error.kind).toBe('io');
    expect(saved.error.message).toContain(file);
    expect(saved.error.message).toMatch(/ENOTDIR|EEXIST/);
    expect(saved.error.message).not.toContain(FULL.accessToken);
    expect(saved.error.message).not.toContain('refresh-1');
  });

  it.runIf(isPOSIX)('tightens an existing auth dir that was looser', async () => {
    const dir = await freshDir();
    await mkdir(join(dir, 'auth'), { mode: 0o755 });
    await chmod(join(dir, 'auth'), 0o755);
    await savePortalAuth(nodeFS, join(dir, 'auth', 'portal.json'), FULL);
    expect(statSync(join(dir, 'auth')).mode & 0o777).toBe(0o700);
  });

  it('tightens the dir before it writes the token into it', async () => {
    const { fs, settled } = recordingFS(new Set(['chmod']));
    await savePortalAuth(fs, join(await freshDir(), 'auth', 'portal.json'), FULL);
    expect(settled().indexOf('chmod')).toBeGreaterThanOrEqual(0);
    expect(settled().indexOf('chmod')).toBeLessThan(settled().indexOf('write'));
  });

  it('has removed the temp file by the time a failed save answers', async () => {
    const dir = await freshDir();
    await mkdir(join(dir, 'auth', 'portal.json'), { recursive: true });
    const { fs, settled } = recordingFS(new Set(['remove']));
    expect((await savePortalAuth(fs, join(dir, 'auth', 'portal.json'), FULL)).ok).toBe(false);
    expect(settled()).toContain('remove');
  });

  it('leaves no temp file when the rename fails', async () => {
    const dir = await freshDir();
    await mkdir(join(dir, 'auth', 'portal.json'), { recursive: true });
    const saved = await savePortalAuth(nodeFS, join(dir, 'auth', 'portal.json'), FULL);
    expect(saved.ok).toBe(false);
    expect(await readdir(join(dir, 'auth'))).toEqual(['portal.json']);
  });

  it('keeps one whole record when two saves race', async () => {
    const file = join(await freshDir(), 'auth', 'portal.json');
    const other = { ...FULL, accessToken: 'access-2', refreshToken: 'refresh-2' };
    const saved = await Promise.all([savePortalAuth(nodeFS, file, FULL), savePortalAuth(nodeFS, file, other)]);
    expect(saved.map((result) => result.ok)).toEqual([true, true]);
    expect(await readdir(join(file, '..'))).toEqual(['portal.json']);
    const loaded = await loadPortalAuth(nodeFS, file);
    expect([FULL, other]).toContainEqual(loaded);
  });

  it('reports a removal failure that is not a missing file', async () => {
    const dir = await freshDir();
    const removed = await removePortalAuth(nodeFS, dir);
    expect(removed.ok).toBe(false);
  });
});

describe('isUsableFor', () => {
  it('needs an auth issued for the same resource', () => {
    expect(isUsableFor(FULL, PORTAL)).toBe(true);
    expect(isUsableFor(FULL, 'https://other.example.com/mcp')).toBe(false);
    expect(isUsableFor(null, PORTAL)).toBe(false);
  });
});

describe('needsRefresh', () => {
  const now = 5_000_000;
  it('is true from the margin before expiry on', () => {
    expect(EXPIRY_MARGIN_MS).toBe(60_000);
    expect(needsRefresh({ ...FULL, expiresAtMS: now + 60_000 }, now)).toBe(true);
    expect(needsRefresh({ ...FULL, expiresAtMS: now + 60_001 }, now)).toBe(false);
    expect(needsRefresh({ ...FULL, expiresAtMS: now - 1 }, now)).toBe(true);
  });
  it('is false when the token has no expiry', () => {
    expect(needsRefresh({ ...FULL, expiresAtMS: null }, now)).toBe(false);
  });
});
