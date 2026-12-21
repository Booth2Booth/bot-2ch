import { describe, expect, it } from 'vitest';

import { createMemoryFiles } from './mod-host.fixture.ts';

// Windows' `claude plugin test` hands $.fs hooks native paths (C:\work\repo\…) for the POSIX paths the mod asked for.
describe('createMemoryFiles, a Windows-style path', () => {
  it('finds a seeded POSIX file by its drive-letter, backslash form', () => {
    const files = createMemoryFiles({ '/work/repo/.bot2ch-memory': 'x' });
    expect([files.has('C:\\work\\repo\\.bot2ch-memory'), files.text('C:\\work\\repo\\.bot2ch-memory'), files.stat('C:\\work\\repo\\.bot2ch-memory').realPath]).toEqual([
      true,
      'x',
      '/work/repo/.bot2ch-memory',
    ]);
  });

  it('keeps a file written by its native path under the POSIX path', () => {
    const files = createMemoryFiles({}, ['/data']);
    files.write('C:\\data\\spool\\a.jsonl', 'line');
    expect([files.paths(), files.text('/data/spool/a.jsonl'), files.isDir('C:\\data\\spool'), files.list('C:\\data')]).toEqual([
      ['/data/spool/a.jsonl'],
      'line',
      true,
      [{ name: 'spool', kind: 'dir' }],
    ]);
  });

  it('renames and removes by native paths', () => {
    const files = createMemoryFiles({ '/data/a.tmp': 'a' });
    files.rename('C:\\data\\a.tmp', 'D:\\data\\a.json');
    expect(files.paths()).toEqual(['/data/a.json']);
    files.remove('c:\\data\\a.json');
    expect(files.paths()).toEqual([]);
  });

  it('keeps a POSIX path as it is', () => {
    const files = createMemoryFiles({ '/work/C:/x': 'y' });
    expect(files.paths()).toEqual(['/work/C:/x']);
  });
});

describe('createMemoryFiles, a write at a version', () => {
  it('creates a file at version 0 only while it is absent, and writes it at the version it stands at', () => {
    const files = createMemoryFiles({ '/data/held': 'x' });
    expect([files.write('/data/a.lock', '', 0), files.write('/data/a.lock', 'again', 0), files.write('/data/held', 'y', 0)]).toEqual([
      { isSet: true, version: 1 },
      { isSet: false, version: 1 },
      { isSet: false, version: 1 },
    ]);
    expect([files.write('/data/held', 'y', 1), files.write('/data/held', 'z'), files.text('/data/held'), files.text('/data/a.lock')]).toEqual([
      { isSet: true, version: 2 },
      { isSet: true, version: 3 },
      'z',
      '',
    ]);
    files.remove('/data/a.lock');
    expect(files.write('/data/a.lock', '', 0)).toEqual({ isSet: true, version: 1 });
  });
});
