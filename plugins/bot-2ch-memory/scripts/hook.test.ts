import { existsSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { baseEnv, exitProbe, lingerProbe, makeRepo, REPO_KEY, runHook, slowClock, tempDir, withProbes } from './hook.fixture.ts';
import { notRecordedNotice, unapprovedNotice } from './recall.ts';

// Nothing listens here: a hook that reached the network would fail, not hang.
const DEAD_URL = 'http://127.0.0.1:9';

const APPROVE_SCRIPT = fileURLToPath(new URL('./approve.ts', import.meta.url));

const dirs = { home: '', data: '', repo: '' };
beforeEach(() => {
  dirs.home = tempDir('bot2ch-home-');
  dirs.data = tempDir('bot2ch-data-');
  dirs.repo = makeRepo(false);
});
afterEach(() => {
  [dirs.home, dirs.data, dirs.repo].forEach((dir) => rmSync(dir, { recursive: true, force: true }));
});

// A loaded machine crosses the hook's 1.5 s git deadline, and a hook whose git ran past it prints nothing (issue #125).
const PATIENT_GIT = { BOT2CH_MEMORY_GIT_TIMEOUT_MS: '20000' };

const env = (extra: Readonly<Record<string, string>> = {}) => ({ ...baseEnv(dirs.home, dirs.data), ...slowClock(dirs.home), ...PATIENT_GIT, BOT2CH_URL: DEAD_URL, ...extra });

const sessionStart = (extra: object = {}): string => JSON.stringify({ hook_event_name: 'SessionStart', session_id: 's1', cwd: dirs.repo, source: 'startup', ...extra });

describe('hook.ts fails open on whatever stdin brings', () => {
  it.each([
    ['empty', ''],
    ['broken JSON', '{'],
  ])('exits 0 and prints nothing for %s input', async (_label, stdin) => {
    expect(await runHook(stdin, env())).toEqual({ code: 0, stdout: '' });
  });

  it('drops a 10 MiB input instead of reading it as an event', async () => {
    const huge = sessionStart({ pad: 'x'.repeat(10 * 1024 * 1024) });
    expect(await runHook(huge, env())).toEqual({ code: 0, stdout: '' });
  });
});

describe('hook.ts stops on its own', () => {
  // Windows aborts a process.exit made while fetch's handles are closing (0xC0000409), so a run lets the loop drain.
  it.each([
    ['prints', () => sessionStart(), `${notRecordedNotice(REPO_KEY)}\n`],
    ['prints nothing', () => JSON.stringify({ hook_event_name: 'UserPromptSubmit', session_id: 's1', cwd: dirs.repo, prompt: 'hello' }), ''],
    ['is disabled', () => sessionStart(), ''],
  ])('ends a run that %s without process.exit', async (label, input, stdout) => {
    const probe = exitProbe(dirs.home);
    const disabled: Readonly<Record<string, string>> = label === 'is disabled' ? { BOT2CH_MEMORY_DISABLED: '1' } : {};
    expect(await runHook(input(), { ...env(disabled), ...withProbes(slowClock(dirs.home), probe.env) })).toEqual({ code: 0, stdout });
    expect(probe.exits()).toBe(0);
  });

  // The hard stop is cleared once output starts; a handle left open after it must still not keep the hook alive.
  it('exits 0 by its 1.5 s stop after it printed even when a handle stays open', async () => {
    const probe = exitProbe(dirs.home);
    const probes = withProbes(slowClock(dirs.home), probe.env, lingerProbe(dirs.home));
    expect(await runHook(sessionStart(), { ...env(), ...probes })).toEqual({ code: 0, stdout: `${notRecordedNotice(REPO_KEY)}\n` });
    expect(probe.stops()).toEqual([1500]);
  });

  // In real time, on a clock nobody sets back: the stop that fired is named by the delay it was armed with, so no upper bound depends on the load.
  it('exits 0 by its 4 s stop when stdin never closes', async () => {
    const probe = exitProbe(dirs.home);
    const started = performance.now();
    expect(await runHook(null, { ...env(), ...probe.env })).toEqual({ code: 0, stdout: '' });
    expect(probe.stops()).toEqual([4000]);
    expect(performance.now() - started).toBeGreaterThanOrEqual(3900);
  });
});

describe('hook.ts gates', () => {
  // Claude Code records through the mod (hooks/mod.ts); a command hook it still ran would record the turn twice.
  it('does nothing for Claude Code, which runs no PLUGIN_ROOT', async () => {
    const claudeEnv = { PATH: process.env['PATH'] ?? '', HOME: dirs.home, USERPROFILE: dirs.home, CLAUDE_PLUGIN_DATA: dirs.data, BOT2CH_URL: DEAD_URL, ...PATIENT_GIT };
    expect(await runHook(sessionStart(), claudeEnv)).toEqual({ code: 0, stdout: '' });
  });

  it('prints only the not-recorded notice at SessionStart in a project without the marker', async () => {
    expect(await runHook(sessionStart(), env())).toEqual({ code: 0, stdout: `${notRecordedNotice(REPO_KEY)}\n` });
  });

  it('prints only how the person can approve at SessionStart in a project with the marker alone', async () => {
    writeFileSync(join(dirs.repo, '.bot2ch-memory'), '');
    expect(await runHook(sessionStart(), env({ BOT2CH_MEMORY_GIT_TIMEOUT_MS: '20000' }))).toEqual({ code: 0, stdout: `${unapprovedNotice(REPO_KEY, APPROVE_SCRIPT, dirs.data)}\n` });
    const prompt = JSON.stringify({ hook_event_name: 'UserPromptSubmit', session_id: 's1', cwd: dirs.repo, prompt: 'hello' });
    expect(await runHook(prompt, env({ BOT2CH_MEMORY_GIT_TIMEOUT_MS: '20000' }))).toEqual({ code: 0, stdout: '' });
    expect(existsSync(join(dirs.data, 'spool'))).toBe(false);
  });

  it('prints nothing for the other events in a project without the marker', async () => {
    const prompt = JSON.stringify({ hook_event_name: 'UserPromptSubmit', session_id: 's1', cwd: dirs.repo, prompt: 'hello' });
    expect(await runHook(prompt, env())).toEqual({ code: 0, stdout: '' });
  });

  it('does nothing when BOT2CH_MEMORY_DISABLED=1', async () => {
    expect(await runHook(sessionStart(), env({ BOT2CH_MEMORY_DISABLED: '1' }))).toEqual({ code: 0, stdout: '' });
  });

  it('stays silent when no board URL is configured', async () => {
    expect(await runHook(sessionStart(), baseEnv(dirs.home, dirs.data))).toEqual({ code: 0, stdout: '' });
  });

  // An unknown gate is off for the hook: it must stay fast and say nothing it cannot back.
  // The hook finds git on PATH, where Windows starts only an .exe, never this /bin/sh script (#59).
  it.skipIf(process.platform === 'win32')('stays silent at SessionStart when git runs past its deadline', async () => {
    const bin = tempDir('bot2ch-bin-');
    writeFileSync(join(bin, 'git'), '#!/bin/sh\n/bin/sleep 2\n', { mode: 0o755 });
    expect(await runHook(sessionStart(), env({ PATH: bin, BOT2CH_MEMORY_GIT_TIMEOUT_MS: '100' }))).toEqual({ code: 0, stdout: '' });
    rmSync(bin, { recursive: true, force: true });
  });
});
