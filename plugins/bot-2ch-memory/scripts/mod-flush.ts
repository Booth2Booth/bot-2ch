import { stopReasonOf, type FlushEnd } from './last-flush.ts';
import type { MCPClient } from './mcp.ts';
import { err, fromPromise } from './result.ts';
import { FLUSH_GIT_TIMEOUT_MS, type Gate } from './runtime.ts';

type Recorded = Extract<Gate, { readonly kind: 'recorded' }>;

/** What a main-loop turn asks for: the session that spooled it and the checkout its gate is decided in. */
export type FlushRequest = { readonly sessionID: string; readonly root: string };

/** A request being run, and the time by which it must be done. */
export type FlushRun = FlushRequest & { readonly deadline: number };

/** One flush at a time; a request during a run waits as queued (the latest wins) and runs after it (specs/memory-mod-flush.qnt). */
export type ModFlushState =
  | { readonly kind: 'idle' }
  | { readonly kind: 'gating'; readonly run: FlushRun; readonly queued: FlushRequest | null }
  | { readonly kind: 'flushing'; readonly run: FlushRun; readonly gate: Recorded; readonly queued: FlushRequest | null }
  | { readonly kind: 'logging'; readonly run: FlushRun; readonly end: FlushEnd; readonly queued: FlushRequest | null };

export type ModFlushEvent =
  | { readonly kind: 'requested'; readonly request: FlushRequest; readonly now: number }
  | { readonly kind: 'gated'; readonly gate: Gate }
  | { readonly kind: 'flushed'; readonly end: FlushEnd }
  | { readonly kind: 'logged'; readonly now: number };

export type ModFlushEffect =
  | { readonly kind: 'none' }
  | { readonly kind: 'gate'; readonly run: FlushRun }
  | { readonly kind: 'flush'; readonly run: FlushRun; readonly gate: Recorded }
  | { readonly kind: 'log'; readonly run: FlushRun; readonly end: FlushEnd };

/** One flush, from the gate to its batches: under the 30 s `$.session.waitUntil` holds a headless run, with room for the restore and the record. */
export const MOD_FLUSH_BUDGET_MS = 26_000;
/** What the summary leaves for resolving the thread and posting. */
export const POST_RESERVE_MS = 6000;
/** A call to the board starts only while this much is left. */
export const MIN_CALL_MS = 1000;
/** No batch starts once the reserve is all that is left. */
export const MOD_BATCH_WINDOW_MS = MOD_FLUSH_BUDGET_MS - POST_RESERVE_MS;

export const gitTimeoutLeft = (msLeft: number): number => Math.max(0, Math.min(FLUSH_GIT_TIMEOUT_MS, msLeft));

export const summaryMSLeft = (msLeft: number): number => msLeft - POST_RESERVE_MS;

const runOf = (request: FlushRequest, now: number): FlushRun => ({ ...request, deadline: now + MOD_FLUSH_BUDGET_MS });

const gatedOf = (run: FlushRun, gate: Gate, queued: FlushRequest | null): ModFlushState =>
  gate.kind === 'recorded' ? { kind: 'flushing', run, gate, queued } : { kind: 'logging', run, end: { kind: 'gateClosed', gate }, queued };

const afterLogged = (queued: FlushRequest | null, now: number): ModFlushState => (queued === null ? { kind: 'idle' } : { kind: 'gating', run: runOf(queued, now), queued: null });

const fromIdle = (state: Extract<ModFlushState, { readonly kind: 'idle' }>, event: ModFlushEvent): ModFlushState => {
  switch (event.kind) {
    case 'requested':
      return { kind: 'gating', run: runOf(event.request, event.now), queued: null };
    case 'gated':
    case 'flushed':
    case 'logged':
      return state;
    default: {
      const _exhaustive: never = event;
      return _exhaustive;
    }
  }
};

const fromGating = (state: Extract<ModFlushState, { readonly kind: 'gating' }>, event: ModFlushEvent): ModFlushState => {
  switch (event.kind) {
    case 'requested':
      return { ...state, queued: event.request };
    case 'gated':
      return gatedOf(state.run, event.gate, state.queued);
    case 'flushed':
    case 'logged':
      return state;
    default: {
      const _exhaustive: never = event;
      return _exhaustive;
    }
  }
};

const fromFlushing = (state: Extract<ModFlushState, { readonly kind: 'flushing' }>, event: ModFlushEvent): ModFlushState => {
  switch (event.kind) {
    case 'requested':
      return { ...state, queued: event.request };
    case 'flushed':
      return { kind: 'logging', run: state.run, end: event.end, queued: state.queued };
    case 'gated':
    case 'logged':
      return state;
    default: {
      const _exhaustive: never = event;
      return _exhaustive;
    }
  }
};

const fromLogging = (state: Extract<ModFlushState, { readonly kind: 'logging' }>, event: ModFlushEvent): ModFlushState => {
  switch (event.kind) {
    case 'requested':
      return { ...state, queued: event.request };
    case 'logged':
      return afterLogged(state.queued, event.now);
    case 'gated':
    case 'flushed':
      return state;
    default: {
      const _exhaustive: never = event;
      return _exhaustive;
    }
  }
};

export const transition = (state: ModFlushState, event: ModFlushEvent): ModFlushState => {
  switch (state.kind) {
    case 'idle':
      return fromIdle(state, event);
    case 'gating':
      return fromGating(state, event);
    case 'flushing':
      return fromFlushing(state, event);
    case 'logging':
      return fromLogging(state, event);
    default: {
      const _exhaustive: never = state;
      return _exhaustive;
    }
  }
};

export const fx = (state: ModFlushState): ModFlushEffect => {
  switch (state.kind) {
    case 'idle':
      return { kind: 'none' };
    case 'gating':
      return { kind: 'gate', run: state.run };
    case 'flushing':
      return { kind: 'flush', run: state.run, gate: state.gate };
    case 'logging':
      return { kind: 'log', run: state.run, end: state.end };
    default: {
      const _exhaustive: never = state;
      return _exhaustive;
    }
  }
};

/** A call that would start past the budget fails at once as a network error: the batch is restored for the next turn. */
export const budgetedClient = (client: MCPClient, msLeft: () => number): MCPClient => ({
  call: async (name, args) => (msLeft() < MIN_CALL_MS ? err({ kind: 'network', message: 'the flush has no time left for a call' }) : client.call(name, args)),
});

export type ModFlushDeps = {
  readonly now: () => number;
  readonly gate: (run: FlushRun) => Promise<Gate>;
  readonly flush: (run: FlushRun, gate: Recorded) => Promise<FlushEnd>;
  readonly log: (run: FlushRun, end: FlushEnd) => Promise<void>;
};

/** request resolves once the scheduler is idle again, so `$.session.waitUntil` covers a run queued behind it too. */
export type ModFlusher = { readonly request: (request: FlushRequest) => Promise<void> };

const messageOf = (e: unknown): string => (e instanceof Error ? e.message : String(e));

// Fail-open: an effect that throws still yields its event, so the scheduler never sticks short of idle.
const eventOf = async (deps: ModFlushDeps, effect: Exclude<ModFlushEffect, { readonly kind: 'none' }>): Promise<ModFlushEvent> => {
  switch (effect.kind) {
    case 'gate': {
      const gate = await fromPromise(deps.gate(effect.run), messageOf);
      return { kind: 'gated', gate: gate.ok ? gate.value : { kind: 'unknown', reason: gate.error } };
    }
    case 'flush': {
      const end = await fromPromise(deps.flush(effect.run, effect.gate), (e) => stopReasonOf(e, false));
      return { kind: 'flushed', end: end.ok ? end.value : { kind: 'stopped', reason: end.error } };
    }
    case 'log':
      await fromPromise(deps.log(effect.run, effect.end), messageOf);
      return { kind: 'logged', now: deps.now() };
    default: {
      const _exhaustive: never = effect;
      return _exhaustive;
    }
  }
};

export const createModFlusher = (deps: ModFlushDeps): ModFlusher => {
  let state: ModFlushState = { kind: 'idle' };
  let waiting: readonly (() => void)[] = [];
  const settle = (): void => {
    const done = waiting;
    waiting = [];
    done.forEach((resolve) => resolve());
  };
  const dispatch = (event: ModFlushEvent): void => {
    const wasIdle = state.kind === 'idle';
    state = transition(state, event);
    const effect = fx(state);
    if (effect.kind === 'none') return settle();
    // A request queued during a run leaves that run's effect running alone.
    if (event.kind === 'requested' && !wasIdle) return undefined;
    void (async () => dispatch(await eventOf(deps, effect)))();
    return undefined;
  };
  return {
    request: async (request) =>
      new Promise<void>((resolve) => {
        waiting = [...waiting, resolve];
        dispatch({ kind: 'requested', request, now: deps.now() });
      }),
  };
};
