import { spawn } from 'node:child_process';
import { homedir } from 'node:os';

import { runLoginCommand } from './login-command.ts';
import { listenForCallback } from './oauth-callback.ts';
import { openBrowser } from './open-browser.ts';
import { nodeFS } from './platform-node.ts';

process.exitCode = await runLoginCommand({
  fs: nodeFS,
  env: process.env,
  home: homedir(),
  argv: process.argv.slice(2),
  fetchFn: fetch,
  now: Date.now,
  openBrowser: (url) => openBrowser(url, spawn, process.platform, homedir()),
  print: (line) => process.stderr.write(`${line}\n`),
  output: (line) => process.stdout.write(`${line}\n`),
  listen: listenForCallback,
});
