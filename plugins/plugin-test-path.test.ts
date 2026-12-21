import { posix, win32 } from 'node:path';

import { describe, expect, it } from 'vitest';

import { isPluginTest } from './plugin-test-path.ts';

describe('isPluginTest', () => {
  it('takes a test below plugins/ of the root', () => {
    expect(isPluginTest(posix, '/repo', '/repo/plugins/bot-2ch-memory/scripts/spool.test.ts')).toBe(true);
  });

  // vitest names a test with forward slashes on Windows too, and its drive letter may differ in case from the cwd's.
  it('takes a Windows test path written with forward slashes', () => {
    expect(isPluginTest(win32, 'C:\\repo', 'C:/repo/plugins/bot-2ch-memory/scripts/spool.test.ts')).toBe(true);
    expect(isPluginTest(win32, 'C:\\repo', 'c:/repo/plugins/vitest.setup.test.ts')).toBe(true);
  });

  it('leaves tests outside plugins/, and an unnamed test', () => {
    expect(isPluginTest(posix, '/repo', '/repo/scripts/push-gate.test.ts')).toBe(false);
    expect(isPluginTest(posix, '/repo', '/repo/plugins-other/a.test.ts')).toBe(false);
    expect(isPluginTest(posix, '/repo', '/elsewhere/plugins/a.test.ts')).toBe(false);
    expect(isPluginTest(win32, 'C:\\repo', 'C:/repo/scripts/push-gate.test.ts')).toBe(false);
    expect(isPluginTest(posix, '/repo', '')).toBe(false);
  });
});
