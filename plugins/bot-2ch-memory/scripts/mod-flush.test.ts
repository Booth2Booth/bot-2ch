import { describe, expect, it } from 'vitest';

import type { MemoryConfig } from './config.ts';
import type { FlushEnd } from './last-flush.ts';
import type { MCPClient } from './mcp.ts';
import {
  MOD_BATCH_WINDOW_MS,
  budgetedClient,
  createModFlusher,
  fx,
  MIN_CALL_MS,
  MOD_FLUSH_BUDGET_MS,
  POST_RESERVE_MS,
  summaryMSLeft,
  transition,
  type FlushRequest,
  type ModFlushEvent,
  type ModFlushState,
} from './mod-flush.ts';
import { ok } from './result.ts';
import type { Gate } from './runtime.ts';

const CONFIG: MemoryConfig = {
  url: 'https://bbs.example.com',
  portalURL: null,
  toolPrefix: 'bot2ch_',
  board: 'agent-memory',
  name: 'claude-code',
  summarizer: 'none',
  include: [],
  secret: null,
  legacyServiceToken: false,
};

const RECORDED: Extract<Gate, { readonly kind: 'recorded' }> = { kind: 'recorded', config: CONFIG, agent: 'claude-code', key: 'example.com/o/r', root: '/r', dataDir: '/d' };
const CLOSED: Gate = { kind: 'notRecorded', key: 'example.com/o/r' };
const FLUSHED: FlushEnd = { kind: 'flushed', key: 'example.com/o/r', outcomes: [{ kind: 'posted', trip: null }], lastError: null };
const CLOSED_END: FlushEnd = { kind: 'gateClosed', gate: { kind: 'notRecorded', key: 'example.com/o/r' } };

const A: FlushRequest = { sessionID: 'sa' };
const B: FlushRequest = { sessionID: 'sb' };
const RUN = { ...A, deadline: 100 + MOD_FLUSH_BUDGET_MS };

const IDLE: ModFlushState = { kind: 'idle' };
const GATING: ModFlushState = { kind: 'gating', run: RUN, queued: null };
const FLUSHING: ModFlushState = { kind: 'flushing', run: RUN, gate: RECORDED, queued: null };
const LOGGING: ModFlushState = { kind: 'logging', run: RUN, end: FLUSHED, queued: null };

const REQUESTED_B: ModFlushEvent = { kind: 'requested', request: B, now: 500 };
const GATED: ModFlushEvent = { kind: 'gated', gate: RECORDED };
const GATED_CLOSED: ModFlushEvent = { kind: 'gated', gate: CLOSED };
const DONE: ModFlushEvent = { kind: 'flushed', end: FLUSHED };
const LOGGED: ModFlushEvent = { kind: 'logged', now: 900 };

describe('transition', () => {
  it.each<[string, ModFlushState, ModFlushEvent, ModFlushState]>([
    ['idle starts a run with its own deadline', IDLE, { kind: 'requested', request: A, now: 100 }, GATING],
    ['idle ignores a gate answer', IDLE, GATED, IDLE],
    ['idle ignores a flush end', IDLE, DONE, IDLE],
    ['idle ignores a record', IDLE, LOGGED, IDLE],
    ['gating queues a request', GATING, REQUESTED_B, { ...GATING, queued: B }],
    ['gating flushes a recorded gate', GATING, GATED, FLUSHING],
    ['gating records a closed gate without a flush', GATING, GATED_CLOSED, { kind: 'logging', run: RUN, end: CLOSED_END, queued: null }],
    ['gating ignores a flush end', GATING, DONE, GATING],
    ['gating ignores a record', GATING, LOGGED, GATING],
    ['flushing queues a request', FLUSHING, REQUESTED_B, { ...FLUSHING, queued: B }],
    ['flushing ignores a gate answer', FLUSHING, GATED, FLUSHING],
    ['flushing records how the flush ended', FLUSHING, DONE, LOGGING],
    ['flushing ignores a record', FLUSHING, LOGGED, FLUSHING],
    ['logging queues a request', LOGGING, REQUESTED_B, { ...LOGGING, queued: B }],
    ['logging ignores a gate answer', LOGGING, GATED, LOGGING],
    ['logging ignores a flush end', LOGGING, DONE, LOGGING],
    ['logging goes idle with nothing queued', LOGGING, LOGGED, IDLE],
    ['logging starts the queued request with a deadline of its own', { ...LOGGING, queued: B }, LOGGED, { kind: 'gating', run: { ...B, deadline: 900 + MOD_FLUSH_BUDGET_MS }, queued: null }],
  ])('%s', (_name, state, event, expected) => {
    expect(transition(state, event)).toEqual(expected);
  });

  it('keeps the latest of two requests that come in during a run', () => {
    const later: FlushRequest = { sessionID: 'sc' };
    expect(transition(transition(GATING, REQUESTED_B), { kind: 'requested', request: later, now: 600 })).toEqual({ ...GATING, queued: later });
  });
});

describe('fx', () => {
  it.each<[string, ModFlushState, ReturnType<typeof fx>]>([
    ['idle does nothing', IDLE, { kind: 'none' }],
    ['gating decides the gate', GATING, { kind: 'gate', run: RUN }],
    ['flushing flushes under the gate', FLUSHING, { kind: 'flush', run: RUN, gate: RECORDED }],
    ['logging writes the record', LOGGING, { kind: 'log', run: RUN, end: FLUSHED }],
  ])('%s', (_name, state, expected) => {
    expect(fx(state)).toEqual(expected);
  });
});

describe('the budget', () => {
  // $.session.waitUntil holds a headless run for at most 30 s; the restore and the record need the rest.
  it('ends a flush well inside the 30 s a headless run waits', () => {
    expect([MOD_FLUSH_BUDGET_MS, POST_RESERVE_MS, MIN_CALL_MS, MOD_BATCH_WINDOW_MS]).toEqual([26_000, 6_000, 1_000, 20_000]);
  });

  it.each<[number, number]>([
    [26_000, 20_000],
    [6000, 0],
    [1000, -5000],
  ])('leaves the post its reserve out of the %i ms left: %i for the summary', (left, expected) => {
    expect(summaryMSLeft(left)).toBe(expected);
  });
});

describe('budgetedClient', () => {
  const calls: string[] = [];
  const client: MCPClient = {
    call: async (name) => {
      calls.push(name);
      return ok({ name });
    },
  };

  it('passes a call on while a call still fits, and refuses one once it does not', async () => {
    calls.length = 0;
    const left = [MIN_CALL_MS, MIN_CALL_MS - 1];
    const budgeted = budgetedClient(client, () => left.shift() ?? 0);
    expect([await budgeted.call('post', {}), await budgeted.call('post', {}), calls]).toEqual([
      ok({ name: 'post' }),
      { ok: false, error: { kind: 'network', message: 'the flush has no time left for a call' } },
      ['post'],
    ]);
  });
});

type Step = { readonly kind: string; readonly sessionID: string };

const deferred = () => {
  let resolve: () => void = () => undefined;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
};

describe('createModFlusher', () => {
  const setUp = (gates: Readonly<Record<string, Gate | Error>> = {}) => {
    const steps: Step[] = [];
    const held = deferred();
    let holding = false;
    const flusher = createModFlusher({
      now: () => 100,
      gate: async (run) => {
        steps.push({ kind: `gate@${run.deadline}`, sessionID: run.sessionID });
        const gate = gates[run.sessionID] ?? RECORDED;
        if (gate instanceof Error) throw gate;
        return gate;
      },
      flush: async (run) => {
        steps.push({ kind: 'flush', sessionID: run.sessionID });
        if (holding) await held.promise;
        return FLUSHED;
      },
      log: async (run, end) => {
        steps.push({ kind: `log ${end.kind}${end.kind === 'gateClosed' ? ` ${end.gate.kind}` : ''}`, sessionID: run.sessionID });
      },
    });
    return {
      steps,
      flusher,
      hold: () => {
        holding = true;
      },
      release: held.resolve,
    };
  };

  it('gates, flushes and records a request, and settles once it is idle again', async () => {
    const { steps, flusher } = setUp();
    await flusher.request(A);
    expect(steps).toEqual([
      { kind: `gate@${100 + MOD_FLUSH_BUDGET_MS}`, sessionID: 'sa' },
      { kind: 'flush', sessionID: 'sa' },
      { kind: 'log flushed', sessionID: 'sa' },
    ]);
  });

  it('runs a request that came in during a flush after it, and settles both callers only then', async () => {
    const { steps, flusher, hold, release } = setUp();
    hold();
    const first = flusher.request(A);
    await new Promise((resolve) => setTimeout(resolve, 0));
    const second = flusher.request(B);
    release();
    await Promise.all([first, second]);
    expect(steps.map((step) => `${step.kind.replace(/@\d+/, '')} ${step.sessionID}`)).toEqual(['gate sa', 'flush sa', 'log flushed sa', 'gate sb', 'flush sb', 'log flushed sb']);
  });

  it('records a gate that threw as unknown, so the spool waits for the next turn', async () => {
    const { steps, flusher } = setUp({ sa: new Error('git died') });
    await flusher.request(A);
    expect(steps.map((step) => step.kind.replace(/@\d+/, ''))).toEqual(['gate', 'log gateClosed unknown']);
  });

  it('records a closed gate without flushing', async () => {
    const { steps, flusher } = setUp({ sa: CLOSED });
    await flusher.request(A);
    expect(steps.map((step) => step.kind.replace(/@\d+/, ''))).toEqual(['gate', 'log gateClosed notRecorded']);
  });

  it('records a flush that threw as stopped, and still settles', async () => {
    const logged: FlushEnd[] = [];
    const flusher = createModFlusher({
      now: () => 0,
      gate: async () => RECORDED,
      flush: async () => Promise.reject(new TypeError('boom')),
      log: async (_run, end) => {
        logged.push(end);
      },
    });
    await flusher.request(A);
    expect(logged).toEqual([{ kind: 'stopped', reason: 'uncaught: TypeError' }]);
  });

  it('settles even when the record cannot be written', async () => {
    const flusher = createModFlusher({ now: () => 0, gate: async () => CLOSED, flush: async () => FLUSHED, log: async () => Promise.reject(new Error('EINSECURE')) });
    await expect(flusher.request(A)).resolves.toBeUndefined();
  });

  it.each<[string, unknown, string]>([
    ['an Error by its message', new Error('git died'), 'git died'],
    ['anything else by its text', 'no git', 'no git'],
  ])('names a gate that threw %s', async (_name, thrown, reason) => {
    const logged: FlushEnd[] = [];
    const flusher = createModFlusher({
      now: () => 0,
      gate: async () => Promise.reject(thrown),
      flush: async () => FLUSHED,
      log: async (_run, end) => {
        logged.push(end);
      },
    });
    await flusher.request(A);
    expect(logged).toEqual([{ kind: 'gateClosed', gate: { kind: 'unknown', reason } }]);
  });

  it('settles a request only once its record is written', async () => {
    const written: string[] = [];
    const flusher = createModFlusher({
      now: () => 0,
      gate: async () => CLOSED,
      flush: async () => FLUSHED,
      log: async () => {
        await new Promise((resolve) => setTimeout(resolve, 5));
        written.push('record');
      },
    });
    await flusher.request(A);
    expect(written).toEqual(['record']);
  });
});
