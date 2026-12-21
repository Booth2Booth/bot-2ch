import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path, { join } from 'node:path';

import { afterAll, expect } from 'vitest';

import { isPluginTest } from './plugin-test-path.ts';

// Mutants turn path strings into "xyzzy" or "": a relative path then lands in the cwd, so plugin tests run in a temp dir.
const ROOT = process.cwd();

const isolate = (): void => {
  const home = process.cwd();
  const dir = mkdtempSync(join(tmpdir(), 'bot2ch-plugin-test-'));
  process.chdir(dir);
  afterAll(() => {
    process.chdir(home);
    rmSync(dir, { recursive: true, force: true });
  });
};

if (isPluginTest(path, ROOT, expect.getState().testPath ?? '')) isolate();
