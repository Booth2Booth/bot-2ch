import { homedir } from 'node:os';

import { flushBatches } from './flush-batches.ts';
import { runFlush } from './flush.ts';
import { authorFor, loadIdentity, saveTrip } from './identity.ts';
import { createMCPClient } from './mcp.ts';
import { loadGate } from './runtime.ts';
import { createNodeProcess, nodeFS } from './platform-node.ts';
import { createFileThreadCache } from './spool.ts';

const CALL_TIMEOUT_MS = 5000;
// Below spool's STALE_FLUSH_MS, so a child that hangs is gone before another flush may reclaim its batch.
const HARD_STOP_MS = 4 * 60_000;

const startedAt = Date.now();
const runner = createNodeProcess();

const exit = (): never => process.exit(0);
const stop = (): never => {
  runner.killAll();
  return exit();
};

process.on('uncaughtException', stop);
process.on('unhandledRejection', stop);
setTimeout(stop, HARD_STOP_MS).unref();

const main = async (): Promise<void> => {
  const [sessionID, cwd] = process.argv.slice(2);
  if (sessionID === undefined || cwd === undefined) return;
  const gate = await loadGate({ run: runner.run, fs: nodeFS, now: Date.now }, process.env, homedir(), cwd);
  if (gate.kind !== 'recorded') return;
  const identity = await loadIdentity(nodeFS, gate.dataDir, gate.config.secret, gate.agent);
  if (!identity.ok) return;
  const deps = {
    fs: nodeFS,
    dataDir: gate.dataDir,
    sessionID,
    client: createMCPClient(gate.config, { fs: nodeFS, home: homedir(), dataDir: gate.dataDir, fetchFn: fetch, timeoutMS: CALL_TIMEOUT_MS, now: Date.now }),
    board: gate.config.board,
    author: authorFor(gate.config.name, identity.value.secret, gate.agent),
    key: gate.key,
    cache: createFileThreadCache(nodeFS, gate.dataDir),
    agent: gate.agent,
    home: homedir(),
    summarizer: gate.config.summarizer,
    run: runner.run,
    parentEnv: process.env,
    now: Date.now,
  };
  await flushBatches({ flush: () => runFlush(deps), saveTrip: (trip) => saveTrip(nodeFS, gate.dataDir, identity.value.secret, gate.agent, trip), now: Date.now, startedAt });
};

await main();
exit();
