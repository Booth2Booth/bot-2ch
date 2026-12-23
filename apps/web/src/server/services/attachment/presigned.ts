import { detectKind } from '@bot-2ch/domain/attachment-kind';
import type { KindLimits } from '@bot-2ch/domain/attachment-kind';
import { finishDeadlinePassed, fx, partsDeadline, rejectionError, settledAnswer, transition, uploadSessionTTL } from '@bot-2ch/domain/attachment-upload';
import type { PartsError, SettledError, UploadEffect, UploadEvent, UploadRejection, UploadSession } from '@bot-2ch/domain/attachment-upload';
import { AttachmentExpiredError, AttachmentNotFoundError, StorageQuotaExceededError, StorageUnavailableError, UploadsUnavailableError, ValidationError } from '@bot-2ch/domain/errors';
import type { AttachmentDeniedError, AttachmentTooLargeError, PrincipalBannedError } from '@bot-2ch/domain/errors';
import { normalizeFilename } from '@bot-2ch/domain/filename';
import type { Attachment, AttachmentID, EpochMillis, Principal } from '@bot-2ch/domain/model';
import { LARGE_ATTACHMENT_BYTES } from '@bot-2ch/domain/limits';
import { checkPartNumbers, pageAt, partLength, partPage, planOf, planParts } from '@bot-2ch/domain/part-plan';
import { fitsQuota } from '@bot-2ch/domain/storage-quota';
import type { PartPage, PartPlan } from '@bot-2ch/domain/part-plan';
import { errAsync, okAsync, ResultAsync } from 'neverthrow';
import type { AttachmentRepository, StorageQuota, UploadedPart, UploadObjects, UploadRecord, UploadRepository } from '../../repositories/ports';
import { HEAD_BYTES } from '../../repositories/files';
import type { BanGuard, WriteGuard } from '../moderation/write-guard';
import type { WriteGuardError } from '../types';
import { fileKey, toAttachment } from './index';
import type { PartSigner } from './presign';

// Presigned multipart uploads (specs/attachment-upload.qnt). The driver: rebuild the session from its row, run one
// transition, persist it with a guarded UPDATE, and only then run fx(state). A write that lost the race re-reads the
// row and answers from it, so a retried complete call answers what the first one settled.

export type PresignedDeps = {
  readonly uploads: UploadRepository;
  readonly objects: UploadObjects;
  readonly attachments: Pick<AttachmentRepository, 'require' | 'usage'>;
  /** undefined when the R2 S3 credentials are not configured: the presigned path fails closed. */
  readonly signer: PartSigner | undefined;
  readonly guard: WriteGuard;
  /** `complete` and `parts` go on with an upload `issue` already paid for: a ban ends them, the write limit does not. */
  readonly banGuard: BanGuard;
  readonly limits: KindLimits;
  readonly quota: StorageQuota;
  readonly newID: () => string;
  readonly now: () => EpochMillis;
  readonly defer: (promise: Promise<unknown>) => void;
};

export type IssueUploadInput = { readonly filename: string; readonly bytes: number; readonly alt?: string };

export type IssuedPart = { readonly partNumber: number; readonly bytes: number; readonly url: string };

/** One page of the part URLs: `parts` from some part on, `nextPart` the first of the next page (null after the last). */
export type IssuedUpload = {
  readonly attachmentID: AttachmentID;
  readonly partBytes: number;
  readonly partCount: number;
  readonly expiresAt: EpochMillis;
  readonly parts: readonly IssuedPart[];
  readonly nextPart: number | null;
};

export type UploadPartsInput = { readonly attachmentID: AttachmentID; readonly fromPart: number };

export type CompleteUploadInput = { readonly attachmentID: AttachmentID; readonly parts: readonly UploadedPart[] };

type IssueError = UploadsUnavailableError | WriteGuardError | AttachmentDeniedError | AttachmentTooLargeError | StorageQuotaExceededError | AttachmentExpiredError | StorageUnavailableError;
type CompleteError = PrincipalBannedError | AttachmentNotFoundError | SettledError | ValidationError | StorageUnavailableError;
type UploadPartsError = PrincipalBannedError | AttachmentNotFoundError | PartsError | UploadsUnavailableError | StorageUnavailableError;

type Storage<T> = ResultAsync<T, StorageUnavailableError>;

/** What the stored object turned out to be. */
type Inspection = { readonly kind: 'verified'; readonly attachment: Attachment } | { readonly kind: 'rejected'; readonly rejection: UploadRejection };

/** Parts `from` to `from + count - 1`, signed one after another. */
export const signPartRange = async (
  signer: PartSigner,
  key: string,
  uploadID: string,
  plan: PartPlan,
  bytes: number,
  from: number,
  count: number,
  expiresInSeconds: number,
): Promise<readonly IssuedPart[]> =>
  Array.from({ length: count }, (_, index) => from + index).reduce<Promise<readonly IssuedPart[]>>(async (signed, partNumber) => {
    const before = await signed;
    const length = partLength(plan, bytes, partNumber);
    const url = await signer({ key, uploadID, partNumber, length, expiresInSeconds });
    return [...before, { partNumber, bytes: length, url }];
  }, Promise.resolve([]));

type Signing = { readonly signer: PartSigner; readonly key: string; readonly uploadID: string; readonly bytes: number; readonly expiresAt: EpochMillis; readonly now: EpochMillis };

/** One page of URLs that expire with the session (the time left from `now`); under a second left is expired, not a 0 s URL. */
const signPage = (signing: Signing, attachmentID: AttachmentID, plan: PartPlan, page: PartPage): ResultAsync<IssuedUpload, AttachmentExpiredError | StorageUnavailableError> => {
  const seconds = Math.floor((signing.expiresAt - signing.now) / 1000);
  if (seconds < 1) return errAsync(new AttachmentExpiredError(attachmentID));
  return ResultAsync.fromPromise(
    signPartRange(signing.signer, signing.key, signing.uploadID, plan, signing.bytes, page.from, page.count, seconds),
    (cause) => new StorageUnavailableError({ cause }),
  ).map((parts) => ({ attachmentID, partBytes: plan.partBytes, partCount: plan.partCount, expiresAt: signing.expiresAt, parts, nextPart: page.nextPart }));
};

const rejected = (rejection: UploadRejection): Inspection => ({ kind: 'rejected', rejection });

const save = (deps: PresignedDeps, record: UploadRecord, to: UploadSession, now: EpochMillis, attachment?: Attachment): Storage<boolean> =>
  deps.uploads.save(record.id, record.session, to, now, attachment === undefined ? undefined : { attachment, r2Key: record.r2Key, uploadedBy: record.uploadedBy });

const runCleanupEffect = (deps: PresignedDeps, record: UploadRecord, effect: UploadEffect): Storage<void> => {
  switch (effect.kind) {
    case 'abortMultipart':
      return deps.objects.abort(record.r2Key, record.uploadID);
    case 'deleteObject':
      return deps.objects.delete(record.r2Key);
    case 'finish':
      return okAsync(undefined);
    default: {
      const _exhaustive: never = effect;
      return _exhaustive;
    }
  }
};

/** Runs every step in order, a failed one included, and fails with the first failure. */
const allInOrder = (steps: readonly (() => Storage<void>)[]): Storage<void> =>
  steps.reduce<Storage<void>>(
    (acc, step) =>
      new ResultAsync(
        (async () => {
          const before = await acc;
          const result = await step();
          return before.isErr() ? before : result;
        })(),
      ),
    okAsync(undefined),
  );

const noteCleanupFailure = (deps: PresignedDeps, record: UploadRecord): Storage<void> =>
  deps.uploads.cleanupFailed(record.id, deps.now()).orElse((error) => {
    console.error('[upload] could not note a failed cleanup', record.id, error);
    return okAsync(undefined);
  });

/** fx(rejected | expired with cleanup requested): abort, then delete even if the abort failed; done only when both are. */
const cleanUp = (deps: PresignedDeps, record: UploadRecord): Storage<void> =>
  allInOrder(fx(record.session).map((effect) => () => runCleanupEffect(deps, record, effect)))
    .orElse((error) => noteCleanupFailure(deps, record).andThen(() => errAsync(error)))
    .andThen(() => save(deps, record, transition(record.session, { kind: 'cleaned' }), deps.now()))
    .map(() => undefined);

const deferCleanUp = (deps: PresignedDeps, record: UploadRecord): void => {
  deps.defer(
    cleanUp(deps, record).match(
      () => undefined,
      (error) => console.error('[upload] cleanup failed', record.id, error),
    ),
  );
};

const answer = (deps: PresignedDeps, record: UploadRecord): ResultAsync<Attachment, CompleteError> =>
  settledAnswer(record.session, record.id, record.bytes).asyncAndThen(() =>
    deps.attachments.require(record.id).andThen((row) => (row.attachment === undefined ? errAsync(new AttachmentNotFoundError(record.id)) : okAsync(row.attachment))),
  );

const reread = (deps: PresignedDeps, attachmentID: AttachmentID): ResultAsync<Attachment, CompleteError> => deps.uploads.require(attachmentID).andThen((record) => answer(deps, record));

const deniedRejection = (error: AttachmentDeniedError): UploadRejection =>
  error.format === undefined ? { kind: 'denied', reason: error.reason } : { kind: 'denied', reason: error.reason, format: error.format };

const toRejection = (error: AttachmentTooLargeError | AttachmentDeniedError): UploadRejection =>
  error.code === 'ATTACHMENT_TOO_LARGE' ? { kind: 'tooLarge', bytes: error.bytes, limitBytes: error.limitBytes } : deniedRejection(error);

/** A file over 1 GiB is not read whole: it could not be within the complete lease. It is stored without a digest. */
const digestOf = (deps: PresignedDeps, record: UploadRecord, size: number): Storage<string | null> => (size > LARGE_ATTACHMENT_BYTES ? okAsync(null) : deps.objects.sha256(record.r2Key));

/** The head decides the kind (and refusal); only an accepted object is read whole, for its digest. */
const inspectHead = (deps: PresignedDeps, record: UploadRecord, size: number, now: EpochMillis): Storage<Inspection> =>
  deps.objects.head(record.r2Key, HEAD_BYTES).andThen((head) =>
    detectKind({ head, bytes: size, filename: record.filename }, deps.limits).match(
      (detected) =>
        digestOf(deps, record, size).map(
          (sha256): Inspection => ({ kind: 'verified', attachment: toAttachment(record.id, detected, { sha256, head }, { filename: record.filename, bytes: size, alt: record.alt, now }) }),
        ),
      (error) => okAsync(rejected(toRejection(error))),
    ),
  );

/** The last check: the file must still fit when the quota was lowered since the session was admitted (its own reservation left out). */
const checkQuota = (deps: PresignedDeps, record: UploadRecord, inspection: Inspection): Storage<Inspection> => {
  if (inspection.kind === 'rejected') return okAsync(inspection);
  const { quotaBytes } = deps.quota;
  return deps.attachments
    .usage(record.uploadedBy, record.id)
    .map((usedBytes) => (fitsQuota(usedBytes, inspection.attachment.bytes, quotaBytes) ? inspection : rejected({ kind: 'overQuota', usedBytes, quotaBytes })));
};

const inspect = (deps: PresignedDeps, record: UploadRecord, now: EpochMillis): Storage<Inspection> =>
  deps.objects.size(record.r2Key).andThen((size): Storage<Inspection> => {
    if (size === undefined) return okAsync(rejected({ kind: 'denied', reason: 'upload-incomplete' }));
    if (size !== record.bytes) return okAsync(rejected({ kind: 'denied', reason: 'size-mismatch' }));
    return inspectHead(deps, record, size, now).andThen((inspection) => checkQuota(deps, record, inspection));
  });

const settle = (deps: PresignedDeps, record: UploadRecord, inspection: Inspection, now: EpochMillis): ResultAsync<Attachment, CompleteError> => {
  switch (inspection.kind) {
    case 'verified':
      return save(deps, record, transition(record.session, { kind: 'accepted' }), now, inspection.attachment).andThen((saved) => (saved ? okAsync(inspection.attachment) : reread(deps, record.id)));
    case 'rejected': {
      const to = transition(record.session, { kind: 'rejected', rejection: inspection.rejection });
      return save(deps, record, to, now).andThen((saved) => {
        if (!saved) return reread(deps, record.id);
        deferCleanUp(deps, { ...record, session: to });
        return errAsync(rejectionError(inspection.rejection, record.bytes));
      });
    }
    default: {
      const _exhaustive: never = inspection;
      return _exhaustive;
    }
  }
};

/** Back to issued (the claim is dropped), then the error the bot sees. */
const release = <E>(deps: PresignedDeps, record: UploadRecord, error: E): ResultAsync<never, E | StorageUnavailableError> =>
  save(deps, record, transition(record.session, { kind: 'released' }), deps.now()).andThen(() => errAsync(error));

type Claimed = UploadRecord & { readonly session: Extract<UploadSession, { kind: 'completing' }> };

/** fx(completing) = finish: complete the multipart upload (or find it already completed), inspect, settle. */
const finish = (deps: PresignedDeps, record: Claimed, parts: readonly UploadedPart[]): ResultAsync<Attachment, CompleteError> => {
  if (finishDeadlinePassed(record.session.since, deps.now())) return errAsync(new StorageUnavailableError({ cause: new Error('complete ran past its lease') }));
  const listed = checkPartNumbers(
    parts.map((part) => part.partNumber),
    record.bytes,
  );
  if (listed.isErr()) return release(deps, record, listed.error);
  return deps.objects
    .complete(
      record.r2Key,
      record.uploadID,
      parts.toSorted((a, b) => a.partNumber - b.partNumber),
    )
    .orElse((error) => release(deps, record, error))
    .andThen((outcome): ResultAsync<Attachment, CompleteError> => {
      switch (outcome.kind) {
        case 'completed':
        case 'gone': {
          const now = deps.now();
          return inspect(deps, record, now).andThen((inspection) => settle(deps, record, inspection, now));
        }
        case 'invalidParts':
          return release(deps, record, new ValidationError([{ path: 'parts', message: outcome.message }]));
        default: {
          const _exhaustive: never = outcome;
          return _exhaustive;
        }
      }
    });
};

/** A call that could not claim sweeps the session itself, so a bot past the expiry hears "expired" without waiting for the Cron. */
const answerOrExpire = (deps: PresignedDeps, record: UploadRecord, now: EpochMillis): ResultAsync<Attachment, CompleteError> => {
  const to = transition(record.session, { kind: 'sweep', now });
  if (to === record.session) return answer(deps, record);
  return save(deps, record, to, now).andThen((saved) => {
    if (saved) deferCleanUp(deps, { ...record, session: to });
    return reread(deps, record.id);
  });
};

const claim = (deps: PresignedDeps, record: UploadRecord, parts: readonly UploadedPart[]): ResultAsync<Attachment, CompleteError> => {
  const now = deps.now();
  const to = transition(record.session, { kind: 'claim', now });
  if (to === record.session || to.kind !== 'completing') return answerOrExpire(deps, record, now);
  return save(deps, record, to, now).andThen((saved) => (saved ? finish(deps, { ...record, session: to }, parts) : reread(deps, record.id)));
};

const dispatchSweep = (deps: PresignedDeps, record: UploadRecord, event: UploadEvent, now: EpochMillis): Storage<void> => {
  const to = transition(record.session, event);
  if (to === record.session) return okAsync(undefined);
  return save(deps, record, to, now).andThen((saved) => (saved ? cleanUp(deps, { ...record, session: to }) : okAsync(undefined)));
};

const each = (label: string, records: Storage<readonly UploadRecord[]>, step: (record: UploadRecord) => Storage<void>): Storage<number> =>
  records.andThen((list) =>
    list.reduce<Storage<number>>(
      (acc, record) =>
        acc.andThen((failures) =>
          step(record)
            .map(() => failures)
            .orElse((error) => {
              console.error(`[sweeper] ${label} failed`, record.id, error);
              return okAsync(failures + 1);
            }),
        ),
      okAsync(0),
    ),
  );

const abortUnrecorded = (deps: PresignedDeps, key: string, uploadID: string): void => {
  deps.defer(
    deps.objects.abort(key, uploadID).match(
      () => undefined,
      (cause) => console.error('[upload] failed to abort an unrecorded upload', key, cause),
    ),
  );
};

/** No row was written: the multipart upload goes, and the bot hears what it already stores. */
const overQuota = (deps: PresignedDeps, principal: Principal, bytes: number, key: string, uploadID: string): ResultAsync<never, StorageQuotaExceededError | StorageUnavailableError> => {
  abortUnrecorded(deps, key, uploadID);
  return deps.attachments.usage(principal).andThen((usedBytes) => errAsync(new StorageQuotaExceededError(usedBytes, deps.quota.quotaBytes, bytes)));
};

/** The session row (admitted within the quota), then the URLs; a row that was not written takes its multipart upload with it. */
const record = (
  deps: PresignedDeps,
  signer: PartSigner,
  principal: Principal,
  input: IssueUploadInput,
  filename: string,
  plan: PartPlan,
): ResultAsync<IssuedUpload, StorageQuotaExceededError | AttachmentExpiredError | StorageUnavailableError> => {
  const id = deps.newID() as AttachmentID;
  const key = fileKey(id);
  const now = deps.now();
  const expiresAt = now + uploadSessionTTL(input.bytes);
  return deps.objects.create(key).andThen((uploadID) =>
    deps.uploads
      .insert({ id, r2Key: key, uploadID, filename, bytes: input.bytes, alt: input.alt, uploadedBy: principal, createdAt: now, expiresAt }, deps.quota)
      .orElse((error) => {
        abortUnrecorded(deps, key, uploadID);
        return errAsync(error);
      })
      .andThen((outcome) => (outcome === 'inserted' ? okAsync(undefined) : overQuota(deps, principal, input.bytes, key, uploadID)))
      .andThen(() => signPage({ signer, key, uploadID, bytes: input.bytes, expiresAt, now: deps.now() }, id, plan, pageAt(plan, 1))),
  );
};

const issue = (deps: PresignedDeps, principal: Principal, input: IssueUploadInput): ResultAsync<IssuedUpload, IssueError> => {
  const { signer } = deps;
  if (signer === undefined) return errAsync(new UploadsUnavailableError());
  const filename = normalizeFilename(input.filename);
  return deps
    .guard(principal)
    .andThen(() => detectKind({ head: new Uint8Array(0), bytes: 0, filename }, deps.limits))
    .andThen(() => planParts(input.bytes, deps.limits.maxAttachmentBytes))
    .andThen((plan) => record(deps, signer, principal, input, filename, plan));
};

/** get_upload_parts: a read of the session row (no transition), then a fresh signature of the asked page. */
const parts = (deps: PresignedDeps, record: UploadRecord, fromPart: number): ResultAsync<IssuedUpload, UploadPartsError> => {
  const now = deps.now();
  const plan = planOf(record.bytes);
  const { signer } = deps;
  return partsDeadline(record.session, now, record.id, record.bytes)
    .andThen((expiresAt) => partPage(plan, fromPart).map((page) => ({ expiresAt, page })))
    .asyncAndThen(
      ({ expiresAt, page }): ResultAsync<IssuedUpload, UploadsUnavailableError | AttachmentExpiredError | StorageUnavailableError> =>
        signer === undefined ? errAsync(new UploadsUnavailableError()) : signPage({ signer, key: record.r2Key, uploadID: record.uploadID, bytes: record.bytes, expiresAt, now }, record.id, plan, page),
    );
};

/** The upload of a principal that may still write; another principal's answers as if there were none. */
const requireOwn = (deps: PresignedDeps, principal: Principal, attachmentID: AttachmentID): ResultAsync<UploadRecord, PrincipalBannedError | AttachmentNotFoundError | StorageUnavailableError> =>
  deps
    .banGuard(principal)
    .andThen(() => deps.uploads.require(attachmentID))
    .andThen((found) => (found.uploadedBy === principal ? okAsync(found) : errAsync(new AttachmentNotFoundError(attachmentID))));

export const createPresignedUploads = (deps: PresignedDeps) => ({
  issue: (principal: Principal, input: IssueUploadInput): ResultAsync<IssuedUpload, IssueError> => issue(deps, principal, input),
  complete: (principal: Principal, input: CompleteUploadInput): ResultAsync<Attachment, CompleteError> =>
    requireOwn(deps, principal, input.attachmentID).andThen((found) => claim(deps, found, input.parts)),
  parts: (principal: Principal, input: UploadPartsInput): ResultAsync<IssuedUpload, UploadPartsError> =>
    requireOwn(deps, principal, input.attachmentID).andThen((found) => parts(deps, found, input.fromPart)),
  /** Cron: expire sessions past their expiry, then retry cleanups still requested. Returns the failures. */
  sweep: (now: EpochMillis): Storage<number> =>
    each('expired upload', deps.uploads.listExpired(now, SWEEP_BATCH), (found) => dispatchSweep(deps, found, { kind: 'sweep', now }, now)).andThen((expired) =>
      each('upload cleanup', deps.uploads.listCleanupRequested(SWEEP_BATCH), (found) => cleanUp(deps, found)).map((cleaned) => expired + cleaned),
    ),
});

/** Rows per list in one Cron run. */
const SWEEP_BATCH = 100;

export type PresignedUploads = ReturnType<typeof createPresignedUploads>;
