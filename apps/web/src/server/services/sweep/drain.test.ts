import { StorageUnavailableError } from '@bot-2ch/domain/errors';
import { err, errAsync, ok, okAsync } from 'neverthrow';
import type { ResultAsync } from 'neverthrow';
import { describe, expect, it, vi } from 'vitest';
import { drain, fx, MAX_SWEEP_BATCHES, SWEEP_BATCH, SWEEP_BUDGET_MS, sweepRows, transition } from './drain';
import type { BatchTally, DrainState } from './drain';

const outage = new StorageUnavailableError();
const first: DrainState = { kind: 'sweeping', batch: 1 };
const swept = (listed: number, failed: number, now = 0) => ({ tally: { listed, failed }, now });
const DEADLINE = 1000;

describe('transition (specs/sweep-drain.qnt)', () => {
  it.each<[string, DrainState, ReturnType<typeof swept>, DrainState]>([
    ['goes on after a full batch', first, swept(SWEEP_BATCH, 0), { kind: 'sweeping', batch: 2 }],
    ['goes on while at least one row went', first, swept(SWEEP_BATCH, SWEEP_BATCH - 1), { kind: 'sweeping', batch: 2 }],
    ['ends when the list ran out', first, swept(SWEEP_BATCH - 1, 0), { kind: 'done', reason: 'empty' }],
    ['ends on an empty list', first, swept(0, 0), { kind: 'done', reason: 'empty' }],
    ['ends when a whole batch failed', first, swept(SWEEP_BATCH, SWEEP_BATCH), { kind: 'done', reason: 'stalled' }],
    ['goes on just before the deadline', first, swept(SWEEP_BATCH, 0, DEADLINE - 1), { kind: 'sweeping', batch: 2 }],
    ['ends at the deadline', first, swept(SWEEP_BATCH, 0, DEADLINE), { kind: 'done', reason: 'budget' }],
    ['reaches the last batch', { kind: 'sweeping', batch: MAX_SWEEP_BATCHES - 1 }, swept(SWEEP_BATCH, 0), { kind: 'sweeping', batch: MAX_SWEEP_BATCHES }],
    ['ends after the last batch', { kind: 'sweeping', batch: MAX_SWEEP_BATCHES }, swept(SWEEP_BATCH, 0), { kind: 'done', reason: 'budget' }],
    ['stays done', { kind: 'done', reason: 'stalled' }, swept(SWEEP_BATCH, 0), { kind: 'done', reason: 'stalled' }],
  ])('%s', (_name, state, event, next) => {
    expect(transition(state, event, DEADLINE)).toEqual(next);
  });

  it('keeps one run within the subrequests and the wall time of a Worker', () => {
    // Six lists of about 6 subrequests a row, three of one and one of two, inside the 10 000 of an invocation.
    expect((6 * 6 + 3 + 2) * MAX_SWEEP_BATCHES * SWEEP_BATCH).toBeLessThan(10_000);
    expect([SWEEP_BATCH, MAX_SWEEP_BATCHES, SWEEP_BUDGET_MS]).toEqual([100, 2, 300_000]);
  });

  it('asks for a batch only while sweeping', () => {
    expect([fx(first), fx({ kind: 'done', reason: 'empty' })]).toEqual([[{ kind: 'sweepBatch' }], []]);
  });
});

describe('drain', () => {
  const batches = (...tallies: readonly BatchTally[]) => {
    const sweepBatch = vi.fn<() => ResultAsync<BatchTally, StorageUnavailableError>>(() => okAsync({ listed: 0, failed: 0 }));
    for (const tally of tallies) sweepBatch.mockReturnValueOnce(okAsync(tally));
    return sweepBatch;
  };
  const full = (failed = 0): BatchTally => ({ listed: SWEEP_BATCH, failed });

  it('repeats until a batch comes back short, and adds the failures up', async () => {
    const sweepBatch = batches(full(3), { listed: 3, failed: 3 });
    expect(await drain({ deadline: DEADLINE, now: () => 0 }, sweepBatch)).toEqual(ok(6));
    expect(sweepBatch).toHaveBeenCalledTimes(2);
  });

  it('runs one batch even when the deadline is already past, and reads the clock after each', async () => {
    const late = batches(full(), full());
    expect(await drain({ deadline: DEADLINE, now: () => DEADLINE }, late)).toEqual(ok(0));
    expect(late).toHaveBeenCalledOnce();

    const now = vi.fn<() => number>(() => DEADLINE).mockReturnValueOnce(DEADLINE - 1);
    const running = batches(full(), full(), full());
    await drain({ deadline: DEADLINE, now }, running);
    expect(running).toHaveBeenCalledTimes(2);
  });

  it('never runs more than the most batches, however long the list', async () => {
    const sweepBatch = vi.fn<() => ResultAsync<BatchTally, StorageUnavailableError>>(() => okAsync(full()));
    await drain({ deadline: DEADLINE, now: () => 0 }, sweepBatch);
    expect(sweepBatch).toHaveBeenCalledTimes(MAX_SWEEP_BATCHES);
  });

  it('fails when a listing fails', async () => {
    const sweepBatch = batches(full());
    sweepBatch.mockReturnValueOnce(errAsync(outage));
    expect(await drain({ deadline: DEADLINE, now: () => 0 }, sweepBatch)).toEqual(err(outage));
  });
});

describe('sweepRows', () => {
  it('runs the step on every row, one after another, and reports each failure', async () => {
    const step = vi.fn<(row: string) => ResultAsync<void, StorageUnavailableError>>((row) => (row === 'b' ? errAsync(outage) : okAsync(undefined)));
    const failed = vi.fn<(row: string, error: StorageUnavailableError) => void>();
    expect(await sweepRows(okAsync(['a', 'b', 'c']), step, failed)).toEqual(ok({ listed: 3, failed: 1 }));
    expect(step.mock.calls).toEqual([['a'], ['b'], ['c']]);
    expect(failed.mock.calls).toEqual([['b', outage]]);
  });

  it('passes a failed listing on', async () => {
    expect(await sweepRows(errAsync(outage), () => okAsync(undefined), vi.fn())).toEqual(err(outage));
  });
});
