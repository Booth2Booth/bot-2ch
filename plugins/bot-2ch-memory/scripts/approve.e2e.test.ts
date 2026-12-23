import { execFile } from 'node:child_process';
import { readdirSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { makeRepo, tempDir } from './hook.fixture.ts';

const APPROVE_PATH = fileURLToPath(new URL('./approve.ts', import.meta.url));

const dirs = { home: '', data: '', repo: '' };
beforeEach(() => {
  dirs.home = tempDir('bot2ch-home-');
  dirs.data = tempDir('bot2ch-data-');
  dirs.repo = makeRepo(true);
});
afterEach(() => {
  for (const dir of Object.values(dirs)) rmSync(dir, { recursive: true, force: true });
});

// Only PATH and a fresh HOME (USERPROFILE on Windows), as in login.e2e.test.ts.
const runApprove = (args: readonly string[]): Promise<{ readonly code: number; readonly stdout: string; readonly stderr: string }> =>
  new Promise((resolve) => {
    const env = { PATH: process.env['PATH'] ?? '', HOME: dirs.home, USERPROFILE: dirs.home };
    const child = execFile(process.execPath, [APPROVE_PATH, ...args], { cwd: dirs.repo, env }, (error, stdout, stderr) => resolve({ code: error === null ? 0 : Number(error.code), stdout, stderr }));
    child.stdin?.end('y\n');
  });

describe('approve.ts', () => {
  it('refuses a yes that comes through a pipe', async () => {
    expect(await runApprove(['--data-dir', dirs.data, '--key=example.com/o/r'])).toEqual({
      code: 1,
      stdout: '',
      stderr: 'bot-2ch-memory: 端末がないので承認できません。自分のターミナルで実行してください\n',
    });
    expect(readdirSync(dirs.data)).toEqual([]);
  });

  it('prints the usage without a data dir', async () => {
    const run = await runApprove([]);
    expect([run.code, run.stderr]).toEqual([1, expect.stringContaining('使い方: ')]);
  });
});
