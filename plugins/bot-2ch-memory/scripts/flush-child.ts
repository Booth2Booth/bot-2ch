import { homedir } from 'node:os';

import { flushBatches } from './flush-batches.ts';
import { runFlush } from './flush.ts';
import { authorFor, loadIdentity, saveTrip } from './identity.ts';
import { createMCPClient } from './mcp.ts';
import { createFlushLog, lastFlushOf, writeLastFlush, type FlushEnd } from './last-flush.ts';
import { dataDirOf, FLUSH_GIT_TIMEOUT_MS, loadGate, type Gate } from './runtime.ts';
import { createFileThreadCache } from './spool.ts';
import { createCommandRunner } from './summarize.ts';

const CALL_TIMEOUT_MS = 5000;
// Below spool's STALE_FLUSH_MS, so a child that hangs is gone before another flush may reclaim its batch.
const HARD_STOP_MS = 4 * 60_000;

const startedAt = Date.now();
const runner = createCommandRunner();

const exit = (): never => process.exit(0);
const stop = (): never => {
  runner.killAll();
  return exit();
};

process.on('uncaughtException', stop);
process.on('unhandledRejection', stop);
setTimeout(stop, HARD_STOP_MS).unref();

const flushRecorded = async (gate: Extract<Gate, { readonly kind: 'recorded' }>, sessionID: string): Promise<FlushEnd> => {
  const identity = await loadIdentity(gate.dataDir, gate.config.secret, gate.agent);
  if (!identity.ok) return { kind: 'identityFailed', key: gate.key, error: identity.error };
  const log = createFlushLog();
  const deps = {
    dataDir: gate.dataDir,
    sessionID,
    client: log.watch(createMCPClient(gate.config, { home: homedir(), dataDir: gate.dataDir, fetchFn: fetch, timeoutMS: CALL_TIMEOUT_MS, now: Date.now })),
    board: gate.config.board,
    author: authorFor(gate.config.name, identity.value.secret, gate.agent),
    key: gate.key,
    cache: createFileThreadCache(gate.dataDir),
    agent: gate.agent,
    home: homedir(),
    summarizer: gate.config.summarizer,
    run: runner.run,
    now: Date.now,
  };
  await flushBatches({ flush: log.track(() => runFlush(deps)), saveTrip: (trip) => saveTrip(gate.dataDir, identity.value.secret, gate.agent, trip), now: Date.now, startedAt });
  return log.endOf(gate.key);
};

// A git that failed leaves the spool alone: the batch goes out at the next Stop.
const flushIn = async (sessionID: string, cwd: string): Promise<FlushEnd> => {
  const gate = await loadGate(process.env, homedir(), cwd, undefined, { gitTimeoutMS: FLUSH_GIT_TIMEOUT_MS });
  return gate.kind === 'recorded' ? flushRecorded(gate, sessionID) : { kind: 'gateClosed', gate };
};

const main = async (): Promise<void> => {
  const [sessionID, cwd] = process.argv.slice(2);
  const end = sessionID === undefined || cwd === undefined ? { kind: 'badArgs' as const } : await flushIn(sessionID, cwd);
  await writeLastFlush(dataDirOf(process.env, homedir()), lastFlushOf(end, new Date(), sessionID));
};

await main();
exit();
