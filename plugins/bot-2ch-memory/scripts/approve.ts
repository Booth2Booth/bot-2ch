import { homedir } from 'node:os';
import { createInterface } from 'node:readline';

import { runApproveCommand } from './approve-command.ts';
import { createNodeProcess, nodeFS } from './platform-node.ts';

// A terminal closed instead of answered (Ctrl-D) is a no.
const ask = (question: string): Promise<string> =>
  new Promise((resolve) => {
    const lines = createInterface({ input: process.stdin, output: process.stderr });
    lines.once('close', () => resolve(''));
    lines.question(question, (answer) => {
      resolve(answer);
      lines.close();
    });
  });

process.exitCode = await runApproveCommand({
  fs: nodeFS,
  run: createNodeProcess().run,
  now: Date.now,
  home: homedir(),
  cwd: process.cwd(),
  argv: process.argv.slice(2),
  isTerminal: process.stdin.isTTY && process.stderr.isTTY,
  ask,
  print: (line) => process.stderr.write(`${line}\n`),
});
