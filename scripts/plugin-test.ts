// Runs a mod's `claude plugin test` on a copy of the plugin without its vitest files: the kit loads every *.test.ts
// under the folder, and a vitest file (it imports vitest and node:*) cannot load there.
//   node scripts/plugin-test.ts plugins/bot-2ch-memory
import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join, resolve } from 'node:path';

const isVitestFile = (path: string): boolean => /\.(?:test|spec)\.ts$/.test(path);

const pluginDir = resolve(process.argv[2] ?? 'plugins/bot-2ch-memory');
const staging = mkdtempSync(join(tmpdir(), 'plugin-test-'));
const staged = join(staging, basename(pluginDir));

try {
  cpSync(pluginDir, staged, { recursive: true, filter: (source) => !isVitestFile(source) });
  const run = spawnSync('claude', ['plugin', 'test', staged], { stdio: 'inherit' });
  process.exitCode = run.status ?? 1;
} finally {
  rmSync(staging, { recursive: true, force: true });
}
