import { randomUUID } from 'node:crypto';
import { mkdirSync, renameSync, writeFileSync } from 'node:fs';
import { mkdir, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import type { FlushOutcome } from './flush.ts';
import type { MCPClient, ToolError } from './mcp.ts';
import { redact } from './redact.ts';
import { fromPromise, fromThrowable, type Result } from './result.ts';
import type { Gate } from './runtime.ts';
import { fieldOf, isRecord, toIOError, type IOError } from './values.ts';

export type LastFlushOutcome = 'posted' | 'empty' | 'failed' | 'not-recorded' | 'gate-off' | 'git-failed' | 'identity-failed' | 'bad-args' | 'unauthorized';

/** One line in <dataDir>/last-flush.json; a reader keeps an outcome or a writer it does not know. */
export type LastFlush = {
  readonly v: 1;
  readonly at: string;
  readonly writer: string;
  readonly outcome: string;
  readonly reason: string;
  readonly key?: string;
  readonly session?: string;
  readonly posted?: number;
};

/** How a flush child run ended, before it is written down. */
export type FlushEnd =
  | { readonly kind: 'badArgs' }
  | { readonly kind: 'gateClosed'; readonly gate: Exclude<Gate, { readonly kind: 'recorded' }> }
  | { readonly kind: 'identityFailed'; readonly key: string; readonly error: IOError }
  | { readonly kind: 'flushed'; readonly key: string; readonly outcomes: readonly FlushOutcome[]; readonly lastError: ToolError | null }
  | { readonly kind: 'stopped'; readonly reason: string };

type Summary = { readonly outcome: LastFlushOutcome; readonly reason: string; readonly key?: string; readonly posted?: number };

/** Records how the flush child gave up or what it posted, so a person or the next session can tell why. */
export type FlushLog = {
  readonly watch: (client: MCPClient) => MCPClient;
  readonly track: (flush: () => Promise<FlushOutcome>) => () => Promise<FlushOutcome>;
  readonly endOf: (key: string) => FlushEnd;
};

const WRITER = 'flush-child';
const REASON_MAX = 200;
const SESSION_LENGTH = 8;
const RETRY = 'the batch waits for the next Stop';
const DIR_MODE = 0o700;
const FILE_MODE = 0o600;

export const lastFlushFileOf = (dataDir: string): string => join(dataDir, 'last-flush.json');

/** At most 200 characters on one line, with anything that looks like a secret redacted. */
export const reasonOf = (text: string): string => redact(text).replace(/\s+/g, ' ').trim().slice(0, REASON_MAX);

// Only the kind and its status, code or reason: a message or a body could carry the post or a token.
const errorOf = (error: ToolError | null): string => {
  if (error === null) return 'unknown';
  switch (error.kind) {
    case 'http':
      return `http ${error.status}`;
    case 'tool':
      return `tool ${error.code}`;
    case 'unauthorized':
      return error.reason;
    case 'network':
    case 'protocol':
      return error.kind;
    default: {
      const _exhaustive: never = error;
      return _exhaustive;
    }
  }
};

const closedGateOf = (gate: Extract<FlushEnd, { readonly kind: 'gateClosed' }>['gate']): Summary => {
  switch (gate.kind) {
    case 'off':
      return { outcome: 'gate-off', reason: 'memory is off: no board URL, or BOT2CH_MEMORY_DISABLED=1' };
    case 'notRecorded':
      return { outcome: 'not-recorded', reason: 'the project is not opted in', key: gate.key };
    case 'unknown':
      return { outcome: 'git-failed', reason: reasonOf(`git: ${gate.reason}; ${RETRY}`) };
    default: {
      const _exhaustive: never = gate;
      return _exhaustive;
    }
  }
};

// A run that posted and then failed is a failure: its last batch still waits.
const flushedOf = ({ key, outcomes, lastError }: Extract<FlushEnd, { readonly kind: 'flushed' }>): Summary => {
  const posted = outcomes.filter((outcome) => outcome.kind === 'posted').length;
  if (outcomes.at(-1)?.kind === 'failed') {
    return lastError?.kind === 'unauthorized'
      ? { outcome: 'unauthorized', reason: errorOf(lastError), key, posted }
      : { outcome: 'failed', reason: reasonOf(`${errorOf(lastError)}; ${RETRY}`), key, posted };
  }
  return posted > 0 ? { outcome: 'posted', reason: `${posted} batch(es) posted`, key, posted } : { outcome: 'empty', reason: 'nothing to post', key, posted };
};

export const flushOutcomeOf = (end: FlushEnd): Summary => {
  switch (end.kind) {
    case 'badArgs':
      return { outcome: 'bad-args', reason: 'missing session id or cwd' };
    case 'gateClosed':
      return closedGateOf(end.gate);
    case 'identityFailed':
      return { outcome: 'identity-failed', reason: `identity: io ${end.error.code ?? 'unknown'}`, key: end.key };
    case 'flushed':
      return flushedOf(end);
    case 'stopped':
      return { outcome: 'failed', reason: reasonOf(`${end.reason}; ${RETRY}`) };
    default: {
      const _exhaustive: never = end;
      return _exhaustive;
    }
  }
};

export const lastFlushOf = (end: FlushEnd, at: Date, sessionID: string | undefined): LastFlush => {
  const { outcome, reason, key, posted } = flushOutcomeOf(end);
  return {
    v: 1,
    at: at.toISOString(),
    writer: WRITER,
    outcome,
    reason,
    ...(key === undefined ? {} : { key }),
    ...(sessionID === undefined || sessionID === '' ? {} : { session: sessionID.slice(0, SESSION_LENGTH) }),
    ...(posted === undefined ? {} : { posted }),
  };
};

export const serializeLastFlush = (record: LastFlush): string => `${JSON.stringify(record)}\n`;

const stringField = (value: unknown, name: string): Readonly<Record<string, string>> => {
  const field = fieldOf(value, name);
  return typeof field === 'string' ? { [name]: field } : {};
};

const countField = (value: unknown): { readonly posted?: number } => {
  const posted = fieldOf(value, 'posted');
  return Number.isSafeInteger(posted) && Number(posted) >= 0 ? { posted: Number(posted) } : {};
};

/** The record a writer left, or null when it is not a v1 record; an optional field of the wrong type is dropped. */
export const readLastFlush = (text: string): LastFlush | null => {
  const parsed = fromThrowable(() => JSON.parse(text) as unknown, String);
  if (!parsed.ok || !isRecord(parsed.value)) return null;
  const { v, at, writer, outcome, reason } = parsed.value;
  if (v !== 1 || typeof at !== 'string' || typeof writer !== 'string' || typeof outcome !== 'string' || typeof reason !== 'string') return null;
  return { v, at, writer, outcome, reason, ...stringField(parsed.value, 'key'), ...stringField(parsed.value, 'session'), ...countField(parsed.value) };
};

// Renamed over the run before, so a reader never sees half a record.
const persist = async (dataDir: string, record: LastFlush): Promise<void> => {
  const file = lastFlushFileOf(dataDir);
  const temp = `${file}.${randomUUID()}.tmp`;
  await mkdir(dataDir, { recursive: true, mode: DIR_MODE });
  await writeFile(temp, serializeLastFlush(record), { mode: FILE_MODE });
  await rename(temp, file);
};

/** Why the child was stopped: the hard stop passes no value, an uncaught error is named by its name only. */
export const stopReasonOf = (thrown: unknown, hardStop: boolean): string => {
  if (hardStop) return 'hard stop';
  return `uncaught: ${thrown instanceof Error ? thrown.name : typeof thrown}`;
};

// For a process that is about to exit: no await can run there, so the write is synchronous.
export const writeLastFlushSync = (dataDir: string, record: LastFlush): Result<void, IOError> =>
  fromThrowable(() => {
    const file = lastFlushFileOf(dataDir);
    const temp = `${file}.${randomUUID()}.tmp`;
    mkdirSync(dataDir, { recursive: true, mode: DIR_MODE });
    writeFileSync(temp, serializeLastFlush(record), { mode: FILE_MODE });
    renameSync(temp, file);
  }, toIOError);

export const writeLastFlush = (dataDir: string, record: LastFlush): Promise<Result<void, IOError>> => fromPromise(persist(dataDir, record), toIOError);

export const createFlushLog = (): FlushLog => {
  let outcomes: readonly FlushOutcome[] = [];
  let lastError: ToolError | null = null;
  const watch = (client: MCPClient): MCPClient => ({
    call: async (name, args) => {
      const result = await client.call(name, args);
      lastError = result.ok ? null : result.error;
      return result;
    },
  });
  const track = (flush: () => Promise<FlushOutcome>) => async (): Promise<FlushOutcome> => {
    const outcome = await flush();
    outcomes = [...outcomes, outcome];
    return outcome;
  };
  return { watch, track, endOf: (key) => ({ kind: 'flushed', key, outcomes, lastError }) };
};
