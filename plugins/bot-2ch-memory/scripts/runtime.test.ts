import { execFileSync } from 'node:child_process';
import { mkdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { makeRepo, REPO_KEY, tempDir } from './hook.fixture.ts';
import { createNodeProcess, nodeFS } from './platform-node.ts';
import { PROJECT_CACHE_MS } from './project-cache.ts';
import type { ProjectIO } from './project.ts';
import { configFileOf, dataDirOf, isRecallSource, loadGate, parseConfigFile } from './runtime.ts';

const io: ProjectIO = { run: createNodeProcess().run, fs: nodeFS, now: Date.now };

describe('dataDirOf', () => {
  it('prefers CLAUDE_PLUGIN_DATA, then PLUGIN_DATA, then ~/.config/bot-2ch/data', () => {
    expect(dataDirOf({ CLAUDE_PLUGIN_DATA: '/c', PLUGIN_DATA: '/p' }, '/home/u')).toBe('/c');
    expect(dataDirOf({ CLAUDE_PLUGIN_DATA: '', PLUGIN_DATA: '/p' }, '/home/u')).toBe('/p');
    expect(dataDirOf({ PLUGIN_DATA: '' }, '/home/u')).toBe('/home/u/.config/bot-2ch/data');
  });
});

describe('configFileOf', () => {
  it('is ~/.config/bot-2ch/memory.json', () => {
    expect(configFileOf('/home/u')).toBe('/home/u/.config/bot-2ch/memory.json');
  });
});

describe('parseConfigFile', () => {
  it('reads the JSON of the file', () => {
    expect(parseConfigFile('{"url":"https://bbs.example.com"}')).toEqual({ url: 'https://bbs.example.com' });
  });

  it('reads a broken file as {}', () => {
    expect(parseConfigFile('{')).toEqual({});
  });
});

describe('isRecallSource', () => {
  it.each(['startup', 'resume', 'clear', 'compact', undefined])('recalls on %s', (source) => {
    expect(isRecallSource(source)).toBe(true);
  });

  it('does not recall on another source', () => {
    expect(isRecallSource('other')).toBe(false);
  });
});

// Inside a git hook GIT_DIR points at this repository; the temp repos must be the ones git reads.
const GIT_ENV = ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE', 'GIT_COMMON_DIR'];

describe('loadGate', () => {
  const dirs = { home: '', repo: '' };
  beforeEach(() => {
    GIT_ENV.forEach((name) => vi.stubEnv(name, undefined));
    dirs.home = tempDir('bot2ch-home-');
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    [dirs.home, dirs.repo].forEach((dir) => rmSync(dir, { recursive: true, force: true }));
  });
  // A generous git deadline: these cases are not about the deadline, and a loaded machine crosses 1.5 s (issue #23).
  const env = { BOT2CH_URL: 'https://bbs.example.com', CLAUDE_PLUGIN_DATA: '/data', BOT2CH_MEMORY_GIT_TIMEOUT_MS: '15000' };

  // A git that takes 2 s on its first call only: the later calls of one read fit in what is left of the deadline.
  const slowGit = (): string => {
    const realGit = execFileSync('sh', ['-c', 'command -v git'], { encoding: 'utf8' }).trim();
    const bin = tempDir('bot2ch-bin-');
    writeFileSync(join(bin, 'git'), `#!/bin/sh\ncase "$1" in\n  rev-parse) /bin/sleep 2 ;;\nesac\nexec ${realGit} "$@"\n`, { mode: 0o755 });
    vi.stubEnv('PATH', bin);
    return bin;
  };

  it('passes BOT2CH_MEMORY_GIT_TIMEOUT_MS to git: a git that takes 2 s is unknown by default and records with the longer deadline', async () => {
    dirs.repo = makeRepo(true);
    const bin = slowGit();
    const { BOT2CH_MEMORY_GIT_TIMEOUT_MS: _slow, ...defaultDeadline } = env;
    expect(await loadGate(io, defaultDeadline, dirs.home, dirs.repo)).toEqual({ kind: 'unknown', reason: expect.stringMatching(/^timed out: .*rev-parse/) });
    expect((await loadGate(io, env, dirs.home, dirs.repo)).kind).toBe('recorded');
    rmSync(bin, { recursive: true, force: true });
  });

  // The flush child runs detached, so it can wait for a git slowed by a cold start; the env still wins over its default.
  it('takes the fallback deadline from gitTimeoutMS when the env sets none', async () => {
    dirs.repo = makeRepo(true);
    const bin = slowGit();
    const { BOT2CH_MEMORY_GIT_TIMEOUT_MS: _slow, ...defaultDeadline } = env;
    expect((await loadGate(io, defaultDeadline, dirs.home, dirs.repo, undefined, { gitTimeoutMS: 15000 })).kind).toBe('recorded');
    expect((await loadGate(io, { ...env, BOT2CH_MEMORY_GIT_TIMEOUT_MS: '100' }, dirs.home, dirs.repo, undefined, { gitTimeoutMS: 15000 })).kind).toBe('unknown');
    rmSync(bin, { recursive: true, force: true });
  });

  it('is unknown, not off, when the cached read asks git and git fails', async () => {
    dirs.repo = makeRepo(true);
    const bin = slowGit();
    const cached = { ...env, CLAUDE_PLUGIN_DATA: tempDir('bot2ch-data-'), BOT2CH_MEMORY_GIT_TIMEOUT_MS: '100' };
    expect((await loadGate(io, cached, dirs.home, dirs.repo, 0)).kind).toBe('unknown');
    rmSync(bin, { recursive: true, force: true });
    rmSync(cached.CLAUDE_PLUGIN_DATA, { recursive: true, force: true });
  });

  it('is off without a board URL', async () => {
    dirs.repo = makeRepo(true);
    expect(await loadGate(io, { BOT2CH_MEMORY_GIT_TIMEOUT_MS: '15000' }, dirs.home, dirs.repo)).toEqual({ kind: 'off' });
  });

  it("is unknown, with git's reason, when git cannot run in the cwd", async () => {
    dirs.repo = tempDir('bot2ch-repo-');
    expect(await loadGate(io, env, dirs.home, join(dirs.repo, 'missing'))).toEqual({ kind: 'unknown', reason: expect.stringContaining('ENOENT') });
  });

  it('names the project it does not record', async () => {
    dirs.repo = makeRepo(false);
    expect(await loadGate(io, env, dirs.home, dirs.repo)).toEqual({ kind: 'notRecorded', key: REPO_KEY });
  });

  it('opens for a project with the marker', async () => {
    dirs.repo = makeRepo(true);
    const gate = await loadGate(io, env, dirs.home, dirs.repo);
    expect(gate).toEqual({
      kind: 'recorded',
      key: REPO_KEY,
      root: realpathSync(dirs.repo),
      agent: 'claude-code',
      dataDir: '/data',
      config: expect.objectContaining({ url: 'https://bbs.example.com', name: 'claude-code' }),
    });
  });

  // The hook passes maxAgeMS so that git runs once per cwd and not on every event; the flush child passes none.
  it('answers from the project cache within maxAgeMS, and asks git without it', async () => {
    dirs.repo = makeRepo(true);
    const cached = { ...env, CLAUDE_PLUGIN_DATA: tempDir('bot2ch-data-') };
    expect((await loadGate(io, cached, dirs.home, dirs.repo, 0)).kind).toBe('recorded');
    rmSync(join(dirs.repo, '.bot2ch-memory'));
    expect((await loadGate(io, cached, dirs.home, dirs.repo, PROJECT_CACHE_MS)).kind).toBe('recorded');
    expect((await loadGate(io, cached, dirs.home, dirs.repo)).kind).toBe('notRecorded');
    rmSync(cached.CLAUDE_PLUGIN_DATA, { recursive: true, force: true });
  });

  // The flush child posts on git's own answer and leaves the cache to the hooks.
  it('does not fill the project cache without maxAgeMS', async () => {
    dirs.repo = makeRepo(true);
    const cached = { ...env, CLAUDE_PLUGIN_DATA: tempDir('bot2ch-data-') };
    expect((await loadGate(io, cached, dirs.home, dirs.repo)).kind).toBe('recorded');
    rmSync(join(dirs.repo, '.bot2ch-memory'));
    expect((await loadGate(io, cached, dirs.home, dirs.repo, PROJECT_CACHE_MS)).kind).toBe('notRecorded');
    rmSync(cached.CLAUDE_PLUGIN_DATA, { recursive: true, force: true });
  });

  it('reads the config file under the home directory', async () => {
    dirs.repo = makeRepo(false);
    mkdirSync(join(dirs.home, '.config', 'bot-2ch'), { recursive: true });
    writeFileSync(join(dirs.home, '.config', 'bot-2ch', 'memory.json'), JSON.stringify({ url: 'https://bbs.example.com', include: ['example.com/o/*'] }));
    const gate = await loadGate(io, { PLUGIN_ROOT: '/p', BOT2CH_MEMORY_GIT_TIMEOUT_MS: '15000' }, dirs.home, dirs.repo);
    expect(gate).toEqual({
      kind: 'recorded',
      key: REPO_KEY,
      root: realpathSync(dirs.repo),
      agent: 'codex',
      dataDir: join(dirs.home, '.config', 'bot-2ch', 'data'),
      config: expect.objectContaining({ name: 'codex' }),
    });
  });
});
