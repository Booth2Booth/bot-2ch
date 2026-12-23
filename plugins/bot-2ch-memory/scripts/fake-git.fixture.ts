import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

import type { RunProcess } from './platform.ts';
import { err } from './result.ts';

/** JS a fake git runs first: `args` holds its arguments without the leading -C and -c options; a case that does not exit falls through to the real git. */
export type GitCase = string;

export const onCommand = (command: string, action: string): GitCase => `if (args[0] === ${JSON.stringify(command)}) { ${action} }`;
export const when = (condition: string, action: string): GitCase => `if (${condition}) { ${action} }`;
export const exitWith = (code: number, stdout = ''): string => `await exit(${code}, ${JSON.stringify(stdout)});`;
// A fake that ends with this code reads as a run that failed (a signal, on POSIX): Windows has no signals to send.
const FAILED_EXIT = 197;
/** The run fails as one that died of a signal does, on every OS. */
export const FAIL = `await exit(${FAILED_EXIT}, '');`;
export const sleepMS = (ms: number): string => `sleep(${ms});`;
export const overflow = (bytes: number): string => `await exit(0, Buffer.alloc(${bytes}));`;
export const logTo = (file: string): GitCase => `appendFileSync(${JSON.stringify(file)}, args.join(' ') + '\\n');`;

const scriptOf = (cases: readonly GitCase[]): string =>
  [
    "import { appendFileSync } from 'node:fs';",
    "import { spawnSync } from 'node:child_process';",
    'const given = process.argv.slice(2);',
    "const command = given.findIndex((arg, index) => index % 2 === 0 && arg !== '-C' && arg !== '-c');",
    'const args = given.slice(command);',
    'const sleep = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);',
    'const exit = async (code, data) => { await new Promise((resolve) => process.stdout.write(data, resolve)); process.exit(code); };',
    ...cases,
    "process.exit(spawnSync('git', given, { stdio: 'inherit' }).status ?? 1);",
  ].join('\n');

export type FakeGit = { readonly run: RunProcess; readonly use: (dir: string, cases: readonly GitCase[]) => void; readonly reset: () => void };

/**
 * run, except that while a fake is in use every `git …` starts as `node <fake> …`. Windows cannot start a
 * `#!/bin/sh` script found on PATH, and a Node script started through process.execPath runs on every OS.
 */
export const createFakeGit = (run: RunProcess): FakeGit => {
  let script: string | null = null;
  return {
    run: async ([command, ...args], init) => {
      if (command !== 'git' || script === null) return run([command, ...args], init);
      const outcome = await run([process.execPath, script, ...args], init);
      return outcome.ok && outcome.value.exitCode === FAILED_EXIT ? err({ kind: 'failed', message: `Command failed: git ${args.join(' ')}` }) : outcome;
    },
    use: (dir, cases) => {
      script = join(dir, 'git.mjs');
      writeFileSync(script, scriptOf(cases));
    },
    reset: () => {
      script = null;
    },
  };
};
