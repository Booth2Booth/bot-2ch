import { StorageUnavailableError } from '@bot-2ch/domain/errors';
import { errAsync, ok, okAsync } from 'neverthrow';
import type { ResultAsync } from 'neverthrow';
import { describe, expect, it, vi } from 'vitest';
import type { AttachmentRecord, FileStore } from '../repositories/ports';
import type { RealtimeService } from '../services/types';
import { A1, fakeAttachments, fakeBodies, fakeFileListing, fakeModeration, largeAttachment, NOW, pendingAttachment, THREAD_ID, threadRecord } from '../services/write.fixture';
import { createSweeper, FILE_PAGES_PER_RUN, SWEEP_BATCH } from './sweeper';

const setup = () => {
  const deps = {
    attachments: fakeAttachments(),
    files: { put: vi.fn<FileStore['put']>(), get: vi.fn<FileStore['get']>(), delete: vi.fn<FileStore['delete']>(() => okAsync(undefined)) },
    moderation: fakeModeration(),
    realtime: { notify: vi.fn<RealtimeService['notify']>(() => okAsync(undefined)), connect: vi.fn<RealtimeService['connect']>() },
    bodies: fakeBodies(),
    fileListing: fakeFileListing(),
    sweepUploads: vi.fn<(now: number) => ResultAsync<number, StorageUnavailableError>>(() => okAsync(0)),
  };
  return { deps, sweep: createSweeper(deps) };
};

const outage = new StorageUnavailableError();
const A2 = '01JFZ8Y3X5K7M9N0P1Q2R3S4A2' as typeof A1;
const A3 = '01JFZ8Y3X5K7M9N0P1Q2R3S4A3' as typeof A1;

describe('createSweeper', () => {
  it('sweeps expired uploads, retries requested objects and purges, and cleans bodies', async () => {
    const { deps, sweep } = setup();
    const expired = pendingAttachment(A1, undefined, NOW);
    const requested: AttachmentRecord = { ...pendingAttachment('01JFZ8Y3X5K7M9N0P1Q2R3S4A2' as typeof A1), lifecycle: { kind: 'deleted', deletedAt: 1, object: 'requested' }, attachment: undefined };
    deps.attachments.listExpired.mockReturnValue(okAsync([expired]));
    deps.attachments.listObjectRequested.mockReturnValue(okAsync([requested]));
    deps.moderation.listUnpurged.mockReturnValue(okAsync([threadRecord({ state: { kind: 'deleted', deletedAt: 1 } })]));

    expect(await sweep(NOW)).toEqual(ok(undefined));
    expect(deps.attachments.listExpired).toHaveBeenCalledWith(NOW, SWEEP_BATCH);
    expect(deps.attachments.save).toHaveBeenCalledWith(A1, { kind: 'swept', object: 'requested' }, NOW);
    // Each attachment object goes with its frames/ keys: sheet, marker, claim (specs/video-frames.qnt).
    expect(deps.files.delete.mock.calls).toEqual([
      ['files/01JFZ8Y3X5K7M9N0P1Q2R3S4A1'],
      ['files/01JFZ8Y3X5K7M9N0P1Q2R3S4A1/frames/0.jpg'],
      ['files/01JFZ8Y3X5K7M9N0P1Q2R3S4A1/frames/none'],
      ['files/01JFZ8Y3X5K7M9N0P1Q2R3S4A1/frames/making'],
      ['files/01JFZ8Y3X5K7M9N0P1Q2R3S4A2'],
      ['files/01JFZ8Y3X5K7M9N0P1Q2R3S4A2/frames/0.jpg'],
      ['files/01JFZ8Y3X5K7M9N0P1Q2R3S4A2/frames/none'],
      ['files/01JFZ8Y3X5K7M9N0P1Q2R3S4A2/frames/making'],
    ]);
    expect(deps.moderation.markPurged).toHaveBeenCalledWith(THREAD_ID, NOW);
    expect(deps.bodies.list).toHaveBeenCalledWith(undefined, SWEEP_BATCH);
    expect(deps.fileListing.list).toHaveBeenCalledWith(undefined, SWEEP_BATCH);
  });

  it('walks files/ for orphaned uploads and deletes them through FILES', async () => {
    const { deps, sweep } = setup();
    deps.fileListing.list.mockReturnValueOnce(okAsync({ objects: [{ key: 'files/ORPHAN', uploadedAt: 0 }], more: false }));

    expect(await sweep(NOW)).toEqual(ok(undefined));
    expect(deps.fileListing.owned).toHaveBeenCalledWith(['files/ORPHAN']);
    expect(deps.files.delete).toHaveBeenCalledWith('files/ORPHAN');
    expect(deps.fileListing.writeMark).toHaveBeenCalledWith(undefined);
  });

  it('lists at most FILE_PAGES_PER_RUN pages of files/ per run', async () => {
    const { deps, sweep } = setup();
    deps.fileListing.list.mockImplementation((startAfter) => okAsync({ objects: [{ key: `${startAfter ?? 'files/'}x`, uploadedAt: NOW }], more: true }));

    await sweep(NOW);

    expect(FILE_PAGES_PER_RUN).toBe(10);
    expect(deps.fileListing.list).toHaveBeenCalledTimes(FILE_PAGES_PER_RUN);
  });

  it('goes on past a failing row and a failing listing, then reports the failure', async () => {
    const { deps, sweep } = setup();
    deps.attachments.listExpired.mockReturnValue(okAsync([pendingAttachment(A1, undefined, NOW), pendingAttachment('01JFZ8Y3X5K7M9N0P1Q2R3S4A2' as typeof A1, undefined, NOW)]));
    deps.attachments.save.mockReturnValueOnce(errAsync(outage)).mockReturnValue(okAsync(true));
    deps.moderation.listUnpurged.mockReturnValue(errAsync(outage));

    const result = await sweep(NOW);

    expect(result._unsafeUnwrapErr().cause).toEqual(new Error('2 sweep steps failed'));
    expect(deps.attachments.save).toHaveBeenCalledTimes(3);
    expect(deps.bodies.list).toHaveBeenCalledOnce();
  });

  it('names the step and the row kind in what it logs', async () => {
    const { deps, sweep } = setup();
    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const requested: AttachmentRecord = { ...pendingAttachment(), lifecycle: { kind: 'deleted', deletedAt: 1, object: 'requested' }, attachment: undefined };
    deps.attachments.listExpired.mockReturnValue(okAsync([pendingAttachment(A1, undefined, NOW)]));
    deps.attachments.listObjectRequested.mockReturnValue(okAsync([requested]));
    deps.attachments.listRetirable.mockReturnValue(okAsync([largeAttachment(A2, NOW)]));
    deps.moderation.listUnpurged.mockReturnValue(okAsync([threadRecord({ state: { kind: 'deleted', deletedAt: 1 } })]));
    deps.attachments.save.mockReturnValue(errAsync(outage));
    deps.files.delete.mockReturnValue(errAsync(outage));
    deps.attachments.ofThread.mockReturnValue(errAsync(outage));
    deps.bodies.list.mockReturnValue(errAsync(outage));
    deps.fileListing.list.mockReturnValue(errAsync(outage));

    await sweep(NOW);
    deps.attachments.listExpired.mockReturnValue(errAsync(outage));
    deps.attachments.listObjectRequested.mockReturnValue(errAsync(outage));
    deps.attachments.listRetirable.mockReturnValue(errAsync(outage));
    deps.moderation.listUnpurged.mockReturnValue(errAsync(outage));
    await sweep(NOW);

    expect(logged.mock.calls.map(([message]) => message)).toEqual([
      '[sweeper] sweep failed',
      '[sweeper] retire failed',
      '[sweeper] deleteObject failed',
      '[sweeper] purge failed',
      '[sweeper] orphaned bodies failed',
      '[sweeper] orphaned files failed',
      '[sweeper] expired uploads failed',
      '[sweeper] retired attachments failed',
      '[sweeper] attachment objects failed',
      '[sweeper] thread purges failed',
      '[sweeper] orphaned bodies failed',
      '[sweeper] orphaned files failed',
    ]);
    logged.mockRestore();
  });

  it('retires the large attachments whose retention ran out: saves retired, then deletes the object and its frames', async () => {
    const { deps, sweep } = setup();
    deps.attachments.listRetirable.mockReturnValue(okAsync([largeAttachment(A3, NOW)]));

    expect(await sweep(NOW)).toEqual(ok(undefined));
    expect(deps.attachments.listRetirable).toHaveBeenCalledWith(NOW, SWEEP_BATCH);
    expect(deps.attachments.save.mock.calls).toEqual([
      [A3, { kind: 'retired', retiredAt: NOW, object: 'requested' }, NOW],
      [A3, { kind: 'retired', retiredAt: NOW, object: 'done' }, NOW],
    ]);
    expect(deps.files.delete.mock.calls).toEqual([[`files/${A3}`], [`files/${A3}/frames/0.jpg`], [`files/${A3}/frames/none`], [`files/${A3}/frames/making`]]);
  });

  it('runs the retire stage after the expired uploads and before the object retries', async () => {
    const { deps, sweep } = setup();
    await sweep(NOW);
    const order = (fn: { mock: { invocationCallOrder: number[] } }) => fn.mock.invocationCallOrder[0] ?? 0;
    expect([order(deps.attachments.listExpired) < order(deps.attachments.listRetirable), order(deps.attachments.listRetirable) < order(deps.attachments.listObjectRequested)]).toEqual([true, true]);
  });

  it('does not delete an object whose retire another writer already saved', async () => {
    const { deps, sweep } = setup();
    deps.attachments.listRetirable.mockReturnValue(okAsync([largeAttachment(A3, NOW)]));
    deps.attachments.save.mockReturnValue(okAsync(false));

    expect(await sweep(NOW)).toEqual(ok(undefined));
    expect(deps.files.delete).not.toHaveBeenCalled();
  });

  it('goes on retiring past a failing row and past the other stages failing, and counts each', async () => {
    const { deps, sweep } = setup();
    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    deps.sweepUploads.mockReturnValue(errAsync(outage));
    deps.attachments.listExpired.mockReturnValue(errAsync(outage));
    deps.attachments.listRetirable.mockReturnValue(okAsync([largeAttachment(A2, NOW), largeAttachment(A3, NOW)]));
    deps.attachments.save.mockReturnValueOnce(errAsync(outage)).mockReturnValue(okAsync(true));
    deps.moderation.listUnpurged.mockReturnValue(errAsync(outage));

    expect((await sweep(NOW))._unsafeUnwrapErr().cause).toEqual(new Error('4 sweep steps failed'));
    expect(deps.files.delete).toHaveBeenCalledWith(`files/${A3}`);
    expect(deps.fileListing.list).toHaveBeenCalled();
    logged.mockRestore();
  });

  it('counts a failed retire listing as one failure and goes on', async () => {
    const { deps, sweep } = setup();
    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    deps.attachments.listRetirable.mockReturnValue(errAsync(outage));

    expect((await sweep(NOW))._unsafeUnwrapErr().cause).toEqual(new Error('1 sweep steps failed'));
    expect(logged).toHaveBeenCalledWith('[sweeper] retired attachments failed', outage);
    expect(deps.attachments.listObjectRequested).toHaveBeenCalled();
    logged.mockRestore();
  });

  it('counts a failed body sweep', async () => {
    const { deps, sweep } = setup();
    deps.bodies.list.mockReturnValue(errAsync(outage));

    expect((await sweep(NOW)).isErr()).toBe(true);
  });

  it('sweeps presigned uploads first, adding their failures to the count', async () => {
    const { deps, sweep } = setup();
    deps.sweepUploads.mockReturnValue(okAsync(2));

    expect((await sweep(NOW))._unsafeUnwrapErr().cause).toEqual(new Error('2 sweep steps failed'));
    expect(deps.sweepUploads).toHaveBeenCalledWith(NOW);
    expect(deps.sweepUploads.mock.invocationCallOrder[0]).toBeLessThan(deps.attachments.listExpired.mock.invocationCallOrder[0] ?? 0);
  });

  it('counts a failed presigned upload listing as one failure', async () => {
    const { deps, sweep } = setup();
    deps.sweepUploads.mockReturnValue(errAsync(outage));
    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    expect((await sweep(NOW))._unsafeUnwrapErr().cause).toEqual(new Error('1 sweep steps failed'));
    expect(logged).toHaveBeenCalledWith('[sweeper] presigned uploads failed', outage);
    logged.mockRestore();
  });

  it('counts a failed file sweep', async () => {
    const { deps, sweep } = setup();
    deps.fileListing.readMark.mockReturnValue(errAsync(outage));

    expect((await sweep(NOW))._unsafeUnwrapErr().cause).toEqual(new Error('1 sweep steps failed'));
  });
});
