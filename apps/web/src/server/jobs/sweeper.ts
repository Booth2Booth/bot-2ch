import { StorageUnavailableError } from '@bot-2ch/domain/errors';
import type { EpochMillis } from '@bot-2ch/domain/model';
import { errAsync, okAsync } from 'neverthrow';
import type { ResultAsync } from 'neverthrow';
import type { BodyStore, FileListing, TextErasureRepository } from '../repositories/ports';
import { sweepFiles } from '../services/attachment/file-sweep';
import { erasableSince, sweepText } from '../services/moderation/erase';
import { dispatchAttachment, lifecycleOf, runAttachmentFx, runThreadFx } from '../services/moderation/purge';
import type { PurgeDeps } from '../services/moderation/purge';
import { archivableSince, archiveBody } from '../services/post/archive';
import type { ArchiveDeps } from '../services/post/archive';
import { sweepBodies } from '../services/post/body-sweep';
import { drain, SWEEP_BATCH, SWEEP_BUDGET_MS, sweepRows } from '../services/sweep/drain';

// The hourly Cron (design spec §5): rebuild every row whose lifecycle still owes an effect and run its fx again,
// retire large attachments past their retain_until, erase the text of what was deleted 30 days ago, move
// the bodies of 90-day-old memory posts to R2, then walk bodies/ and files/ for objects nothing references.
// Each list is swept batch by batch (services/sweep/drain.ts); what the budget leaves waits for the next run.
// One failing row does not stop the others; the run fails (and is logged by runScheduled) if any did.

export const BODY_PAGES_PER_RUN = 10;
export const FILE_PAGES_PER_RUN = 10;

export type SweeperDeps = PurgeDeps &
  Omit<ArchiveDeps, 'bodies'> & {
    readonly bodies: BodyStore;
    readonly fileListing: FileListing;
    readonly erasures: TextErasureRepository;
    /** Presigned upload sessions: expire, abort and delete (services/attachment/presigned.ts); resolves to its failures. */
    readonly sweepUploads: (now: EpochMillis, deadline: EpochMillis) => Storage<number>;
    /** The time now; `now` of a run is when it was scheduled. */
    readonly clock: () => EpochMillis;
  };

type Storage<T> = ResultAsync<T, StorageUnavailableError>;

const logFailure =
  (label: string) =>
  (_row: unknown, error: StorageUnavailableError): void =>
    console.error(`[sweeper] ${label} failed`, error);

/** A step that fails as a whole (its listing failed) counts as one failure. */
const counted = (label: string, step: Storage<number>): Storage<number> =>
  step.orElse((error) => {
    console.error(`[sweeper] ${label} failed`, error);
    return okAsync(1);
  });

type Drained = <Row>(label: string, step: string, list: () => Storage<readonly Row[]>, sweepRow: (row: Row) => Storage<void>) => Storage<number>;

/** Threads first: one takes its posts and digests with it. */
const erasureSteps = (erasures: TextErasureRepository, drained: Drained, now: EpochMillis): readonly (() => Storage<number>)[] => [
  () =>
    drained(
      'threads to erase',
      'erase thread text',
      () => erasures.listThreads(erasableSince(now), SWEEP_BATCH),
      (record) => sweepText(erasures, record, now),
    ),
  () =>
    drained(
      'posts to erase',
      'erase post text',
      () => erasures.listPosts(erasableSince(now), SWEEP_BATCH),
      (record) => sweepText(erasures, record, now),
    ),
  () =>
    drained(
      'digests to erase',
      'erase digest text',
      () => erasures.listDigests(erasableSince(now), SWEEP_BATCH),
      (record) => sweepText(erasures, record, now),
    ),
];

const archiveStep = (deps: ArchiveDeps, drained: Drained, now: EpochMillis) => (): Storage<number> =>
  drained(
    'bodies to archive',
    'archive body',
    () => deps.archive.list(archivableSince(now), SWEEP_BATCH),
    (body) => archiveBody(deps, body, now),
  );

export const createSweeper =
  (deps: SweeperDeps) =>
  (now: EpochMillis): Storage<void> => {
    const budget = { deadline: deps.clock() + SWEEP_BUDGET_MS, now: deps.clock };
    const drained: Drained = (label, step, list, sweepRow) =>
      counted(
        label,
        drain(budget, () => sweepRows(list(), sweepRow, logFailure(step))),
      );
    const { attachments, erasures, moderation } = deps;
    const steps: readonly (() => Storage<number>)[] = [
      () => counted('presigned uploads', deps.sweepUploads(now, budget.deadline)),
      () =>
        drained(
          'expired uploads',
          'sweep',
          () => attachments.listExpired(now, SWEEP_BATCH),
          (record) => dispatchAttachment(deps, record, { kind: 'sweep', now }, now),
        ),
      () =>
        drained(
          'retired attachments',
          'retire',
          () => attachments.listRetirable(now, SWEEP_BATCH),
          (record) => dispatchAttachment(deps, record, { kind: 'retire', now }, now),
        ),
      () =>
        drained(
          'attachment objects',
          'deleteObject',
          () => attachments.listObjectRequested(SWEEP_BATCH),
          (record) => runAttachmentFx(deps, record, record.lifecycle, now),
        ),
      () =>
        drained(
          'thread purges',
          'purge',
          () => moderation.listUnpurged(SWEEP_BATCH),
          (record) => runThreadFx(deps, record, lifecycleOf(record), now),
        ),
      ...erasureSteps(erasures, drained, now),
      archiveStep(deps, drained, now),
      () => counted('orphaned bodies', sweepBodies(deps.bodies, now, { pageSize: SWEEP_BATCH, maxPages: BODY_PAGES_PER_RUN })),
      () => counted('orphaned files', sweepFiles(deps.fileListing, deps.files, now, { pageSize: SWEEP_BATCH, maxPages: FILE_PAGES_PER_RUN })),
    ];
    return steps
      .reduce<Storage<number>>((acc, step) => acc.andThen((failures) => step().map((more) => failures + more)), okAsync(0))
      .andThen((failures) => (failures === 0 ? okAsync(undefined) : errAsync(new StorageUnavailableError({ cause: new Error(`${failures} sweep steps failed`) }))));
  };
