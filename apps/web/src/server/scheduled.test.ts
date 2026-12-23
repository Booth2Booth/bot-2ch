import { StorageUnavailableError } from '@bot-2ch/domain/errors';
import type { Services } from './services/types';
import { errAsync, okAsync } from 'neverthrow';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { runScheduled } from './scheduled';
import { fakeServices } from './services/fake.fixture';

const quiet = { embedPending: () => okAsync(undefined), removeDeleted: () => okAsync(undefined) };

describe('runScheduled', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('sweeps expired uploads as of the scheduled time', async () => {
    const sweepExpired = vi.fn<Services['attachment']['sweepExpired']>(() => okAsync(undefined));
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    await runScheduled(fakeServices({ attachment: { sweepExpired }, webPush: { purgeLog: () => okAsync(undefined) }, embedding: quiet }), 1_700_000_000_000);

    expect(sweepExpired).toHaveBeenCalledExactlyOnceWith(1_700_000_000_000);
    expect(error).not.toHaveBeenCalled();
  });

  it('logs a failed sweep and resolves, so the cron run is not retried in a loop', async () => {
    const failure = new StorageUnavailableError();
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    await expect(runScheduled(fakeServices({ attachment: { sweepExpired: () => errAsync(failure) }, webPush: { purgeLog: () => okAsync(undefined) }, embedding: quiet }), 0)).resolves.toBeUndefined();

    expect(error).toHaveBeenCalledExactlyOnceWith('[scheduled] sweepExpired failed', failure);
  });

  it('purges the notify_humans log as of the scheduled time, even after a failed sweep', async () => {
    const purgeLog = vi.fn<Services['webPush']['purgeLog']>(() => okAsync(undefined));
    vi.spyOn(console, 'error').mockImplementation(() => undefined);

    await runScheduled(fakeServices({ attachment: { sweepExpired: () => errAsync(new StorageUnavailableError()) }, webPush: { purgeLog }, embedding: quiet }), 1_700_000_000_000);

    expect(purgeLog).toHaveBeenCalledExactlyOnceWith(1_700_000_000_000);
  });

  it('logs a failed purge and resolves', async () => {
    const failure = new StorageUnavailableError();
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    await expect(runScheduled(fakeServices({ attachment: { sweepExpired: () => okAsync(undefined) }, webPush: { purgeLog: () => errAsync(failure) }, embedding: quiet }), 0)).resolves.toBeUndefined();

    expect(error).toHaveBeenCalledExactlyOnceWith('[scheduled] purgeLog failed', failure);
  });

  it.each(['removeDeleted', 'embedPending'] as const)('runs %s as of the scheduled time, and logs its failure', async (step) => {
    const failure = new StorageUnavailableError();
    const run = vi.fn<Services['embedding'][typeof step]>(() => errAsync(failure));
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const others = { attachment: { sweepExpired: () => okAsync(undefined) }, webPush: { purgeLog: () => okAsync(undefined) } };

    await expect(runScheduled(fakeServices({ ...others, embedding: { ...quiet, [step]: run } }), 1_700_000_000_000)).resolves.toBeUndefined();

    expect(run).toHaveBeenCalledExactlyOnceWith(1_700_000_000_000);
    expect(error).toHaveBeenCalledExactlyOnceWith(`[scheduled] ${step} failed`, failure);
  });
});
