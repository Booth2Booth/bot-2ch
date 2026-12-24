import { StorageUnavailableError } from '@bot-2ch/domain/errors';
import { errAsync, ok, okAsync } from 'neverthrow';
import type { ResultAsync } from 'neverthrow';
import { describe, expect, it, vi } from 'vitest';
import type { Mock } from 'vitest';
import type { ArchivableBody, AttachmentRecord, ErasureRecord, ErasureTarget, FileStore } from '../repositories/ports';
import type { RealtimeService } from '../services/types';
import {
  A1,
  fakeAttachments,
  fakeBodies,
  fakeBodyArchive,
  fakeFileListing,
  fakeModeration,
  fakeTextErasures,
  largeAttachment,
  NOW,
  pendingAttachment,
  THREAD_ID,
  threadRecord,
} from '../services/write.fixture';
import { SWEEP_BATCH, SWEEP_BUDGET_MS } from '../services/sweep/drain';
import { createSweeper, FILE_PAGES_PER_RUN } from './sweeper';

/** The run starts a little after the time it was scheduled for. */
const STARTED = NOW + 5000;

const setup = () => {
  const deps = {
    attachments: fakeAttachments(),
    files: { put: vi.fn<FileStore['put']>(), get: vi.fn<FileStore['get']>(), delete: vi.fn<FileStore['delete']>(() => okAsync(undefined)) },
    moderation: fakeModeration(),
    realtime: { notify: vi.fn<RealtimeService['notify']>(() => okAsync(undefined)), connect: vi.fn<RealtimeService['connect']>() },
    bodies: fakeBodies(),
    fileListing: fakeFileListing(),
    erasures: fakeTextErasures(),
    archive: fakeBodyArchive(),
    newID: () => 'NEW',
    sweepUploads: vi.fn<(now: number, deadline: number) => ResultAsync<number, StorageUnavailableError>>(() => okAsync(0)),
    clock: vi.fn<() => number>(() => STARTED),
  };
  return { deps, sweep: createSweeper(deps) };
};

const outage = new StorageUnavailableError();
const A2 = '01JFZ8Y3X5K7M9N0P1Q2R3S4A2' as typeof A1;
const A3 = '01JFZ8Y3X5K7M9N0P1Q2R3S4A3' as typeof A1;

const ERASURE_WAIT = 30 * 24 * 60 * 60 * 1000;
const erasable = (target: ErasureTarget): ErasureRecord => ({ target, state: { kind: 'waiting', deletedAt: NOW - ERASURE_WAIT } });

const ARCHIVE_WAIT = 90 * 24 * 60 * 60 * 1000;
const archivable = (seq: number): ArchivableBody => ({ seq, text: 'long', state: { kind: 'inline', createdAt: NOW - ARCHIVE_WAIT, chars: 281 } });

describe('createSweeper', () => {
  it('moves the body of a memory post of 90 days ago to R2, after what was deleted is erased', async () => {
    const { deps, sweep } = setup();
    deps.archive.list.mockReturnValue(okAsync([archivable(7)]));

    expect(await sweep(NOW)).toEqual(ok(undefined));
    expect(deps.bodies.put.mock.calls).toEqual([['bodies/NEW', 'long']]);
    expect(deps.archive.switchBody.mock.calls).toEqual([[{ seq: 7, text: 'long', key: 'bodies/NEW', bytes: 4 }]]);
    expect(deps.erasures.listDigests.mock.invocationCallOrder[0]).toBeLessThan(deps.archive.list.mock.invocationCallOrder[0] ?? 0);
  });

  it('erases the text of threads, then of posts and digests, deleted 30 days ago', async () => {
    const { deps, sweep } = setup();
    deps.erasures.listThreads.mockReturnValue(okAsync([erasable({ kind: 'thread', threadID: THREAD_ID })]));
    deps.erasures.listPosts.mockReturnValue(okAsync([erasable({ kind: 'post', seq: 7 })]));
    deps.erasures.listDigests.mockReturnValue(okAsync([erasable({ kind: 'digest', threadID: THREAD_ID, version: 2 })]));

    expect(await sweep(NOW)).toEqual(ok(undefined));
    expect(deps.erasures.erase.mock.calls).toEqual([
      [{ kind: 'thread', threadID: THREAD_ID }, NOW - ERASURE_WAIT, NOW],
      [{ kind: 'post', seq: 7 }, NOW - ERASURE_WAIT, NOW],
      [{ kind: 'digest', threadID: THREAD_ID, version: 2 }, NOW - ERASURE_WAIT, NOW],
    ]);
  });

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

  describe('lists longer than one batch', () => {
    const idOf = (index: number) => `R${index}` as typeof A1;
    const full = Array.from({ length: SWEEP_BATCH }, (_, index) => index);
    const requested = (index: number): AttachmentRecord => ({ ...pendingAttachment(idOf(index)), lifecycle: { kind: 'deleted', deletedAt: 1, object: 'requested' }, attachment: undefined });
    const lists = [
      {
        name: 'expired uploads',
        list: (deps: ReturnType<typeof setup>['deps']) => deps.attachments.listExpired,
        rows: full.map((index) => pendingAttachment(idOf(index), undefined, NOW)),
        args: [NOW, SWEEP_BATCH],
      },
      {
        name: 'retired attachments',
        list: (deps: ReturnType<typeof setup>['deps']) => deps.attachments.listRetirable,
        rows: full.map((index) => largeAttachment(idOf(index), NOW)),
        args: [NOW, SWEEP_BATCH],
      },
      { name: 'attachment objects', list: (deps: ReturnType<typeof setup>['deps']) => deps.attachments.listObjectRequested, rows: full.map(requested), args: [SWEEP_BATCH] },
      {
        name: 'thread purges',
        list: (deps: ReturnType<typeof setup>['deps']) => deps.moderation.listUnpurged,
        rows: full.map(() => threadRecord({ state: { kind: 'deleted', deletedAt: 1 } })),
        args: [SWEEP_BATCH],
      },
      {
        name: 'threads to erase',
        list: (deps: ReturnType<typeof setup>['deps']) => deps.erasures.listThreads,
        rows: full.map((index) => erasable({ kind: 'thread', threadID: `T${index}` as typeof THREAD_ID })),
        args: [NOW - ERASURE_WAIT, SWEEP_BATCH],
      },
      {
        name: 'posts to erase',
        list: (deps: ReturnType<typeof setup>['deps']) => deps.erasures.listPosts,
        rows: full.map((seq) => erasable({ kind: 'post', seq })),
        args: [NOW - ERASURE_WAIT, SWEEP_BATCH],
      },
      {
        name: 'digests to erase',
        list: (deps: ReturnType<typeof setup>['deps']) => deps.erasures.listDigests,
        rows: full.map((version) => erasable({ kind: 'digest', threadID: THREAD_ID, version })),
        args: [NOW - ERASURE_WAIT, SWEEP_BATCH],
      },
      {
        name: 'bodies to archive',
        list: (deps: ReturnType<typeof setup>['deps']) => deps.archive.list,
        rows: full.map(archivable),
        args: [NOW - ARCHIVE_WAIT, SWEEP_BATCH],
      },
    ];

    it.each(lists)('sweeps $name again until a batch comes back short', async ({ list, rows, args }) => {
      const { deps, sweep } = setup();
      const listing = list(deps) as unknown as Mock<(...given: readonly number[]) => ResultAsync<readonly unknown[], StorageUnavailableError>>;
      listing.mockReturnValueOnce(okAsync(rows)).mockReturnValueOnce(okAsync(rows.slice(1)));

      expect(await sweep(NOW)).toEqual(ok(undefined));
      expect(listing.mock.calls).toEqual([args, args]);
    });

    it('stops a list whose whole batch failed, and goes on with the next one', async () => {
      const { deps, sweep } = setup();
      const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
      deps.attachments.listObjectRequested.mockReturnValue(okAsync(full.map(requested)));
      deps.files.delete.mockReturnValue(errAsync(outage));

      expect((await sweep(NOW))._unsafeUnwrapErr().cause).toEqual(new Error(`${SWEEP_BATCH} sweep steps failed`));
      expect(deps.attachments.listObjectRequested).toHaveBeenCalledOnce();
      expect(deps.moderation.listUnpurged).toHaveBeenCalledOnce();
      logged.mockRestore();
    });

    it('shares one time budget: past it every list and walk still gets one turn', async () => {
      const { deps, sweep } = setup();
      deps.clock
        .mockReturnValueOnce(STARTED)
        .mockReturnValueOnce(STARTED + SWEEP_BUDGET_MS - 1)
        .mockReturnValue(STARTED + SWEEP_BUDGET_MS);
      deps.attachments.listExpired.mockReturnValue(okAsync(full.map((index) => pendingAttachment(idOf(index), undefined, NOW))));
      deps.attachments.listObjectRequested.mockReturnValue(okAsync(full.map(requested)));

      expect(await sweep(NOW)).toEqual(ok(undefined));
      expect([deps.attachments.listExpired, deps.attachments.listObjectRequested, deps.moderation.listUnpurged, deps.bodies.list, deps.fileListing.list].map((fn) => fn.mock.calls.length)).toEqual([
        2, 1, 1, 1, 1,
      ]);
    });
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
    deps.erasures.listThreads.mockReturnValue(okAsync([erasable({ kind: 'thread', threadID: THREAD_ID })]));
    deps.erasures.listPosts.mockReturnValue(okAsync([erasable({ kind: 'post', seq: 7 })]));
    deps.erasures.listDigests.mockReturnValue(okAsync([erasable({ kind: 'digest', threadID: THREAD_ID, version: 2 })]));
    deps.erasures.erase.mockReturnValue(errAsync(outage));
    deps.archive.list.mockReturnValue(okAsync([archivable(7)]));
    deps.bodies.put.mockReturnValue(errAsync(outage));

    await sweep(NOW);
    deps.erasures.listThreads.mockReturnValue(errAsync(outage));
    deps.erasures.listPosts.mockReturnValue(errAsync(outage));
    deps.erasures.listDigests.mockReturnValue(errAsync(outage));
    deps.archive.list.mockReturnValue(errAsync(outage));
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
      '[sweeper] erase thread text failed',
      '[sweeper] erase post text failed',
      '[sweeper] erase digest text failed',
      '[sweeper] archive body failed',
      '[sweeper] orphaned bodies failed',
      '[sweeper] orphaned files failed',
      '[sweeper] expired uploads failed',
      '[sweeper] retired attachments failed',
      '[sweeper] attachment objects failed',
      '[sweeper] thread purges failed',
      '[sweeper] threads to erase failed',
      '[sweeper] posts to erase failed',
      '[sweeper] digests to erase failed',
      '[sweeper] bodies to archive failed',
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
    expect(deps.sweepUploads).toHaveBeenCalledExactlyOnceWith(NOW, STARTED + SWEEP_BUDGET_MS);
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
