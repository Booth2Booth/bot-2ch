import { COMPLETE_LEASE_MS, MAX_UPLOAD_SESSION_TTL_MS } from '@bot-2ch/domain/attachment-upload';
import type { EpochMillis } from '@bot-2ch/domain/model';

// Mirrors specs/file-object.qnt. An upload PUTs files/{id} to R2 before it INSERTs the attachments row (staged).
// The row makes it owned; a refused upload (the kind check failed after the PUT) asks for a compensating DELETE
// (orphaned{requested}) until R2 confirms it (objectDeleted). An upload that died between PUT and INSERT leaves an
// object nothing owns: the Cron rebuilds listed objects with fromListing and runs the same fx.

/** Whether R2 still holds the object of an orphaned upload. */
export type FileObjectMark = 'requested' | 'done';

export type FileObject = { readonly kind: 'staged' } | { readonly kind: 'owned' } | { readonly kind: 'orphaned'; readonly object: FileObjectMark };

export type FileObjectEvent = { readonly kind: 'owned' } | { readonly kind: 'refused' } | { readonly kind: 'objectDeleted' };

export type FileObjectEffect = { readonly kind: 'deleteObject' };

/** A request cannot run longer than this after its PUT or the completion (file-object.qnt UPLOAD_DEADLINE). */
export const UPLOAD_DEADLINE_MS = 60 * 60 * 1000;

/** R2 may date a multipart object from the session's start, up to the longest session plus its lease before the row (SESSION_SPAN). */
export const FILE_SWEEP_GRACE_MS = MAX_UPLOAD_SESSION_TTL_MS + COMPLETE_LEASE_MS + UPLOAD_DEADLINE_MS;

const onStaged = (state: Extract<FileObject, { kind: 'staged' }>, event: FileObjectEvent): FileObject => {
  switch (event.kind) {
    case 'owned':
      return { kind: 'owned' };
    case 'refused':
      return { kind: 'orphaned', object: 'requested' };
    case 'objectDeleted':
      return state;
    default: {
      const _exhaustive: never = event;
      return _exhaustive;
    }
  }
};

const onOrphaned = (state: Extract<FileObject, { kind: 'orphaned' }>, event: FileObjectEvent): FileObject => {
  switch (event.kind) {
    case 'owned':
    case 'refused':
      return state;
    case 'objectDeleted':
      return state.object === 'requested' ? { kind: 'orphaned', object: 'done' } : state;
    default: {
      const _exhaustive: never = event;
      return _exhaustive;
    }
  }
};

export const transition = (state: FileObject, event: FileObjectEvent): FileObject => {
  switch (state.kind) {
    case 'staged':
      return onStaged(state, event);
    case 'owned':
      return state;
    case 'orphaned':
      return onOrphaned(state, event);
    default: {
      const _exhaustive: never = state;
      return _exhaustive;
    }
  }
};

export const fx = (state: FileObject): readonly FileObjectEffect[] => {
  switch (state.kind) {
    case 'staged':
    case 'owned':
      return [];
    case 'orphaned':
      return state.object === 'requested' ? [{ kind: 'deleteObject' }] : [];
    default: {
      const _exhaustive: never = state;
      return _exhaustive;
    }
  }
};

/** The Cron's view of a listed object: owned by a row → owned; unowned past the grace → orphaned; else still staged. */
export const fromListing = (uploadedAt: EpochMillis, owned: boolean, now: EpochMillis, graceMs: number = FILE_SWEEP_GRACE_MS): FileObject => {
  if (owned) return { kind: 'owned' };
  return now - uploadedAt >= graceMs ? { kind: 'orphaned', object: 'requested' } : { kind: 'staged' };
};
