import { execFile } from 'node:child_process';
import { rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { afterEach, describe, expect, it } from 'vitest';

import { tempDir } from './hook.fixture.ts';

const LOGIN_PATH = fileURLToPath(new URL('./login.ts', import.meta.url));
const PORTAL = 'https://portal.example.com/mcp';

type LoginRun = { readonly code: number | null; readonly stdout: string; readonly stderr: string };

let homes: readonly string[] = [];
afterEach(() => {
  for (const home of homes) rmSync(home, { recursive: true, force: true });
  homes = [];
});

// Only PATH and a fresh HOME (USERPROFILE on Windows): this session's BOT2CH_* and CLAUDE_PLUGIN_* must not reach the script.
const runLogin = (args: readonly string[]): Promise<LoginRun> => {
  const home = tempDir('bot2ch-login-e2e-');
  homes = [...homes, home];
  return new Promise((resolve) => {
    execFile(process.execPath, [LOGIN_PATH, ...args], { env: { PATH: process.env['PATH'] ?? '', HOME: home, USERPROFILE: home } }, (error, stdout, stderr) => {
      resolve({ code: error === null ? 0 : Number(error.code), stdout, stderr });
    });
  });
};

describe('login.ts', () => {
  it('prints the status as one JSON line on stdout and exits 0', async () => {
    const run = await runLogin(['status', '--portal-url', PORTAL]);
    expect(run.code).toBe(0);
    expect(run.stdout.trimEnd().split('\n')).toHaveLength(1);
    expect(JSON.parse(run.stdout)).toEqual({ portalURL: PORTAL, loggedIn: false, hasRefreshToken: false });
    expect(run.stderr).toBe('');
  });

  it('prints the usage on stderr and exits 1 without arguments', async () => {
    const run = await runLogin([]);
    expect(run.code).toBe(1);
    expect(run.stdout).toBe('');
    expect(run.stderr).toContain('使い方: node login.ts <login|status|logout>');
  });
});
