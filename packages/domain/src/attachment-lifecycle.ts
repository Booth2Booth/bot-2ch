import { err, ok } from 'neverthrow';
import type { Result } from 'neverthrow';
import { AttachmentDeniedError, AttachmentExpiredError, AttachmentNotFoundError, ValidationError } from './errors';
import { ATTACHMENT_TTL_MS, MAX_ATTACHMENTS_PER_POST } from './limits';
import type { AttachmentID, AttachmentState, EpochMillis, Principal } from './model';

// Mirrors specs/attachment-lifecycle.qnt. Rebuilt per request / per sweep from the D1 row: one
// transition, then fx once when the state changed (ignored events return the same reference).
// deleteObject must happen: `object` stays 'requested' in D1 until the driver dispatches `objectDeleted`,
// and the Cron rebuilds such rows and runs fx again. A file over 1 GiB carries retainUntil from its INSERT; once it
// is attached, `retire` at or after that time moves it to `retired` (deleted from R2, shown on its post as gone).

/** Whether R2 still holds the object of a swept, deleted or retired upload. */
export type ObjectMark = 'requested' | 'done';

/** `retainUntil`: null for a file kept for good (at most LARGE_ATTACHMENT_BYTES). */
export type AttachmentLifecycle =
  | { readonly kind: 'pending'; readonly expiresAt: EpochMillis; readonly uploadedBy: Principal; readonly retainUntil: EpochMillis | null }
  | { readonly kind: 'attached'; readonly attachedAt: EpochMillis; readonly retainUntil: EpochMillis | null }
  | { readonly kind: 'swept'; readonly object: ObjectMark }
  | { readonly kind: 'deleted'; readonly deletedAt: EpochMillis; readonly object: ObjectMark }
  | { readonly kind: 'retired'; readonly retiredAt: EpochMillis; readonly object: ObjectMark };

export type AttachmentEvent =
  | { readonly kind: 'attach'; readonly now: EpochMillis }
  | { readonly kind: 'sweep'; readonly now: EpochMillis }
  | { readonly kind: 'delete'; readonly at: EpochMillis }
  | { readonly kind: 'retire'; readonly now: EpochMillis }
  | { readonly kind: 'objectDeleted' };

/** Remove the object from R2 (the D1 row follows the state). */
export type AttachmentEffect = { readonly kind: 'deleteObject' };

export const uploaded = (now: EpochMillis, uploadedBy: Principal, ttlMs: number = ATTACHMENT_TTL_MS, retainUntil: EpochMillis | null = null): AttachmentLifecycle => ({
  kind: 'pending',
  expiresAt: now + ttlMs,
  uploadedBy,
  retainUntil,
});

const onPending = (state: Extract<AttachmentLifecycle, { kind: 'pending' }>, event: AttachmentEvent): AttachmentLifecycle => {
  switch (event.kind) {
    case 'attach':
      return event.now < state.expiresAt ? { kind: 'attached', attachedAt: event.now, retainUntil: state.retainUntil } : state;
    case 'sweep':
      return event.now >= state.expiresAt ? { kind: 'swept', object: 'requested' } : state;
    case 'delete':
      return { kind: 'deleted', deletedAt: event.at, object: 'requested' };
    // An unattached upload is the sweep's: its TTL is shorter than any retention.
    case 'retire':
    case 'objectDeleted':
      return state;
    default: {
      const _exhaustive: never = event;
      return _exhaustive;
    }
  }
};

const onAttached = (state: Extract<AttachmentLifecycle, { kind: 'attached' }>, event: AttachmentEvent): AttachmentLifecycle => {
  switch (event.kind) {
    case 'attach':
    case 'sweep':
    case 'objectDeleted':
      return state;
    case 'delete':
      return { kind: 'deleted', deletedAt: event.at, object: 'requested' };
    case 'retire':
      return state.retainUntil !== null && event.now >= state.retainUntil ? { kind: 'retired', retiredAt: event.now, object: 'requested' } : state;
    default: {
      const _exhaustive: never = event;
      return _exhaustive;
    }
  }
};

const onGone = (state: Extract<AttachmentLifecycle, { kind: 'swept' | 'deleted' }>, event: AttachmentEvent): AttachmentLifecycle => {
  switch (event.kind) {
    case 'attach':
    case 'sweep':
    case 'delete':
    case 'retire':
      return state;
    case 'objectDeleted':
      return state.object === 'requested' ? { ...state, object: 'done' } : state;
    default: {
      const _exhaustive: never = event;
      return _exhaustive;
    }
  }
};

/** Moderation wins over retention: a deleted post's attachment is not found, not gone. The object mark carries over. */
const onRetired = (state: Extract<AttachmentLifecycle, { kind: 'retired' }>, event: AttachmentEvent): AttachmentLifecycle => {
  switch (event.kind) {
    case 'attach':
    case 'sweep':
    case 'retire':
      return state;
    case 'delete':
      return { kind: 'deleted', deletedAt: event.at, object: state.object };
    case 'objectDeleted':
      return state.object === 'requested' ? { ...state, object: 'done' } : state;
    default: {
      const _exhaustive: never = event;
      return _exhaustive;
    }
  }
};

export const transition = (state: AttachmentLifecycle, event: AttachmentEvent): AttachmentLifecycle => {
  switch (state.kind) {
    case 'pending':
      return onPending(state, event);
    case 'attached':
      return onAttached(state, event);
    case 'swept':
    case 'deleted':
      return onGone(state, event);
    case 'retired':
      return onRetired(state, event);
    default: {
      const _exhaustive: never = state;
      return _exhaustive;
    }
  }
};

export const fx = (state: AttachmentLifecycle): readonly AttachmentEffect[] => {
  switch (state.kind) {
    case 'pending':
    case 'attached':
      return [];
    case 'swept':
    case 'deleted':
    case 'retired':
      return state.object === 'requested' ? [{ kind: 'deleteObject' }] : [];
    default: {
      const _exhaustive: never = state;
      return _exhaustive;
    }
  }
};

/**
 * The contract's AttachmentState is what a post shows; the owner comes from uploaded_by_principal and retainUntil from
 * retain_until. `gone` does not tell whether R2 dropped the object yet, so it is rebuilt as requested (a repeat delete is harmless).
 */
export const fromAttachmentState = (state: AttachmentState, uploadedBy: Principal, retainUntil: EpochMillis | null): AttachmentLifecycle => {
  switch (state.kind) {
    case 'pending':
      return { ...state, uploadedBy, retainUntil };
    case 'attached':
      return { ...state, retainUntil };
    case 'gone':
      return { kind: 'retired', retiredAt: state.goneAt, object: 'requested' };
    default: {
      const _exhaustive: never = state;
      return _exhaustive;
    }
  }
};

type AttachError = ValidationError | AttachmentNotFoundError | AttachmentExpiredError | AttachmentDeniedError;

const checkOne = (attachmentID: AttachmentID, state: AttachmentLifecycle | undefined, now: EpochMillis, principal: Principal): Result<AttachmentID, AttachError> => {
  if (state === undefined) return err(new AttachmentNotFoundError(attachmentID));
  switch (state.kind) {
    case 'pending':
      // Another principal's upload is hidden, as if it did not exist.
      if (state.uploadedBy !== principal) return err(new AttachmentNotFoundError(attachmentID));
      return now < state.expiresAt ? ok(attachmentID) : err(new AttachmentExpiredError(attachmentID));
    case 'attached':
      return err(new AttachmentDeniedError('already-attached'));
    case 'swept':
    case 'deleted':
    case 'retired':
      return err(new AttachmentNotFoundError(attachmentID));
    default: {
      // A row with an unknown state is not attachable.
      const _exhaustive: never = state;
      return err(new AttachmentNotFoundError(attachmentID));
    }
  }
};

/** Checks create_thread / post `attachment_ids`: at most 4, no repeats, each pending, unexpired at `now` and uploaded by `principal`. */
export const checkAttachable = (
  ids: readonly AttachmentID[],
  lookup: (attachmentID: AttachmentID) => AttachmentLifecycle | undefined,
  now: EpochMillis,
  principal: Principal,
): Result<readonly AttachmentID[], AttachError> => {
  if (ids.length > MAX_ATTACHMENTS_PER_POST) return err(new ValidationError([{ path: 'attachment_ids', message: `at most ${MAX_ATTACHMENTS_PER_POST} attachments` }]));
  if (new Set(ids).size !== ids.length) return err(new ValidationError([{ path: 'attachment_ids', message: 'duplicate attachment id' }]));
  return ids.reduce<Result<readonly AttachmentID[], AttachError>>(
    (acc, attachmentID) => acc.andThen((checked) => checkOne(attachmentID, lookup(attachmentID), now, principal).map((one) => [...checked, one])),
    ok([]),
  );
};
