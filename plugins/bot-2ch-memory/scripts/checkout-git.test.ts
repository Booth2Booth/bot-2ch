import { execFile, execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, describe, expect, it, vi } from 'vitest';

import { readCheckout, readView } from './checkout-git.ts';
import { isVisible, type Checkout, type View } from './checkout.ts';
import { createFakeGit, FAIL, exitWith, logTo, onCommand, when, type GitCase } from './fake-git.fixture.ts';
import { createNodeProcess } from './platform-node.ts';
import { fetchThrough, fetchThroughHelper, plantCommand } from './planted-git.fixture.ts';
import type { GitIO } from './project.ts';

// A spy that still runs the real execFile, so a test can tell no git was started at all.
vi.mock('node:child_process', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:child_process')>();
  return { ...actual, execFile: vi.fn<typeof actual.execFile>(actual.execFile) };
});

const fake = createFakeGit(createNodeProcess().run);
const io: GitIO = { run: fake.run, now: Date.now, outside: homedir() };

/** Generous deadline for cases that are not about the deadline (issue #23). */
const SLOW_GIT_MS = 15_000;

const dirs: string[] = [];
const tmp = (): string => {
  const dir = realpathSync.native(mkdtempSync(join(tmpdir(), 'bot2ch-checkout-')));
  dirs.push(dir);
  return dir;
};
// An explicit env: under a git hook the inherited GIT_DIR would point these commands at this repository.
const git = (cwd: string, ...args: string[]): string =>
  execFileSync('git', ['-c', 'commit.gpgsign=false', '-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args], {
    cwd,
    encoding: 'utf8',
    env: { PATH: process.env['PATH'] ?? '', HOME: cwd },
  }).trim();

const commit = (root: string, message: string): string => {
  git(root, 'commit', '-q', '--allow-empty', '-m', message);
  return git(root, 'rev-parse', '--short', 'HEAD');
};

/** A repository on `main` with one commit. */
const repo = (): { readonly root: string; readonly first: string } => {
  const root = tmp();
  git(root, 'init', '-q', '-b', 'main');
  return { root, first: commit(root, 'first') };
};

/** Runs git through a fake that logs its arguments first; returns the lines it logged so far. */
const loggingGit = (): (() => readonly string[]) => {
  const log = join(tmp(), 'calls');
  writeFileSync(log, '');
  fake.use(tmp(), [logTo(log)]);
  return () =>
    readFileSync(log, 'utf8')
      .split('\n')
      .filter((line) => line !== '');
};

afterEach(() => {
  fake.reset();
  vi.unstubAllEnvs();
  dirs.splice(0).forEach((dir) => rmSync(dir, { recursive: true, force: true }));
});

describe('readCheckout', () => {
  it('reads the branch and the short HEAD', async () => {
    const { root, first } = repo();
    expect(await readCheckout(io, root, SLOW_GIT_MS)).toEqual({ branch: 'main', sha: first });
  });

  it('reads a branch that holds a slash', async () => {
    const { root, first } = repo();
    git(root, 'switch', '-q', '-c', 'feat/a');
    expect(await readCheckout(io, root, SLOW_GIT_MS)).toEqual({ branch: 'feat/a', sha: first });
  });

  it('reads only the sha on a detached HEAD', async () => {
    const { root, first } = repo();
    git(root, 'switch', '-q', '--detach');
    expect(await readCheckout(io, root, SLOW_GIT_MS)).toEqual({ branch: null, sha: first });
  });

  it('has no checkout in a repository without a commit', async () => {
    const root = tmp();
    git(root, 'init', '-q', '-b', 'main');
    expect(await readCheckout(io, root, SLOW_GIT_MS)).toBeNull();
  });

  it('has no checkout outside git', async () => {
    expect(await readCheckout(io, tmp(), SLOW_GIT_MS)).toBeNull();
  });

  it('reads the branch of a linked worktree, not the main checkout', async () => {
    const { root, first } = repo();
    const tree = join(tmp(), 'tree');
    git(root, 'worktree', 'add', '-q', '-b', 'feat/x', tree);
    expect(await readCheckout(io, tree, SLOW_GIT_MS)).toEqual({ branch: 'feat/x', sha: first });
  });

  it('has no checkout when no time is left, and runs no git', async () => {
    const { root } = repo();
    vi.mocked(execFile).mockClear();
    expect(await readCheckout(io, root, 0)).toBeNull();
    expect(await readCheckout(io, root, -5)).toBeNull();
    expect(execFile).not.toHaveBeenCalled();
  });

  it('has no checkout once the shared deadline has passed', async () => {
    const { root } = repo();
    expect(await readCheckout(io, root, 1)).toBeNull();
  });

  describe('with a git that misbehaves', () => {
    // A git that runs the real one, except for the command a case names.
    const fakeGit = (...cases: readonly GitCase[]): void => fake.use(tmp(), cases);

    it('has no checkout when rev-parse prints a sha but fails', async () => {
      const { root } = repo();
      fakeGit(onCommand('rev-parse', exitWith(1, 'abcdef0\n')));
      expect(await readCheckout(io, root, SLOW_GIT_MS)).toBeNull();
    });

    it('has no checkout when git dies while reading HEAD', async () => {
      const { root } = repo();
      fakeGit(onCommand('rev-parse', FAIL));
      expect(await readCheckout(io, root, SLOW_GIT_MS)).toBeNull();
    });

    it('has no checkout when HEAD is not a sha', async () => {
      const { root } = repo();
      fakeGit(onCommand('rev-parse', exitWith(0, 'HEAD\n')));
      expect(await readCheckout(io, root, SLOW_GIT_MS)).toBeNull();
    });

    it('has no checkout when git dies while reading the branch', async () => {
      const { root } = repo();
      fakeGit(onCommand('symbolic-ref', FAIL));
      expect(await readCheckout(io, root, SLOW_GIT_MS)).toBeNull();
    });

    it('reads a branch git will not name as a detached HEAD', async () => {
      const { root, first } = repo();
      fakeGit(onCommand('symbolic-ref', exitWith(1)));
      expect(await readCheckout(io, root, SLOW_GIT_MS)).toEqual({ branch: null, sha: first });
    });

    it('reads the branch on a git older than 2.22, which has no branch --show-current', async () => {
      const { root, first } = repo();
      fakeGit(onCommand('branch', exitWith(129)));
      expect(await readCheckout(io, root, SLOW_GIT_MS)).toEqual({ branch: 'main', sha: first });
    });
  });
});

describe('readView', () => {
  const on = (branch: string | null, sha: string): Checkout => ({ branch, sha });
  const visible = (view: View, checkouts: readonly Checkout[]): readonly boolean[] => checkouts.map((checkout) => isVisible(checkout, view));

  it('scopes to the current branch and the local branches', async () => {
    const { root, first } = repo();
    git(root, 'branch', 'aaa-before-main');
    git(root, 'branch', 'zzz-after-main');
    const view = await readView(io, root, [on('aaa-before-main', first)], SLOW_GIT_MS);
    expect(view).toMatchObject({ kind: 'scoped', current: 'main', live: new Set(['aaa-before-main', 'main', 'zzz-after-main']) });
  });

  it('marks as ancestors only the shas HEAD contains', async () => {
    const { root, first } = repo();
    git(root, 'switch', '-q', '-c', 'feat/open');
    const open = commit(root, 'open');
    git(root, 'switch', '-q', 'main');
    git(root, 'branch', 'feat/merged-in');
    const checkouts = [on('feat/merged-in', first), on('feat/open', open)];
    const view = await readView(io, root, checkouts, SLOW_GIT_MS);
    expect(visible(view, checkouts)).toEqual([true, false]);
  });

  it('shows everything when a live branch post names a commit this clone does not have', async () => {
    const { root } = repo();
    git(root, 'branch', 'feat/open');
    expect(await readView(io, root, [on('feat/open', 'deadbee')], SLOW_GIT_MS)).toEqual({ kind: 'all' });
  });

  // The sha comes from a post: asking about one this clone lacks must not fetch it. The planted command is a sh script.
  it.skipIf(process.platform === 'win32')('does not fetch an unknown commit through the upload-pack command of the repository', async () => {
    const { root } = repo();
    git(root, 'branch', 'feat/open');
    const planted = plantCommand(tmp());
    fetchThrough(root, planted);
    expect(await readView(io, root, [on('feat/open', 'deadbeef'.repeat(5))], SLOW_GIT_MS)).toEqual({ kind: 'all' });
    expect(planted.ran()).toBe(false);
  });

  it.skipIf(process.platform === 'win32')('does not fetch an unknown commit through a transport the repository names', async () => {
    const { root } = repo();
    git(root, 'branch', 'feat/open');
    const planted = fetchThroughHelper(root);
    expect(await readView(io, root, [on('feat/open', 'deadbeef'.repeat(5))], SLOW_GIT_MS)).toEqual({ kind: 'all' });
    expect(planted.ran()).toBe(false);
  });

  it('shows everything in a shallow clone', async () => {
    const { root } = repo();
    commit(root, 'second');
    const clone = join(tmp(), 'clone');
    git(root, 'clone', '-q', '--depth', '1', `file://${root}`, clone);
    git(clone, 'switch', '-q', '-c', 'feat/open');
    git(clone, 'switch', '-q', 'main');
    expect(git(clone, 'rev-parse', '--is-shallow-repository')).toBe('true');
    const head = git(clone, 'rev-parse', '--short', 'HEAD');
    expect(await readView(io, clone, [on('feat/open', head)], SLOW_GIT_MS)).toEqual({ kind: 'all' });
  });

  it('asks git only about the shas of other live branches, once each', async () => {
    const { root, first } = repo();
    git(root, 'switch', '-q', '-c', 'feat/open');
    const open = commit(root, 'open');
    git(root, 'switch', '-q', 'main');
    const calls = loggingGit();
    await readView(io, root, [on('feat/open', open), on('feat/open', open), on('main', first), on('feat/gone', first), on(null, first)], SLOW_GIT_MS);
    expect(calls()).toEqual(['rev-parse --is-shallow-repository', 'for-each-ref --format=%(HEAD)%(refname:short) refs/heads', `merge-base --is-ancestor ${open} HEAD`]);
  });

  it('scopes a linked worktree to its own branch', async () => {
    const { root, first } = repo();
    const tree = join(tmp(), 'tree');
    git(root, 'worktree', 'add', '-q', '-b', 'feat/x', tree);
    const later = commit(root, 'later');
    const checkouts = [on('main', later), on('feat/x', first)];
    const view = await readView(io, tree, checkouts, SLOW_GIT_MS);
    expect(view).toMatchObject({ kind: 'scoped', current: 'feat/x' });
    expect(visible(view, checkouts)).toEqual([false, true]);
  });

  it('shows everything on a detached HEAD', async () => {
    const { root, first } = repo();
    git(root, 'switch', '-q', '--detach');
    expect(await readView(io, root, [on('main', first)], SLOW_GIT_MS)).toEqual({ kind: 'all' });
  });

  it('shows everything in a repository without a commit', async () => {
    const root = tmp();
    git(root, 'init', '-q', '-b', 'main');
    expect(await readView(io, root, [on('main', 'abcdef0')], SLOW_GIT_MS)).toEqual({ kind: 'all' });
  });

  it('shows everything outside git', async () => {
    expect(await readView(io, tmp(), [on('main', 'abcdef0')], SLOW_GIT_MS)).toEqual({ kind: 'all' });
  });

  it('shows everything without asking git when no post names a branch', async () => {
    const { root, first } = repo();
    const calls = loggingGit();
    expect(await readView(io, root, [], SLOW_GIT_MS)).toEqual({ kind: 'all' });
    expect(await readView(io, root, [on(null, first)], SLOW_GIT_MS)).toEqual({ kind: 'all' });
    expect(calls()).toEqual([]);
  });

  it('asks git once one post names a branch', async () => {
    const { root, first } = repo();
    const calls = loggingGit();
    expect(await readView(io, root, [on(null, first), on('main', first)], SLOW_GIT_MS)).toMatchObject({ kind: 'scoped' });
    expect(calls()).toHaveLength(2);
  });

  it('shows everything without asking git when no time is left', async () => {
    const { root, first } = repo();
    vi.mocked(execFile).mockClear();
    expect(await readView(io, root, [on('main', first)], 0)).toEqual({ kind: 'all' });
    expect(await readView(io, root, [on('main', first)], -5)).toEqual({ kind: 'all' });
    expect(execFile).not.toHaveBeenCalled();
  });

  it('shows everything when git is not there', async () => {
    const { root, first } = repo();
    vi.stubEnv('PATH', tmp());
    expect(await readView(io, root, [on('main', first)], SLOW_GIT_MS)).toEqual({ kind: 'all' });
  });

  describe('with a git that misbehaves', () => {
    // A git that runs the real one, except for the command a case names.
    const fakeGit = (...cases: readonly GitCase[]): void => fake.use(tmp(), cases);

    const branched = (): { readonly root: string; readonly open: string } => {
      const { root } = repo();
      git(root, 'switch', '-q', '-c', 'feat/open');
      const open = commit(root, 'open');
      git(root, 'switch', '-q', 'main');
      return { root, open };
    };

    it('shows everything when git dies while asking whether the clone is shallow', async () => {
      const { root, open } = branched();
      fakeGit(onCommand('rev-parse', FAIL));
      expect(await readView(io, root, [on('feat/open', open)], SLOW_GIT_MS)).toEqual({ kind: 'all' });
    });

    it('shows everything when an ancestor check fails', async () => {
      const { root, open } = branched();
      fakeGit(onCommand('merge-base', exitWith(128)));
      expect(await readView(io, root, [on('feat/open', open)], SLOW_GIT_MS)).toEqual({ kind: 'all' });
    });

    it('shows everything when git dies while listing the branches', async () => {
      const { root, open } = branched();
      fakeGit(onCommand('for-each-ref', FAIL));
      expect(await readView(io, root, [on('feat/open', open)], SLOW_GIT_MS)).toEqual({ kind: 'all' });
    });

    it('shows everything when git dies while checking an ancestor', async () => {
      const { root, open } = branched();
      fakeGit(onCommand('merge-base', FAIL));
      expect(await readView(io, root, [on('feat/open', open)], SLOW_GIT_MS)).toEqual({ kind: 'all' });
    });

    it('shows everything when listing the branches fails', async () => {
      const { root, open } = branched();
      fakeGit(onCommand('for-each-ref', exitWith(128, '*main\n')));
      expect(await readView(io, root, [on('feat/open', open)], SLOW_GIT_MS)).toEqual({ kind: 'all' });
    });

    it('shows everything when a later ancestor check dies after an earlier one found an ancestor', async () => {
      const { root, open } = branched();
      git(root, 'branch', 'feat/merged-in');
      const first = git(root, 'rev-parse', '--short', 'HEAD');
      fakeGit(when(`args[0] === 'merge-base' && args[2] === ${JSON.stringify(open)}`, FAIL));
      expect(await readView(io, root, [on('feat/merged-in', first), on('feat/open', open)], SLOW_GIT_MS)).toEqual({ kind: 'all' });
    });

    it('reads an ancestor check that exits 1 as not merged', async () => {
      const { root, open } = branched();
      fakeGit(onCommand('merge-base', exitWith(1)));
      const view = await readView(io, root, [on('feat/open', open)], SLOW_GIT_MS);
      expect(view.kind).toBe('scoped');
      expect(isVisible(on('feat/open', open), view)).toBe(false);
    });
  });
});
