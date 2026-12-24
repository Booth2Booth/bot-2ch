import type { StorageUnavailableError } from '@bot-2ch/domain/errors';
import type { EpochMillis } from '@bot-2ch/domain/model';
import { okAsync } from 'neverthrow';
import type { ResultAsync } from 'neverthrow';

// One list of the hourly Cron, swept batch by batch until it runs out, stalls or the budget ends. Mirrors
// specs/sweep-drain.qnt.

type Storage<T> = ResultAsync<T, StorageUnavailableError>;

/** Rows per listing. */
export const SWEEP_BATCH = 100;
/** Batches per list in one run. The run's lists share the 10 000 subrequests of an invocation: a row of six of them costs about 6, a text to erase 1, a body to move 2.
 * Embedding runs last on what is left (about 1 800 when full); if that runs out, it counts nothing and goes on next hour. */
export const MAX_SWEEP_BATCHES = 2;
/** The time every list of one run shares, well inside the 15 minutes a Cron invocation may take. */
export const SWEEP_BUDGET_MS = 5 * 60 * 1000;

export type BatchTally = { readonly listed: number; readonly failed: number };

export type DrainState = { readonly kind: 'sweeping'; readonly batch: number } | { readonly kind: 'done'; readonly reason: 'empty' | 'stalled' | 'budget' };

/** The one event: a batch was swept, and the time is now `now`. */
export type BatchSwept = { readonly tally: BatchTally; readonly now: EpochMillis };

export type DrainEffect = { readonly kind: 'sweepBatch' };

const afterBatch = (batch: number, { tally, now }: BatchSwept, deadline: EpochMillis): DrainState => {
  if (tally.listed < SWEEP_BATCH) return { kind: 'done', reason: 'empty' };
  // Every row failed: the next listing would answer the same rows.
  if (tally.failed === tally.listed) return { kind: 'done', reason: 'stalled' };
  if (batch >= MAX_SWEEP_BATCHES || now >= deadline) return { kind: 'done', reason: 'budget' };
  return { kind: 'sweeping', batch: batch + 1 };
};

export const transition = (state: DrainState, event: BatchSwept, deadline: EpochMillis): DrainState => {
  switch (state.kind) {
    case 'sweeping':
      return afterBatch(state.batch, event, deadline);
    case 'done':
      return state;
    default: {
      const _exhaustive: never = state;
      return _exhaustive;
    }
  }
};

export const fx = (state: DrainState): readonly DrainEffect[] => (state.kind === 'sweeping' ? [{ kind: 'sweepBatch' }] : []);

export type DrainBudget = { readonly deadline: EpochMillis; readonly now: () => EpochMillis };

/** Runs `sweepBatch` until the state asks for no more; resolves to the failures of every batch. */
export const drain = ({ deadline, now }: DrainBudget, sweepBatch: () => Storage<BatchTally>): Storage<number> => {
  const run = (state: DrainState, failures: number): Storage<number> =>
    fx(state).reduce<Storage<number>>((_done, _effect) => sweepBatch().andThen((tally) => run(transition(state, { tally, now: now() }, deadline), failures + tally.failed)), okAsync(failures));
  return run({ kind: 'sweeping', batch: 1 }, 0);
};

/** One batch: `step` on every listed row in turn; a failure is reported and counted, never stops the rest. */
export const sweepRows = <Row>(rows: Storage<readonly Row[]>, step: (row: Row) => Storage<void>, onFailure: (row: Row, error: StorageUnavailableError) => void): Storage<BatchTally> =>
  rows.andThen((list) =>
    list.reduce<Storage<BatchTally>>(
      (acc, row) =>
        acc.andThen((tally) =>
          step(row)
            .map(() => tally)
            .orElse((error) => {
              onFailure(row, error);
              return okAsync({ ...tally, failed: tally.failed + 1 });
            }),
        ),
      okAsync({ listed: list.length, failed: 0 }),
    ),
  );
