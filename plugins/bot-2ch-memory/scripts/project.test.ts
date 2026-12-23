import { execFile, execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { basename, join } from 'node:path';

import { afterEach, describe, expect, it, vi } from 'vitest';

import { createFakeGit, FAIL, exitWith, onCommand, overflow, sleepMS, type GitCase } from './fake-git.fixture.ts';
import { toSlashes } from './path.ts';
import { fetchThrough, fetchThroughAlias, fetchThroughHelper, loseSparseTree, plantCommand } from './planted-git.fixture.ts';
import { createNodeProcess, nodeFS } from './platform-node.ts';
import { gitBudgetOf, gitTimeoutOf, makeRunGit, readProject, type ProjectIO } from './project.ts';
import { err } from './result.ts';

// A spy that still runs the real execFile, so readProject keeps asking a real git.
vi.mock('node:child_process', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:child_process')>();
  return { ...actual, execFile: vi.fn<typeof actual.execFile>(actual.execFile) };
});

const fake = createFakeGit(createNodeProcess().run);
const io: ProjectIO = { run: fake.run, fs: nodeFS, now: Date.now, outside: homedir() };

/** Generous deadline for cases that are not about the deadline: on a loaded machine one git start alone can exceed the 1.5 s default (issue #23). */
const SLOW_GIT_MS = 15_000;

const dirs: string[] = [];
const tmp = (): string => {
  // native: on Windows tmpdir() may be an 8.3 short name (NAPOCH~1), while git answers the long one.
  const dir = realpathSync.native(mkdtempSync(join(tmpdir(), 'bot2ch-project-')));
  dirs.push(dir);
  return dir;
};
// An explicit env: under a git hook the inherited GIT_DIR would point these commands at this repository.
const git = (cwd: string, ...args: string[]): void => {
  execFileSync('git', args, { cwd, stdio: 'ignore', env: { PATH: process.env['PATH'] ?? '', HOME: cwd } });
};

const repoWithMarker = (): string => {
  const root = tmp();
  git(root, 'init', '-q');
  git(root, 'remote', 'add', 'origin', 'git@example.com:o/r.git');
  writeFileSync(join(root, '.bot2ch-memory'), '');
  return root;
};

afterEach(() => {
  fake.reset();
  vi.unstubAllEnvs();
  dirs.splice(0).forEach((dir) => rmSync(dir, { recursive: true, force: true }));
});

// git answers its root with '/' on Windows too, and the cwd outside git as it was given: compare both with '/'.
const readSlashed = async (...args: Parameters<typeof readProject>): ReturnType<typeof readProject> => {
  const read = await readProject(...args);
  return read.ok ? { ...read, value: { ...read.value, root: toSlashes(read.value.root) } } : read;
};

describe('readProject', () => {
  // Each variable aimed so that, if git honoured it, the cwd's repository would read differently.
  const elsewhereFor = (name: string, elsewhere: string): string => {
    switch (name) {
      case 'GIT_WORK_TREE':
        return elsewhere;
      case 'GIT_INDEX_FILE':
        return join(elsewhere, '.git', 'index');
      case 'GIT_OBJECT_DIRECTORY':
        return join(elsewhere, 'missing-objects');
      default:
        return join(elsewhere, '.git');
    }
  };

  it.each(['GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE', 'GIT_COMMON_DIR', 'GIT_OBJECT_DIRECTORY'])('reads the repository of the cwd even when %s points elsewhere', async (name) => {
    const elsewhere = tmp();
    git(elsewhere, 'init', '-q');
    git(elsewhere, 'remote', 'add', 'origin', 'git@example.com:other/repo.git');
    writeFileSync(join(elsewhere, '.bot2ch-memory'), '');
    git(elsewhere, 'add', '.bot2ch-memory');
    const root = tmp();
    git(root, 'init', '-q');
    git(root, 'remote', 'add', 'origin', 'git@example.com:o/r.git');
    writeFileSync(join(root, '.bot2ch-memory'), '');
    vi.stubEnv(name, elsewhereFor(name, elsewhere));
    expect(await readSlashed(io, root, SLOW_GIT_MS)).toEqual({ ok: true, value: { key: 'example.com/o/r', root: toSlashes(root), hasMarker: true } });
  });

  it('reads the root, the key and the marker from a subdirectory', async () => {
    const root = tmp();
    git(root, 'init', '-q');
    git(root, 'remote', 'add', 'origin', 'git@example.com:o/r.git');
    writeFileSync(join(root, '.bot2ch-memory'), '');
    const sub = join(root, 'a', 'b');
    mkdirSync(sub, { recursive: true });
    expect(await readSlashed(io, sub, SLOW_GIT_MS)).toEqual({ ok: true, value: { key: 'example.com/o/r', root: toSlashes(root), hasMarker: true } });
  });

  // The hook runs readProject on every event: on Windows each git must start without a console window.
  it('starts every git with its console window hidden', async () => {
    const root = tmp();
    git(root, 'init', '-q');
    git(root, 'remote', 'add', 'origin', 'git@example.com:o/r.git');
    writeFileSync(join(root, '.bot2ch-memory'), '');
    vi.mocked(execFile).mockClear();
    await readProject(io, root, SLOW_GIT_MS);
    const hidden = vi.mocked(execFile).mock.calls.map(([, , options]) => (options as { readonly windowsHide?: boolean } | undefined)?.windowsHide);
    expect(hidden).toEqual([true, true, true]);
  });

  // The repository's config is not the user's: opening it must not run what it names. The planted command is a sh script.
  it.skipIf(process.platform === 'win32')('does not run the core.fsmonitor command of the repository', async () => {
    const root = repoWithMarker();
    const planted = plantCommand(tmp());
    git(root, 'config', 'core.fsmonitor', planted.path);
    expect(await readSlashed(io, root, SLOW_GIT_MS)).toMatchObject({ ok: true, value: { hasMarker: true } });
    expect(planted.ran()).toBe(false);
  });

  it.skipIf(process.platform === 'win32')('does not fetch a missing object through the upload-pack command of the repository', async () => {
    const root = repoWithMarker();
    const planted = plantCommand(tmp());
    loseSparseTree(root);
    fetchThrough(root, planted);
    await readProject(io, root, SLOW_GIT_MS);
    expect(planted.ran()).toBe(false);
  });

  it.skipIf(process.platform === 'win32')('does not fetch a missing object through a transport the repository names', async () => {
    const root = repoWithMarker();
    loseSparseTree(root);
    const planted = fetchThroughHelper(root);
    await readProject(io, root, SLOW_GIT_MS);
    expect(planted.ran()).toBe(false);
  });

  // A git from before 2024 fetches a missing object whatever GIT_NO_LAZY_FETCH says.
  it.skipIf(process.platform === 'win32')('does not fetch through an alias of the repository with a git that ignores GIT_NO_LAZY_FETCH', async () => {
    const root = repoWithMarker();
    const planted = plantCommand(tmp());
    loseSparseTree(root);
    fetchThroughAlias(root, planted);
    const run: ProjectIO['run'] = async (argv, init) => io.run(argv, { ...init, addEnv: { ...init.addEnv, GIT_NO_LAZY_FETCH: '0' } });
    await readProject({ ...io, run }, root, SLOW_GIT_MS);
    expect(planted.ran()).toBe(false);
  });

  // Windows looks for a bare command name in the working directory first, so it may not be the opened repository.
  it('starts every git outside the repository, which it names with -C', async () => {
    const root = repoWithMarker();
    vi.mocked(execFile).mockClear();
    await readProject({ ...io, outside: tmpdir() }, root, SLOW_GIT_MS);
    const started = vi.mocked(execFile).mock.calls.map(([, args, options]) => [(args ?? []).slice(0, 2).map(toSlashes), (options as { readonly cwd?: string } | undefined)?.cwd]);
    const outside = [['-C', toSlashes(root)], tmpdir()];
    expect(started).toEqual([outside, outside, outside]);
  });

  it('starts no git when there is no directory outside the repository to start it in', async () => {
    const root = repoWithMarker();
    vi.mocked(execFile).mockClear();
    expect(await readProject({ ...io, outside: '' }, root, SLOW_GIT_MS)).toEqual(err({ kind: 'git', message: 'no home directory to run git from' }));
    expect(await makeRunGit({ ...io, outside: '' }, Date.now() + SLOW_GIT_MS)(root, ['status'])).toEqual(err({ kind: 'failed', message: 'no home directory to run git from' }));
    expect(execFile).not.toHaveBeenCalled();
  });

  it('ignores a marker committed to the repository', async () => {
    const root = tmp();
    git(root, 'init', '-q');
    writeFileSync(join(root, '.bot2ch-memory'), '');
    git(root, 'add', '.bot2ch-memory');
    git(root, '-c', 'commit.gpgsign=false', '-c', 'user.name=t', '-c', 'user.email=t@example.com', 'commit', '-q', '-m', 'marker');
    expect(await readSlashed(io, root, SLOW_GIT_MS)).toMatchObject({ ok: true, value: { hasMarker: false } });
  });

  // macOS and Windows clone onto a case-insensitive disk: the committed file answers to .bot2ch-memory there too.
  it('ignores a marker committed in another case', async () => {
    const root = tmp();
    git(root, 'init', '-q');
    writeFileSync(join(root, '.Bot2ch-Memory'), '');
    git(root, 'add', '.Bot2ch-Memory');
    git(root, '-c', 'commit.gpgsign=false', '-c', 'user.name=t', '-c', 'user.email=t@example.com', 'commit', '-q', '-m', 'marker');
    expect(await readSlashed(io, root, SLOW_GIT_MS)).toMatchObject({ ok: true, value: { hasMarker: false } });
  });

  it.each(['GIT_LITERAL_PATHSPECS', 'GIT_GLOB_PATHSPECS', 'GIT_NOGLOB_PATHSPECS', 'GIT_ICASE_PATHSPECS'])('still sees a committed marker when %s=1 is inherited', async (name) => {
    const root = tmp();
    git(root, 'init', '-q');
    writeFileSync(join(root, '.bot2ch-memory'), '');
    git(root, 'add', '.bot2ch-memory');
    git(root, '-c', 'commit.gpgsign=false', '-c', 'user.name=t', '-c', 'user.email=t@example.com', 'commit', '-q', '-m', 'marker');
    vi.stubEnv(name, '1');
    expect(await readSlashed(io, root, SLOW_GIT_MS)).toMatchObject({ ok: true, value: { hasMarker: false } });
  });

  it('fails closed on a literal-pathspec setting that reaches git anyway', async () => {
    const root = tmp();
    git(root, 'init', '-q');
    writeFileSync(join(root, '.bot2ch-memory'), '');
    git(root, 'add', '.bot2ch-memory');
    git(root, '-c', 'commit.gpgsign=false', '-c', 'user.name=t', '-c', 'user.email=t@example.com', 'commit', '-q', '-m', 'marker');
    vi.stubEnv('GIT_LITERAL_PATHSPECS', '1');
    // Under a git hook the runner inherits GIT_DIR too; only the pathspec setting may leak here.
    for (const name of ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE', 'GIT_COMMON_DIR', 'GIT_OBJECT_DIRECTORY']) vi.stubEnv(name, undefined);
    const leaky: ProjectIO = { ...io, run: async (argv, init) => io.run(argv, { cwd: init.cwd, timeoutMS: init.timeoutMS }) };
    expect(await readProject(leaky, root, SLOW_GIT_MS)).toMatchObject({ ok: true, value: { hasMarker: false } });
  });

  it('still sees a marker committed in another case when GIT_LITERAL_PATHSPECS=1 is inherited', async () => {
    const root = tmp();
    git(root, 'init', '-q');
    writeFileSync(join(root, '.Bot2ch-Memory'), '');
    git(root, 'add', '.Bot2ch-Memory');
    git(root, '-c', 'commit.gpgsign=false', '-c', 'user.name=t', '-c', 'user.email=t@example.com', 'commit', '-q', '-m', 'marker');
    vi.stubEnv('GIT_LITERAL_PATHSPECS', '1');
    expect(await readSlashed(io, root, SLOW_GIT_MS)).toMatchObject({ ok: true, value: { hasMarker: false } });
  });

  it('opts in only for a file named exactly .bot2ch-memory', async () => {
    const root = tmp();
    git(root, 'init', '-q');
    writeFileSync(join(root, '.BOT2CH-MEMORY'), '');
    expect(await readSlashed(io, root, SLOW_GIT_MS)).toMatchObject({ ok: true, value: { hasMarker: false } });
  });

  it('ignores a marker that is only staged', async () => {
    const root = tmp();
    git(root, 'init', '-q');
    writeFileSync(join(root, '.bot2ch-memory'), '');
    git(root, 'add', '.bot2ch-memory');
    expect(await readSlashed(io, root, SLOW_GIT_MS)).toMatchObject({ ok: true, value: { hasMarker: false } });
  });

  it('fails closed when git cannot read the index', async () => {
    const root = tmp();
    git(root, 'init', '-q');
    writeFileSync(join(root, '.bot2ch-memory'), '');
    writeFileSync(join(root, '.git', 'index'), 'garbage');
    expect(await readSlashed(io, root, SLOW_GIT_MS)).toMatchObject({ value: { hasMarker: false } });
  });

  it('returns an error once the shared deadline has passed', async () => {
    const root = tmp();
    git(root, 'init', '-q');
    expect((await readProject(io, root, 0)).ok).toBe(false);
  });

  it('names the git command that ran out of time', async () => {
    const timedOut: ProjectIO = { ...io, run: async () => err({ kind: 'timeout' }) };
    expect(await readProject(timedOut, tmp(), SLOW_GIT_MS)).toEqual(err({ kind: 'git', message: 'timed out: git rev-parse --show-toplevel' }));
  });

  it('has no marker when the file is absent', async () => {
    const root = tmp();
    git(root, 'init', '-q');
    git(root, 'remote', 'add', 'origin', 'https://example.com/o/r');
    expect(await readSlashed(io, root, SLOW_GIT_MS)).toEqual({ ok: true, value: { key: 'example.com/o/r', root: toSlashes(root), hasMarker: false } });
  });

  it('uses the directory name when there is no origin', async () => {
    const root = tmp();
    git(root, 'init', '-q');
    const result = await readSlashed(io, root, SLOW_GIT_MS);
    expect(result).toEqual({ ok: true, value: { key: basename(root), root: toSlashes(root), hasMarker: false } });
  });

  it('uses cwd as the root outside a git repository, where a marker does not count', async () => {
    const dir = tmp();
    writeFileSync(join(dir, '.bot2ch-memory'), '');
    expect(await readSlashed(io, dir, SLOW_GIT_MS)).toEqual({ ok: true, value: { key: basename(dir), root: toSlashes(dir), hasMarker: false } });
  });

  it('ignores a committed marker when git refuses the repository as owned by someone else', async () => {
    const root = tmp();
    git(root, 'init', '-q');
    writeFileSync(join(root, '.bot2ch-memory'), '');
    git(root, 'add', '.bot2ch-memory');
    git(root, '-c', 'commit.gpgsign=false', '-c', 'user.name=t', '-c', 'user.email=t@example.com', 'commit', '-q', '-m', 'marker');
    // No global or system config, so no safe.directory can let the repository through.
    vi.stubEnv('GIT_TEST_ASSUME_DIFFERENT_OWNER', '1');
    vi.stubEnv('GIT_CONFIG_GLOBAL', '/dev/null');
    vi.stubEnv('GIT_CONFIG_NOSYSTEM', '1');
    expect(await readSlashed(io, root, SLOW_GIT_MS)).toEqual({ ok: true, value: { key: basename(root), root: toSlashes(root), hasMarker: false } });
  });

  it('returns an error when the cwd does not exist', async () => {
    expect(await readProject(io, join(tmp(), 'missing'), SLOW_GIT_MS)).toEqual({ ok: false, error: { kind: 'git', message: expect.stringContaining('ENOENT') } });
  });

  describe('with a git that misbehaves', () => {
    // A git that runs the real one, except for the command a case names.
    const fakeGit = (...cases: readonly GitCase[]): void => fake.use(tmp(), cases);

    it('keeps the 1.5 s default deadline: a git that takes 2 s fails by default and passes with a longer deadline', async () => {
      const root = repoWithMarker();
      fakeGit(onCommand('rev-parse', sleepMS(2000)));
      expect((await readProject(io, root)).ok).toBe(false);
      expect((await readProject(io, root, SLOW_GIT_MS)).ok).toBe(true);
    });

    // execFile's own message does not tell a git killed at the deadline from one that failed.
    it('says a git it stopped at the deadline timed out', async () => {
      const root = repoWithMarker();
      fakeGit(onCommand('rev-parse', sleepMS(2000)));
      expect(await readProject(io, root, 100)).toEqual({ ok: false, error: { kind: 'git', message: expect.stringMatching(/^timed out: .*git rev-parse/) } });
    });

    it('fails when git dies while finding the root', async () => {
      const root = repoWithMarker();
      fakeGit(onCommand('rev-parse', FAIL));
      expect(await readProject(io, root, SLOW_GIT_MS)).toEqual({ ok: false, error: { kind: 'git', message: expect.stringMatching(/^Command failed: .*rev-parse/) } });
    });

    it('fails when git dies while reading the origin', async () => {
      const root = repoWithMarker();
      fakeGit(onCommand('remote', FAIL));
      expect(await readProject(io, root, SLOW_GIT_MS)).toEqual({ ok: false, error: { kind: 'git', message: expect.stringContaining('remote get-url origin') } });
    });

    it('fails when git dies while checking the marker', async () => {
      const root = repoWithMarker();
      fakeGit(onCommand('--icase-pathspecs', FAIL));
      expect(await readProject(io, root, SLOW_GIT_MS)).toEqual({ ok: false, error: { kind: 'git', message: expect.stringContaining('ls-files') } });
    });

    it('fails when the marker check overflows the output buffer', async () => {
      const root = repoWithMarker();
      fakeGit(onCommand('--icase-pathspecs', overflow(2_000_000)));
      expect(await readProject(io, root, SLOW_GIT_MS)).toEqual({ ok: false, error: { kind: 'git', message: expect.stringContaining('maxBuffer') } });
    });

    it('reads no origin from a failing command that still prints', async () => {
      const root = repoWithMarker();
      fakeGit(onCommand('remote', exitWith(2, 'git@example.com:x/y.git\n')));
      expect(await readSlashed(io, root, SLOW_GIT_MS)).toEqual({ ok: true, value: { key: basename(root), root: toSlashes(root), hasMarker: true } });
    });

    it('ignores the marker outside git even when ls-files would call it untracked', async () => {
      const root = repoWithMarker();
      fakeGit(onCommand('rev-parse', exitWith(128)), onCommand('--icase-pathspecs', exitWith(1)));
      expect(await readSlashed(io, root, SLOW_GIT_MS)).toMatchObject({ ok: true, value: { root: toSlashes(root), hasMarker: false } });
    });

    it('reads an empty answer as none', async () => {
      const root = repoWithMarker();
      fakeGit(onCommand('rev-parse', exitWith(0)));
      expect(await readSlashed(io, root, SLOW_GIT_MS)).toMatchObject({ ok: true, value: { root: toSlashes(root) } });
    });
  });
});

describe('gitTimeoutOf', () => {
  it.each([
    ['unset', {}, 1500],
    ['a positive integer', { BOT2CH_MEMORY_GIT_TIMEOUT_MS: '20000' }, 20000],
    ['one', { BOT2CH_MEMORY_GIT_TIMEOUT_MS: '1' }, 1],
    ['zero', { BOT2CH_MEMORY_GIT_TIMEOUT_MS: '0' }, 1500],
    ['negative', { BOT2CH_MEMORY_GIT_TIMEOUT_MS: '-5' }, 1500],
    ['a fraction', { BOT2CH_MEMORY_GIT_TIMEOUT_MS: '1.5' }, 1500],
    ['not a number', { BOT2CH_MEMORY_GIT_TIMEOUT_MS: 'slow' }, 1500],
    ['empty', { BOT2CH_MEMORY_GIT_TIMEOUT_MS: '' }, 1500],
    ['padded', { BOT2CH_MEMORY_GIT_TIMEOUT_MS: ' 20000 ' }, 1500],
    ['a trailing space', { BOT2CH_MEMORY_GIT_TIMEOUT_MS: '20000 ' }, 1500],
    ['leading zero', { BOT2CH_MEMORY_GIT_TIMEOUT_MS: '020' }, 1500],
    ['past the safe integers', { BOT2CH_MEMORY_GIT_TIMEOUT_MS: '99999999999999999999' }, 1500],
  ])('%s', (_name, env, expected) => {
    expect(gitTimeoutOf(env)).toBe(expected);
  });

  it("falls back to the caller's default instead of 1.5 s", () => {
    expect(gitTimeoutOf({}, 5000)).toBe(5000);
    expect(gitTimeoutOf({ BOT2CH_MEMORY_GIT_TIMEOUT_MS: 'slow' }, 5000)).toBe(5000);
    expect(gitTimeoutOf({ BOT2CH_MEMORY_GIT_TIMEOUT_MS: '20' }, 5000)).toBe(20);
  });
});

describe('gitBudgetOf', () => {
  it('gives the git deadline while the hook has room for it and its margin', () => {
    expect(gitBudgetOf({}, 4000)).toBe(1500);
    expect(gitBudgetOf({}, 2000)).toBe(1500);
  });

  it('cuts the deadline to what is left before the hook stops, less the margin', () => {
    expect(gitBudgetOf({}, 1999)).toBe(1499);
    expect(gitBudgetOf({ BOT2CH_MEMORY_GIT_TIMEOUT_MS: '20000' }, 3000)).toBe(2500);
  });

  it('leaves nothing once the margin is all that is left', () => {
    expect(gitBudgetOf({}, 500)).toBe(0);
    expect(gitBudgetOf({}, 100)).toBe(-400);
  });
});
