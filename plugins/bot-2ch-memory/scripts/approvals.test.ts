import { mkdirSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { approve, realRootOf, isApproved, type Place } from './approvals.ts';
import { tempDir } from './hook.fixture.ts';
import { nodeFS } from './platform-node.ts';
import { failingFS } from './platform.fixture.ts';
import type { PlatformFS } from './platform.ts';
import { err, ok } from './result.ts';

const KEY = 'example.com/o/r';
const isPOSIX = process.platform !== 'win32';

const dirs = { data: '', root: '' };
beforeEach(() => {
  dirs.data = tempDir('bot2ch-data-');
  dirs.root = tempDir('bot2ch-repo-');
  mkdirSync(join(dirs.root, 'src'));
});
afterEach(() => {
  for (const dir of Object.values(dirs)) rmSync(dir, { recursive: true, force: true });
});

const approvalsFile = (): string => join(dirs.data, 'approvals.json');
const oldCache = (): string => join(dirs.data, 'projects.json');
const here = (fields: Partial<Place> = {}): Place => ({ cwd: dirs.root, root: dirs.root, key: KEY, ...fields });
const writeApprovals = (projects: unknown): void => writeFileSync(approvalsFile(), JSON.stringify({ v: 1, projects }));
const writeOldCache = (entries: object): void => writeFileSync(oldCache(), JSON.stringify(entries));
const entry = (fields: object = {}): object => ({ at: 1, key: KEY, root: dirs.root, hasMarker: true, ...fields });
const kept = (): unknown => JSON.parse(readFileSync(approvalsFile(), 'utf8'));

// Removes a little later, as a busy disk does: a removal nobody waited for is seen as missing.
const slowRemove: PlatformFS = {
  ...nodeFS,
  remove: async (path) => {
    await new Promise((resolve) => setTimeout(resolve, 30));
    return nodeFS.remove(path);
  },
};

describe('isApproved', () => {
  it('takes the root and the key together for one project', async () => {
    writeApprovals([{ root: dirs.root, key: KEY }]);
    expect(await isApproved(nodeFS, dirs.data, here())).toBe(true);
    expect(await isApproved(nodeFS, dirs.data, here({ key: 'example.com/o/other' }))).toBe(false);
    expect(await isApproved(nodeFS, dirs.data, here({ cwd: dirs.data, root: dirs.data }))).toBe(false);
  });

  it('approves a folder inside the root, and none outside it', async () => {
    writeApprovals([{ root: dirs.root, key: KEY }]);
    expect(await isApproved(nodeFS, dirs.data, here({ cwd: join(dirs.root, 'src') }))).toBe(true);
    // A repository's own config can name another folder as its work tree.
    expect(await isApproved(nodeFS, dirs.data, here({ cwd: dirs.data }))).toBe(false);
  });

  it('leaves the data dir alone for a folder outside the root', async () => {
    writeOldCache({ [dirs.root]: entry() });
    expect(await isApproved(nodeFS, dirs.data, here({ cwd: dirs.data }))).toBe(false);
    expect(readdirSync(dirs.data)).toEqual(['projects.json']);
  });

  it.runIf(isPOSIX)('follows symlinks to the real root on both sides', async () => {
    const link = join(dirs.data, 'link');
    symlinkSync(dirs.root, link);
    writeApprovals([{ root: dirs.root, key: KEY }]);
    expect(await isApproved(nodeFS, dirs.data, here({ cwd: join(link, 'src'), root: link }))).toBe(true);
  });

  it.runIf(isPOSIX)('does not approve what a symlink put at the approved path leads to', async () => {
    writeApprovals([{ root: join(dirs.data, 'moved'), key: KEY }]);
    symlinkSync(dirs.root, join(dirs.data, 'moved'));
    expect(await isApproved(nodeFS, dirs.data, here({ cwd: join(dirs.data, 'moved'), root: join(dirs.data, 'moved') }))).toBe(false);
  });

  it('does not approve a root that is gone', async () => {
    const gone = join(dirs.root, 'gone');
    writeApprovals([{ root: gone, key: KEY }]);
    expect(await isApproved(nodeFS, dirs.data, here({ cwd: gone, root: gone }))).toBe(false);
  });

  it.each([
    ['an empty file', ''],
    ['half a file', '{"v":1,"projects":[{"root":'],
    ['null', 'null'],
    ['no list', '{"v":1}'],
    ['a list of something else', '{"v":1,"projects":[null,1,"x",{"root":1,"key":"k"},{"root":"/r"}]}'],
  ])('approves nothing on %s, and does not import the old cache again', async (_name, text) => {
    writeFileSync(approvalsFile(), text);
    writeOldCache({ [dirs.root]: entry() });
    expect(await isApproved(nodeFS, dirs.data, here())).toBe(false);
    expect(readFileSync(approvalsFile(), 'utf8')).toBe(text);
  });

  it('reads the projects around a broken one', async () => {
    writeApprovals([{ root: dirs.root }, { root: dirs.root, key: KEY }]);
    expect(await isApproved(nodeFS, dirs.data, here())).toBe(true);
  });

  it('approves nothing, and writes nothing, when the approvals cannot be read', async () => {
    writeOldCache({ [dirs.root]: entry() });
    expect(await isApproved(failingFS('read', 'EACCES'), dirs.data, here())).toBe(false);
    expect(readdirSync(dirs.data)).toEqual(['projects.json']);
  });
});

describe('the import of the projects recorded before approvals', () => {
  it('approves the projects the old cache saw a marker in, once, and drops the cache', async () => {
    const other = join(dirs.root, 'src');
    writeOldCache({ [dirs.root]: entry(), [other]: entry({ root: other, key: 'example.com/o/none', hasMarker: false }) });
    expect(await isApproved(slowRemove, dirs.data, here())).toBe(true);
    expect(kept()).toEqual({ v: 1, projects: [{ root: dirs.root, key: KEY }] });
    expect(readdirSync(dirs.data)).toEqual(['approvals.json']);
  });

  it('never reads the old cache once the approvals are there', async () => {
    expect(await isApproved(nodeFS, dirs.data, here())).toBe(false);
    expect(kept()).toEqual({ v: 1, projects: [] });
    writeOldCache({ [dirs.root]: entry() });
    expect(await isApproved(nodeFS, dirs.data, here())).toBe(false);
  });

  it('keeps one approval for the folders of a root, with the key read last', async () => {
    writeOldCache({
      [join(dirs.root, 'src')]: entry({ at: 3, key: 'example.com/o/new' }),
      [dirs.root]: entry({ at: 2, key: 'example.com/o/old' }),
    });
    expect(await isApproved(nodeFS, dirs.data, here({ key: 'example.com/o/new' }))).toBe(true);
    expect(kept()).toEqual({ v: 1, projects: [{ root: dirs.root, key: 'example.com/o/new' }] });
  });

  it('leaves out a root that is gone', async () => {
    writeOldCache({ a: entry({ root: join(dirs.root, 'gone') }), b: entry() });
    await isApproved(nodeFS, dirs.data, here());
    expect(kept()).toEqual({ v: 1, projects: [{ root: dirs.root, key: KEY }] });
  });

  it('imports nothing from a broken old cache', async () => {
    writeFileSync(oldCache(), '{');
    expect(await isApproved(nodeFS, dirs.data, here())).toBe(false);
    expect(kept()).toEqual({ v: 1, projects: [] });
  });

  it('waits for an old cache it cannot read now', async () => {
    writeOldCache({ [dirs.root]: entry() });
    const locked: PlatformFS = { ...nodeFS, read: async (path) => (path.endsWith('projects.json') ? Promise.reject(Object.assign(new Error('EACCES'), { code: 'EACCES' })) : nodeFS.read(path)) };
    expect(await isApproved(locked, dirs.data, here())).toBe(false);
    expect(readdirSync(dirs.data)).toEqual(['projects.json']);
    expect(await isApproved(nodeFS, dirs.data, here())).toBe(true);
  });

  it('approves nothing it could not keep, and keeps the old cache for the next try', async () => {
    writeOldCache({ [dirs.root]: entry() });
    expect(await isApproved(failingFS('createWith', 'EACCES'), dirs.data, here())).toBe(false);
    expect(readdirSync(dirs.data)).toEqual(['projects.json']);
  });

  it('goes by the approvals another hook made first', async () => {
    writeOldCache({ [dirs.root]: entry() });
    const beaten: PlatformFS = {
      ...nodeFS,
      createWith: async (path, text, options) => {
        writeApprovals([]);
        return nodeFS.createWith(path, text, options);
      },
    };
    expect(await isApproved(beaten, dirs.data, here())).toBe(false);
    expect(kept()).toEqual({ v: 1, projects: [] });
  });

  it('gives hooks that import at once the same answer', async () => {
    writeOldCache({ [dirs.root]: entry() });
    expect(await Promise.all(Array.from({ length: 8 }, async () => isApproved(nodeFS, dirs.data, here())))).toEqual(Array.from({ length: 8 }, () => true));
    expect(readdirSync(dirs.data)).toEqual(['approvals.json']);
  });
});

describe('approve', () => {
  it('approves the project from then on, beside the ones already there', async () => {
    writeApprovals([{ root: '/elsewhere', key: 'k' }]);
    expect(await approve(nodeFS, dirs.data, { root: dirs.root, key: KEY })).toEqual(ok(undefined));
    expect(await isApproved(nodeFS, dirs.data, here())).toBe(true);
    expect(kept()).toEqual({
      v: 1,
      projects: [
        { root: '/elsewhere', key: 'k' },
        { root: dirs.root, key: KEY },
      ],
    });
    expect(readdirSync(dirs.data)).toEqual(['approvals.json']);
  });

  it('replaces the approval of the same root', async () => {
    writeApprovals([{ root: dirs.root, key: 'old' }]);
    await approve(nodeFS, dirs.data, { root: dirs.root, key: KEY });
    expect(kept()).toEqual({ v: 1, projects: [{ root: dirs.root, key: KEY }] });
  });

  it('imports the old cache first', async () => {
    writeOldCache({ [dirs.root]: entry() });
    await approve(nodeFS, dirs.data, { root: '/elsewhere', key: 'k' });
    expect(kept()).toEqual({
      v: 1,
      projects: [
        { root: dirs.root, key: KEY },
        { root: '/elsewhere', key: 'k' },
      ],
    });
  });

  it('keeps the import on a disk that cannot create a file in one step', async () => {
    writeOldCache({ [dirs.root]: entry() });
    expect(await approve(failingFS('createWith', 'EPERM'), dirs.data, { root: '/elsewhere', key: 'k' })).toEqual(ok(undefined));
    expect(kept()).toEqual({
      v: 1,
      projects: [
        { root: dirs.root, key: KEY },
        { root: '/elsewhere', key: 'k' },
      ],
    });
  });

  it('does not write over approvals it cannot read', async () => {
    writeApprovals([{ root: '/elsewhere', key: 'k' }]);
    expect(await approve(failingFS('read', 'EACCES'), dirs.data, { root: dirs.root, key: KEY })).toEqual(err({ kind: 'io', code: 'EACCES' }));
    expect(kept()).toEqual({ v: 1, projects: [{ root: '/elsewhere', key: 'k' }] });
  });

  it('does not write approvals while the old cache cannot be read', async () => {
    const locked: PlatformFS = { ...nodeFS, read: async (path) => (path.endsWith('projects.json') ? failingFS('read', 'EACCES').read(path) : nodeFS.read(path)) };
    expect(await approve(locked, dirs.data, { root: dirs.root, key: KEY })).toEqual(err({ kind: 'io', code: 'EACCES' }));
    expect(readdirSync(dirs.data)).toEqual([]);
  });

  it.each([
    ['drops the broken projects', '{"v":1,"projects":[null,{"root":1,"key":"k"},{"root":"/r"},{"key":"k"},{"root":"/elsewhere","key":"k"}]}', [{ root: '/elsewhere', key: 'k' }]],
    ['starts from none on a broken file', '{', []],
  ])('%s when it writes', async (_name, text, left) => {
    writeFileSync(approvalsFile(), text);
    await approve(nodeFS, dirs.data, { root: dirs.root, key: KEY });
    expect(kept()).toEqual({ v: 1, projects: [...left, { root: dirs.root, key: KEY }] });
  });

  it('answers the error of a write that failed, and leaves no temp file', async () => {
    writeApprovals([]);
    expect(await approve({ ...slowRemove, rename: failingFS('rename', 'EACCES').rename }, dirs.data, { root: dirs.root, key: KEY })).toEqual(err({ kind: 'io', code: 'EACCES' }));
    expect(readdirSync(dirs.data)).toEqual(['approvals.json']);
  });

  it.runIf(isPOSIX)('writes for its owner only, in a data dir it makes for its owner only', async () => {
    const data = join(dirs.data, 'fresh');
    await approve(nodeFS, data, { root: dirs.root, key: KEY });
    const imported = join(dirs.data, 'imported');
    await isApproved(nodeFS, imported, here());
    const modes = [data, join(data, 'approvals.json'), imported, join(imported, 'approvals.json')].map((path) => statSync(path).mode & 0o777);
    expect(modes).toEqual([0o700, 0o600, 0o700, 0o600]);
  });
});

describe('realRootOf', () => {
  it('is the real root of a folder in it, and null for a folder outside', async () => {
    expect(await realRootOf(nodeFS, here({ cwd: join(dirs.root, 'src') }))).toBe(realpathSync.native(dirs.root));
    expect(await realRootOf(nodeFS, here({ cwd: dirs.data }))).toBeNull();
    expect(await realRootOf(nodeFS, here({ root: join(dirs.root, 'gone') }))).toBeNull();
    expect(await realRootOf(nodeFS, here({ cwd: join(dirs.root, 'gone') }))).toBeNull();
  });
});
