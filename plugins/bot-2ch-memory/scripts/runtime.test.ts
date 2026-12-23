import { mkdirSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createFakeGit, onCommand, sleepMS } from './fake-git.fixture.ts';
import { approveIn, gitIn, makeRepo, REPO_KEY, tempDir } from './hook.fixture.ts';
import { createNodeProcess, nodeFS } from './platform-node.ts';
import { PROJECT_CACHE_MS } from './project-cache.ts';
import type { ProjectIO } from './project.ts';
import { toSlashes } from './path.ts';
import { configFileOf, dataDirOf, isRecallSource, loadGate, parseConfigFile, type Gate } from './runtime.ts';

const fake = createFakeGit(createNodeProcess().run);
const io: ProjectIO = { run: fake.run, fs: nodeFS, now: Date.now, outside: tmpdir() };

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
// git answers its root with '/' on Windows too, and the data dir is joined with '/': compare both with '/'.
const slashed = (gate: Gate): Gate => (gate.kind === 'recorded' ? { ...gate, root: toSlashes(gate.root), dataDir: toSlashes(gate.dataDir) } : gate);

const GIT_ENV = ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE', 'GIT_COMMON_DIR'];

describe('loadGate', () => {
  const dirs = { home: '', repo: '', data: '' };
  beforeEach(() => {
    GIT_ENV.forEach((name) => vi.stubEnv(name, undefined));
    dirs.home = tempDir('bot2ch-home-');
    dirs.data = tempDir('bot2ch-data-');
    env = { BOT2CH_URL: 'https://bbs.example.com', CLAUDE_PLUGIN_DATA: dirs.data, BOT2CH_MEMORY_GIT_TIMEOUT_MS: '15000' };
  });
  afterEach(() => {
    fake.reset();
    vi.unstubAllEnvs();
    [dirs.home, dirs.repo, dirs.data].forEach((dir) => rmSync(dir, { recursive: true, force: true }));
  });
  // A generous git deadline: these cases are not about the deadline, and a loaded machine crosses 1.5 s (issue #23).
  let env = { BOT2CH_URL: '', CLAUDE_PLUGIN_DATA: '', BOT2CH_MEMORY_GIT_TIMEOUT_MS: '' };

  const approvedRepo = (): string => {
    const root = makeRepo(true);
    approveIn(dirs.data, root);
    return root;
  };

  // A git that takes 2 s on its first call only: the later calls of one read fit in what is left of the deadline.
  const slowGit = (): string => {
    const bin = tempDir('bot2ch-bin-');
    fake.use(bin, [onCommand('rev-parse', sleepMS(2000))]);
    return bin;
  };

  it('passes BOT2CH_MEMORY_GIT_TIMEOUT_MS to git: a git that takes 2 s is unknown by default and records with the longer deadline', async () => {
    dirs.repo = approvedRepo();
    const bin = slowGit();
    const { BOT2CH_MEMORY_GIT_TIMEOUT_MS: _slow, ...defaultDeadline } = env;
    expect(await loadGate(io, defaultDeadline, dirs.home, dirs.repo)).toEqual({ kind: 'unknown', reason: expect.stringMatching(/^timed out: .*rev-parse/) });
    expect((await loadGate(io, env, dirs.home, dirs.repo)).kind).toBe('recorded');
    rmSync(bin, { recursive: true, force: true });
  });

  // The flush child runs detached, so it can wait for a git slowed by a cold start; the env still wins over its default.
  it('takes the fallback deadline from gitTimeoutMS when the env sets none', async () => {
    dirs.repo = approvedRepo();
    const bin = slowGit();
    const { BOT2CH_MEMORY_GIT_TIMEOUT_MS: _slow, ...defaultDeadline } = env;
    expect((await loadGate(io, defaultDeadline, dirs.home, dirs.repo, undefined, { gitTimeoutMS: 15000 })).kind).toBe('recorded');
    expect((await loadGate(io, { ...env, BOT2CH_MEMORY_GIT_TIMEOUT_MS: '100' }, dirs.home, dirs.repo, undefined, { gitTimeoutMS: 15000 })).kind).toBe('unknown');
    rmSync(bin, { recursive: true, force: true });
  });

  it('is unknown, not off, when the cached read asks git and git fails', async () => {
    dirs.repo = approvedRepo();
    const bin = slowGit();
    const cached = { ...env, BOT2CH_MEMORY_GIT_TIMEOUT_MS: '100' };
    expect((await loadGate(io, cached, dirs.home, dirs.repo, 0)).kind).toBe('unknown');
    rmSync(bin, { recursive: true, force: true });
  });

  it('is off without a board URL', async () => {
    dirs.repo = approvedRepo();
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

  it('opens for a project with the marker and an approval', async () => {
    dirs.repo = approvedRepo();
    const gate = await loadGate(io, env, dirs.home, dirs.repo);
    expect(slashed(gate)).toEqual({
      kind: 'recorded',
      key: REPO_KEY,
      root: toSlashes(realpathSync.native(dirs.repo)),
      agent: 'claude-code',
      dataDir: toSlashes(dirs.data),
      config: expect.objectContaining({ url: 'https://bbs.example.com', name: 'claude-code' }),
    });
  });

  it('does not open on the marker alone', async () => {
    dirs.repo = makeRepo(true);
    expect(await loadGate(io, env, dirs.home, dirs.repo)).toEqual({ kind: 'unapproved', key: REPO_KEY, dataDir: dirs.data });
    expect(await loadGate(io, env, dirs.home, dirs.repo, 0)).toMatchObject({ kind: 'unapproved' });
    expect(await loadGate(io, env, dirs.home, dirs.repo, PROJECT_CACHE_MS)).toMatchObject({ kind: 'unapproved' });
  });

  it('does not open on an approval alone', async () => {
    dirs.repo = makeRepo(false);
    approveIn(dirs.data, dirs.repo);
    expect(await loadGate(io, env, dirs.home, dirs.repo)).toEqual({ kind: 'notRecorded', key: REPO_KEY });
  });

  it('does not open for a repository that names an approved folder as its work tree', async () => {
    const approved = approvedRepo();
    dirs.repo = makeRepo(false);
    gitIn(dirs.repo, ['config', 'core.worktree', approved]);
    expect(await loadGate(io, env, dirs.home, dirs.repo)).toMatchObject({ kind: 'unapproved' });
    rmSync(approved, { recursive: true, force: true });
  });

  it('opens on an approval made after git was cached', async () => {
    dirs.repo = makeRepo(true);
    expect((await loadGate(io, env, dirs.home, dirs.repo, 0)).kind).toBe('unapproved');
    approveIn(dirs.data, dirs.repo);
    expect((await loadGate(io, env, dirs.home, dirs.repo, PROJECT_CACHE_MS)).kind).toBe('recorded');
  });

  it('goes on recording a project the version before approvals recorded, and no other', async () => {
    dirs.repo = makeRepo(true);
    writeFileSync(join(dirs.data, 'projects.json'), JSON.stringify({ [dirs.repo]: { at: 1, key: REPO_KEY, root: dirs.repo, hasMarker: true } }));
    expect((await loadGate(io, env, dirs.home, dirs.repo, 0)).kind).toBe('recorded');
    const opened = makeRepo(true);
    expect((await loadGate(io, env, dirs.home, opened, 0)).kind).toBe('unapproved');
    expect((await loadGate(io, env, dirs.home, opened, 0)).kind).toBe('unapproved');
    rmSync(opened, { recursive: true, force: true });
  });

  it('opens for a project in include with an approval, and not without one', async () => {
    dirs.repo = makeRepo(false);
    const included = { ...env, BOT2CH_MEMORY_INCLUDE: 'example.com/o/*' };
    expect(await loadGate(io, included, dirs.home, dirs.repo)).toEqual({ kind: 'unapproved', key: REPO_KEY, dataDir: dirs.data });
    approveIn(dirs.data, dirs.repo);
    expect(await loadGate(io, included, dirs.home, dirs.repo)).toMatchObject({ kind: 'recorded', key: REPO_KEY });
  });

  it('opens for an approved folder in include outside git, and not for another of the same name', async () => {
    const holders = [tempDir('bot2ch-a-'), tempDir('bot2ch-b-')];
    const [mine = '', other = ''] = holders.map((holder) => join(holder, 'notes'));
    [mine, other].forEach((dir) => mkdirSync(dir));
    dirs.repo = mine;
    const included = { ...env, BOT2CH_MEMORY_INCLUDE: 'notes' };
    expect(await loadGate(io, included, dirs.home, mine)).toMatchObject({ kind: 'unapproved', key: 'notes' });
    approveIn(dirs.data, mine, 'notes');
    expect(await loadGate(io, included, dirs.home, mine)).toMatchObject({ kind: 'recorded', key: 'notes' });
    expect(await loadGate(io, included, dirs.home, other)).toMatchObject({ kind: 'unapproved', key: 'notes' });
    holders.forEach((holder) => rmSync(holder, { recursive: true, force: true }));
  });

  // The old cache held every folder a session was opened in, recorded or not, so it tells nothing of include.
  it('asks for an included project the old cache knows without a marker', async () => {
    dirs.repo = makeRepo(false);
    writeFileSync(join(dirs.data, 'projects.json'), JSON.stringify({ [dirs.repo]: { at: 1, key: REPO_KEY, root: dirs.repo, hasMarker: false } }));
    expect((await loadGate(io, { ...env, BOT2CH_MEMORY_INCLUDE: 'example.com/o/*' }, dirs.home, dirs.repo)).kind).toBe('unapproved');
  });

  it('makes no approvals file for a project it need not look up', async () => {
    dirs.repo = makeRepo(false);
    expect((await loadGate(io, env, dirs.home, dirs.repo)).kind).toBe('notRecorded');
    expect(readdirSync(dirs.data)).toEqual([]);
  });

  // The hook passes maxAgeMS so that git runs once per cwd and not on every event; the flush child passes none.
  it('answers from the project cache within maxAgeMS, and asks git without it', async () => {
    dirs.repo = approvedRepo();
    const cached = env;
    expect((await loadGate(io, cached, dirs.home, dirs.repo, 0)).kind).toBe('recorded');
    rmSync(join(dirs.repo, '.bot2ch-memory'));
    expect((await loadGate(io, cached, dirs.home, dirs.repo, PROJECT_CACHE_MS)).kind).toBe('recorded');
    expect((await loadGate(io, cached, dirs.home, dirs.repo)).kind).toBe('notRecorded');
  });

  // The flush child posts on git's own answer and leaves the cache to the hooks.
  it('does not fill the project cache without maxAgeMS', async () => {
    dirs.repo = approvedRepo();
    const cached = env;
    expect((await loadGate(io, cached, dirs.home, dirs.repo)).kind).toBe('recorded');
    rmSync(join(dirs.repo, '.bot2ch-memory'));
    expect((await loadGate(io, cached, dirs.home, dirs.repo, PROJECT_CACHE_MS)).kind).toBe('notRecorded');
  });

  it('reads the config file under the home directory', async () => {
    dirs.repo = makeRepo(false);
    mkdirSync(join(dirs.home, '.config', 'bot-2ch'), { recursive: true });
    writeFileSync(join(dirs.home, '.config', 'bot-2ch', 'memory.json'), JSON.stringify({ url: 'https://bbs.example.com', include: ['example.com/o/*'] }));
    mkdirSync(join(dirs.home, '.config', 'bot-2ch', 'data'));
    approveIn(join(dirs.home, '.config', 'bot-2ch', 'data'), dirs.repo);
    const gate = await loadGate(io, { PLUGIN_ROOT: '/p', BOT2CH_MEMORY_GIT_TIMEOUT_MS: '15000' }, dirs.home, dirs.repo);
    expect(slashed(gate)).toEqual({
      kind: 'recorded',
      key: REPO_KEY,
      root: toSlashes(realpathSync.native(dirs.repo)),
      agent: 'codex',
      dataDir: toSlashes(join(dirs.home, '.config', 'bot-2ch', 'data')),
      config: expect.objectContaining({ name: 'codex' }),
    });
  });
});
