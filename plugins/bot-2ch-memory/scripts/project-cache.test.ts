import { mkdtempSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { nodeFS } from './platform-node.ts';
import { PROJECT_CACHE_MS, readProjectCached, type ReadProject } from './project-cache.ts';
import { err, ok } from './result.ts';

const PROJECT = { key: 'example.com/o/r', root: '/repo', hasMarker: true };

const dirs = { data: '' };
beforeEach(() => {
  dirs.data = mkdtempSync(join(tmpdir(), 'bot2ch-data-'));
});
afterEach(() => {
  rmSync(dirs.data, { recursive: true, force: true });
});

const reader = (result: Awaited<ReturnType<ReadProject>> = ok(PROJECT)) => vi.fn<ReadProject>(async () => result);

// Windows has no POSIX modes.
const isPOSIX = process.platform !== 'win32';

describe('readProjectCached', () => {
  it('reads git the first time and keeps the answer', async () => {
    const read = reader();
    expect(await readProjectCached(nodeFS, dirs.data, '/repo/a', PROJECT_CACHE_MS, () => 1000, read)).toEqual(ok(PROJECT));
    expect(read).toHaveBeenCalledWith('/repo/a');
  });

  it('answers from the cache within maxAgeMS of the last read', async () => {
    const read = reader();
    await readProjectCached(nodeFS, dirs.data, '/repo/a', PROJECT_CACHE_MS, () => 1000, read);
    expect(await readProjectCached(nodeFS, dirs.data, '/repo/a', PROJECT_CACHE_MS, () => 1000 + PROJECT_CACHE_MS, read)).toEqual(ok(PROJECT));
    expect(read).toHaveBeenCalledOnce();
  });

  it('reads git again once the answer is older than maxAgeMS', async () => {
    const read = reader();
    await readProjectCached(nodeFS, dirs.data, '/repo/a', PROJECT_CACHE_MS, () => 1000, read);
    await readProjectCached(nodeFS, dirs.data, '/repo/a', PROJECT_CACHE_MS, () => 1001 + PROJECT_CACHE_MS, read);
    expect(read).toHaveBeenCalledTimes(2);
  });

  // SessionStart passes 0: it always asks git, and its answer serves the rest of the session.
  it('always reads git with a maxAgeMS of 0, and caches what it read', async () => {
    const read = reader();
    await readProjectCached(nodeFS, dirs.data, '/repo/a', 0, () => 1000, read);
    await readProjectCached(nodeFS, dirs.data, '/repo/a', 0, () => 1000, read);
    expect(read).toHaveBeenCalledTimes(2);
    await readProjectCached(nodeFS, dirs.data, '/repo/a', PROJECT_CACHE_MS, () => 1000, read);
    expect(read).toHaveBeenCalledTimes(2);
  });

  it('keeps one answer per cwd', async () => {
    const read = reader();
    await readProjectCached(nodeFS, dirs.data, '/repo/a', PROJECT_CACHE_MS, () => 1000, read);
    await readProjectCached(nodeFS, dirs.data, '/other', PROJECT_CACHE_MS, () => 1000, read);
    expect(read).toHaveBeenCalledTimes(2);
    await readProjectCached(nodeFS, dirs.data, '/repo/a', PROJECT_CACHE_MS, () => 1000, read);
    expect(read).toHaveBeenCalledTimes(2);
  });

  it('does not cache a failed read', async () => {
    const failing = reader(err({ kind: 'git', message: 'timeout' }));
    expect(await readProjectCached(nodeFS, dirs.data, '/repo/a', PROJECT_CACHE_MS, () => 1000, failing)).toEqual(err({ kind: 'git', message: 'timeout' }));
    const read = reader();
    await readProjectCached(nodeFS, dirs.data, '/repo/a', PROJECT_CACHE_MS, () => 1000, read);
    expect(read).toHaveBeenCalledOnce();
  });

  it('reads a broken cache file as empty', async () => {
    writeFileSync(join(dirs.data, 'project-cache.json'), '{');
    const read = reader();
    expect(await readProjectCached(nodeFS, dirs.data, '/repo/a', PROJECT_CACHE_MS, () => 1000, read)).toEqual(ok(PROJECT));
    expect(read).toHaveBeenCalledOnce();
  });

  it('ignores a cached entry that lacks a field', async () => {
    writeFileSync(join(dirs.data, 'project-cache.json'), JSON.stringify({ '/repo/a': { at: 1000, key: 'k', root: '/repo' } }));
    const read = reader();
    await readProjectCached(nodeFS, dirs.data, '/repo/a', PROJECT_CACHE_MS, () => 1000, read);
    expect(read).toHaveBeenCalledOnce();
  });

  it.each([
    ['at', { at: '1000', key: 'k', root: '/repo', hasMarker: true }],
    ['key', { at: 1000, key: 1, root: '/repo', hasMarker: true }],
    ['root', { at: 1000, key: 'k', root: 1, hasMarker: true }],
  ])('ignores a cached entry whose %s has the wrong type', async (_field, entry) => {
    writeFileSync(join(dirs.data, 'project-cache.json'), JSON.stringify({ '/repo/a': entry }));
    const read = reader();
    expect(await readProjectCached(nodeFS, dirs.data, '/repo/a', PROJECT_CACHE_MS, () => 1000, read)).toEqual(ok(PROJECT));
    expect(read).toHaveBeenCalledOnce();
  });

  it('writes no cache file for a failed read', async () => {
    await readProjectCached(nodeFS, dirs.data, '/repo/a', PROJECT_CACHE_MS, () => 1000, reader(err({ kind: 'git', message: 'timeout' })));
    expect(readdirSync(dirs.data)).toEqual([]);
  });

  it('creates a missing data directory and caches there', async () => {
    const dataDir = join(dirs.data, 'a', 'b', 'c');
    const read = reader();
    await readProjectCached(nodeFS, dataDir, '/repo/a', PROJECT_CACHE_MS, () => 1000, read);
    await readProjectCached(nodeFS, dataDir, '/repo/a', PROJECT_CACHE_MS, () => 1000, read);
    expect(read).toHaveBeenCalledOnce();
  });

  // The cache names the user's repositories: only the user may read it.
  it.runIf(isPOSIX)('writes the cache file readable by its owner only', async () => {
    await readProjectCached(nodeFS, dirs.data, '/repo/a', PROJECT_CACHE_MS, () => 1000, reader());
    expect(statSync(join(dirs.data, 'project-cache.json')).mode & 0o777).toBe(0o600);
  });

  it.runIf(isPOSIX)('creates a missing data directory readable by its owner only', async () => {
    const dataDir = join(dirs.data, 'fresh');
    await readProjectCached(nodeFS, dataDir, '/repo/a', PROJECT_CACHE_MS, () => 1000, reader());
    expect(statSync(dataDir).mode & 0o777).toBe(0o700);
  });

  // Hooks of parallel tool calls write at once: a rename leaves either answer whole, never a torn file.
  it('leaves no temporary file behind', async () => {
    await readProjectCached(nodeFS, dirs.data, '/repo/a', PROJECT_CACHE_MS, () => 1000, reader());
    expect(readdirSync(dirs.data)).toEqual(['project-cache.json']);
  });
});
