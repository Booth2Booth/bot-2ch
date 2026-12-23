import { describe, expect, it } from 'vitest';

import { baseName, dirName, isAbsolutePath, joinPath, toSlashes, within, samePath } from './path.ts';

describe('joinPath', () => {
  it.each([
    [['/data', 'spool'], '/data/spool'],
    [['/home/u', '.config', 'bot-2ch'], '/home/u/.config/bot-2ch'],
    [['/data/', 'x'], '/data/x'],
    [['/data//', 'x'], '/data/x'],
    [['/data', '/x'], '/data/x'],
    [['/data', '//x'], '/data/x'],
    [['/data', 'a/b'], '/data/a/b'],
    [['/', 'x'], '/x'],
    [['C:\\Users\\u', '.config'], 'C:\\Users\\u/.config'],
    [['C:\\Users\\u\\', 'x'], 'C:\\Users\\u/x'],
    [['rel', 'x'], 'rel/x'],
    [['only'], 'only'],
  ])('%j → %s', ([first, ...rest], joined) => {
    expect(joinPath(first ?? '', ...rest)).toBe(joined);
  });
});

describe('baseName', () => {
  it.each([
    ['/repo/src/a.ts', 'a.ts'],
    ['C:\\repo\\src\\a.ts', 'a.ts'],
    ['/repo/src/', 'src'],
    ['/repo/src//', 'src'],
    ['C:\\repo\\', 'repo'],
    ['a.ts', 'a.ts'],
    ['/', ''],
    ['', ''],
  ])('%s → %s', (path, name) => {
    expect(baseName(path)).toBe(name);
  });
});

describe('dirName', () => {
  it.each([
    ['/home/u/.config/bot-2ch/auth/portal.json', '/home/u/.config/bot-2ch/auth'],
    ['C:\\Users\\u\\auth\\portal.json', 'C:\\Users\\u\\auth'],
    ['/a', '/'],
    ['/a/b/', '/a'],
    ['/a/b//', '/a'],
    ['a', '.'],
  ])('%s → %s', (path, dir) => {
    expect(dirName(path)).toBe(dir);
  });
});

describe('toSlashes', () => {
  it('writes every backslash as /', () => {
    expect(toSlashes('src\\a\\b.ts')).toBe('src/a/b.ts');
    expect(toSlashes('src/a.ts')).toBe('src/a.ts');
  });
});

describe('isAbsolutePath', () => {
  it.each([
    ['/repo', true],
    ['\\repo', true],
    ['C:\\repo', true],
    ['c:/repo', true],
    ['C:', false],
    ['C:repo', false],
    ['repo/a', false],
    ['', false],
  ])('%s → %s', (path, absolute) => {
    expect(isAbsolutePath(path)).toBe(absolute);
  });
});

describe('samePath', () => {
  it.each([
    ['/repo', '/repo', true],
    ['/repo/', '/repo', true],
    ['/repo/a/..', '/repo', true],
    ['C:\\Users\\u\\Repo', 'c:/users/U/repo', true],
    ['/repo', '/Repo', false],
    ['/repo', '/repo/src', false],
    ['/repo/src', '/repo', false],
    ['/a', '/b', false],
    ['repo', 'repo', false],
    ['/repo', 'repo', false],
  ])('%s and %s: %s', (a, b, same) => {
    expect(samePath(a, b)).toBe(same);
  });
});

describe('within', () => {
  it.each([
    ['/repo', '/repo/src/a.ts', 'src/a.ts'],
    ['/repo/', '/repo/src/a.ts', 'src/a.ts'],
    ['/repo', '/repo//src/./a.ts', 'src/a.ts'],
    ['/repo', '/repo/x/../src/a.ts', 'src/a.ts'],
    ['/repo', '/repo/..notes.md', '..notes.md'],
    ['/repo', '/../repo/a.ts', 'a.ts'],
    ['C:\\Users\\u\\repo', 'C:\\Users\\u\\repo\\src\\wired.ts', 'src/wired.ts'],
    ['C:\\Users\\u\\repo', 'c:/Users/u/repo/src/wired.ts', 'src/wired.ts'],
    ['C:/Users/u/repo', 'C:\\Users\\u\\repo\\src\\wired.ts', 'src/wired.ts'],
    // git reports the on-disk spelling; a path the model wrote may differ in case anywhere on a Windows drive.
    ['C:/Users/napo/ghq/Repo', 'c:\\users\\napo\\GHQ\\repo\\src\\Path.ts', 'src/Path.ts'],
    ['C:\\Repo', 'C:\\repo\\a.ts', 'a.ts'],
  ])('%s holds %s as %s', (base, path, rel) => {
    expect(within(base, path)).toBe(rel);
  });

  it.each([
    ['the base itself', '/repo', '/repo'],
    ['a sibling that starts like it', '/repo', '/repo-other/a.ts'],
    ['the parent', '/repo', '/'],
    ['a path that climbs out', '/repo', '/repo/../etc/hosts'],
    ['another drive', 'C:\\repo', 'D:\\repo\\a.ts'],
    ['a different case on a POSIX path', '/Repo', '/repo/a.ts'],
    ['a different case under a POSIX folder named like a drive', '/C:/Repo', '/C:/repo/a.ts'],
    ['a relative path', '/repo', 'src/a.ts'],
    ['a relative path that starts with the base name', '/repo', 'repo/a.ts'],
    ['a relative base', 'repo', '/repo/a.ts'],
    ['a first segment that only looks like a drive', '/ab:', '/aB:/x'],
    ['a first segment that starts like a drive', '/c:x', '/C:x/a'],
    ['a later segment that looks like a drive', '/r/c:', '/r/C:/a'],
  ])('holds nothing for %s', (_name, base, path) => {
    expect(within(base, path)).toBeNull();
  });
});
