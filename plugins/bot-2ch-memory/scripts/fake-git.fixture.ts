import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

import type { RunProcess } from './platform.ts';

/** JS a fake git runs first: `args` holds its arguments; a case that does not exit falls through to the real git. */
export type GitCase = string;

export const onCommand = (command: string, action: string): GitCase => `if (args[0] === ${JSON.stringify(command)}) { ${action} }`;
export const when = (condition: string, action: string): GitCase => `if (${condition}) { ${action} }`;
export const exitWith = (code: number, stdout = ''): string => `await exit(${code}, ${JSON.stringify(stdout)});`;
/** SIGKILL on POSIX; on Windows process.kill ends the process with an exit code instead. */
export const DIE = 'die();';
export const sleepMS = (ms: number): string => `sleep(${ms});`;
export const overflow = (bytes: number): string => `await exit(0, Buffer.alloc(${bytes}));`;
export const logTo = (file: string): GitCase => `appendFileSync(${JSON.stringify(file)}, args.join(' ') + '\\n');`;

const scriptOf = (cases: readonly GitCase[]): string =>
  [
    "import { appendFileSync } from 'node:fs';",
    "import { spawnSync } from 'node:child_process';",
    'const args = process.argv.slice(2);',
    'const sleep = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);',
    'const exit = async (code, data) => { await new Promise((resolve) => process.stdout.write(data, resolve)); process.exit(code); };',
    "const die = () => { process.kill(process.pid, 'SIGKILL'); sleep(60_000); };",
    ...cases,
    "process.exit(spawnSync('git', args, { stdio: 'inherit' }).status ?? 1);",
  ].join('\n');

export type FakeGit = { readonly run: RunProcess; readonly use: (dir: string, cases: readonly GitCase[]) => void; readonly reset: () => void };

/**
 * run, except that while a fake is in use every `git …` starts as `node <fake> …`. Windows cannot start a
 * `#!/bin/sh` script found on PATH, and a Node script started through process.execPath runs on every OS.
 */
export const createFakeGit = (run: RunProcess): FakeGit => {
  let script: string | null = null;
  return {
    run: async ([command, ...args], init) => (command === 'git' && script !== null ? run([process.execPath, script, ...args], init) : run([command, ...args], init)),
    use: (dir, cases) => {
      script = join(dir, 'git.mjs');
      writeFileSync(script, scriptOf(cases));
    },
    reset: () => {
      script = null;
    },
  };
};
