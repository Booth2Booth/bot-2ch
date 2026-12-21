import { realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, isAbsolute, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

const REPO_ROOT = dirname(dirname(fileURLToPath(import.meta.url)));

describe('plugins/vitest.setup.ts', () => {
  it('runs plugin tests in a temp dir, so a path a mutant breaks never lands in the repository', () => {
    // native: on Windows it expands 8.3 short names (RUNNER~1), which tmpdir() and the cwd may spell differently.
    const cwd = realpathSync.native(process.cwd());
    const fromRepo = relative(realpathSync.native(REPO_ROOT), cwd);
    expect(fromRepo.startsWith('..') || isAbsolute(fromRepo)).toBe(true);
    expect(relative(realpathSync.native(tmpdir()), cwd).split(sep)).toEqual([expect.stringMatching(/^bot2ch-plugin-test-/)]);
  });
});
