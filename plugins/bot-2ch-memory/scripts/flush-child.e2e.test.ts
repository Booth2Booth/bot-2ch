import { spawn } from 'node:child_process';
import { readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { nodeFS } from './platform-node.ts';
import { approveIn, baseEnv, exitProbe, makeRepo, REPO_KEY, tempDir } from './hook.fixture.ts';
import { lastFlushFileOf, readLastFlush } from './last-flush.ts';
import { appendEvent, claim, restore } from './spool.ts';

const FLUSH_CHILD = fileURLToPath(new URL('./flush-child.ts', import.meta.url));

// Nothing listens here: a child that got past the gate would fail its post, not hang.
const DEAD_URL = 'http://127.0.0.1:9';

const runChild = (args: readonly string[], env: Readonly<Record<string, string>>): Promise<number | null> =>
  new Promise((resolve) => {
    const child = spawn(process.execPath, [FLUSH_CHILD, ...args], { env, stdio: 'ignore' });
    child.on('close', resolve);
  });

const dirs = { home: '', data: '', repo: '', bin: '' };
beforeEach(() => {
  dirs.home = tempDir('bot2ch-home-');
  dirs.data = tempDir('bot2ch-data-');
  dirs.repo = makeRepo(true);
  approveIn(dirs.data, dirs.repo);
  dirs.bin = tempDir('bot2ch-bin-');
});
afterEach(() => {
  Object.values(dirs).forEach((dir) => rmSync(dir, { recursive: true, force: true }));
});

const spoolNames = (): readonly string[] => readdirSync(join(dirs.data, 'spool')).toSorted();
const lastFlush = () => readLastFlush(readFileSync(lastFlushFileOf(dirs.data), 'utf8'));

// A batch an earlier Stop could not post: claimed, then put back as pending.
const parkBatch = async (): Promise<void> => {
  await appendEvent(nodeFS, dirs.data, 'session-1234', REPO_KEY, { kind: 'prompt', text: 'hello' });
  const claimed = await claim(nodeFS, dirs.data, 'session-1234', REPO_KEY, Date.now);
  if (!claimed.ok || claimed.value === null) throw new Error('nothing claimed');
  await restore(nodeFS, dirs.data, claimed.value.batchID, REPO_KEY, { sessionID: 'session-1234', bytes: claimed.value.bytes });
};

describe('flush-child.ts leaves a record of how it ended', () => {
  // The child finds git on PATH, where Windows starts only an .exe, never this /bin/sh script (#59).
  it.skipIf(process.platform === 'win32')('writes git-failed and leaves the pending batch alone when git runs past its deadline', async () => {
    await parkBatch();
    const parked = spoolNames();
    expect(parked).toEqual([expect.stringMatching(/^pending-/)]);
    writeFileSync(join(dirs.bin, 'git'), '#!/bin/sh\n/bin/sleep 2\n', { mode: 0o755 });
    const env = { ...baseEnv(dirs.home, dirs.data), PATH: dirs.bin, BOT2CH_URL: DEAD_URL, BOT2CH_MEMORY_GIT_TIMEOUT_MS: '100' };
    expect(await runChild(['session-1234', dirs.repo], env)).toBe(0);
    expect(lastFlush()).toEqual({ v: 1, at: expect.any(String), writer: 'flush-child', outcome: 'git-failed', reason: expect.stringMatching(/^git: timed out: /), session: 'session-' });
    expect(spoolNames()).toEqual(parked);
  });

  // Through the real flush: the record shows the outcome flushBatches reached and the error of the last call.
  it('writes failed with the error kind and puts the batch back when the board is unreachable', async () => {
    await parkBatch();
    const env = { ...baseEnv(dirs.home, dirs.data), BOT2CH_URL: DEAD_URL, BOT2CH_MEMORY_GIT_TIMEOUT_MS: '20000' };
    const probe = exitProbe(dirs.home);
    expect(await runChild(['session-1234', dirs.repo], { ...env, ...probe.env })).toBe(0);
    expect(lastFlush()).toMatchObject({ outcome: 'failed', reason: expect.stringMatching(/^network; /), key: REPO_KEY, posted: 0 });
    // A run that ends on its own lets the loop drain: Windows aborts a process.exit made while fetch's handles close.
    expect(probe.exits()).toBe(0);
    expect(spoolNames()).toEqual([expect.stringMatching(/^pending-/)]);
  });

  // The fake claude is a /bin/sh script, which Windows cannot start (the kind of #59).
  it.skipIf(process.platform === 'win32')('asks claude -p for the summary when the summarizer is claude', async () => {
    await parkBatch();
    const asked = join(dirs.bin, 'asked.txt');
    writeFileSync(join(dirs.bin, 'claude'), `#!/bin/sh\ncat > '${asked}'\necho '**依頼**: 要約'\n`, { mode: 0o755 });
    const env = { ...baseEnv(dirs.home, dirs.data), PATH: `${dirs.bin}:${process.env['PATH'] ?? ''}`, BOT2CH_URL: DEAD_URL, BOT2CH_MEMORY_SUMMARIZER: 'claude', BOT2CH_MEMORY_GIT_TIMEOUT_MS: '20000' };
    expect(await runChild(['session-1234', dirs.repo], env)).toBe(0);
    expect(readFileSync(asked, 'utf8')).toContain('hello');
  });

  it('writes bad-args when it is started without a session and a cwd', async () => {
    expect(await runChild([], { ...baseEnv(dirs.home, dirs.data), BOT2CH_URL: DEAD_URL })).toBe(0);
    expect(lastFlush()).toMatchObject({ outcome: 'bad-args' });
  });
});
