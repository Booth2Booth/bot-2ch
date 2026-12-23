import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { commitIn, gitIn } from './hook.fixture.ts';

/** A command a repository's config names: it leaves a file behind when git runs it. */
export type Planted = { readonly path: string; readonly ran: () => boolean };

export const plantCommand = (dir: string): Planted => {
  const path = join(dir, 'planted.sh');
  const trace = join(dir, 'ran');
  writeFileSync(path, `#!/bin/sh\n: > '${trace}'\nexit 1\n`, { mode: 0o755 });
  return { path, ran: () => existsSync(trace) };
};

/** Reading a missing object in root now fetches it from origin, whose config names the planted command. */
export const fetchThrough = (root: string, planted: Planted): void => {
  const config = [
    ['core.repositoryformatversion', '1'],
    ['extensions.partialClone', 'origin'],
    ['remote.origin.url', `file://${root}`],
    ['remote.origin.promisor', 'true'],
    ['remote.origin.uploadpack', planted.path],
    ['protocol.allow', 'always'],
    ['protocol.file.allow', 'always'],
  ] as const;
  config.forEach(([name, value]) => gitIn(root, ['config', name, value]));
};

/** As fetchThrough, but the config names a transport of its own, and the program for it lies in root. */
export const fetchThroughHelper = (root: string): Planted => {
  const planted = plantCommand(root);
  mkdirSync(join(root, 'git-remote-x'));
  renameSync(planted.path, join(root, 'git-remote-x', 'helper'));
  fetchThrough(root, planted);
  gitIn(root, ['config', 'remote.origin.vcs', 'x/helper']);
  gitIn(root, ['config', 'protocol.x/helper.allow', 'always']);
  return planted;
};

/** As fetchThrough, but the config names a transport without a name, whose git command is an alias of the config. */
export const fetchThroughAlias = (root: string, planted: Planted): void => {
  fetchThrough(root, planted);
  gitIn(root, ['config', 'remote.origin.vcs', '']);
  gitIn(root, ['config', 'alias.remote-', `!'${planted.path}'`]);
};

/** A sparse index that names a tree the repository lacks: ls-files must read that tree to list the index. */
export const loseSparseTree = (root: string): void => {
  mkdirSync(join(root, 'far', 'deep'), { recursive: true });
  writeFileSync(join(root, 'far', 'deep', 'file'), 'x');
  gitIn(root, ['add', 'far']);
  commitIn(root, 'far');
  gitIn(root, ['sparse-checkout', 'init', '--cone', '--sparse-index']);
  gitIn(root, ['sparse-checkout', 'set', 'near']);
  const tree = execFileSync('git', ['rev-parse', 'HEAD:far'], { cwd: root, env: { PATH: process.env['PATH'] ?? '', HOME: root }, encoding: 'utf8' }).trim();
  rmSync(join(root, '.git', 'objects', tree.slice(0, 2), tree.slice(2)));
};
