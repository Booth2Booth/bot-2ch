import { COMPLETE_LEASE_MS, MAX_UPLOAD_SESSION_TTL_MS, uploadSessionTTL } from '@bot-2ch/domain/attachment-upload';
import { describe, expect, it } from 'vitest';
import { FILE_SWEEP_GRACE_MS, UPLOAD_DEADLINE_MS, fromListing, fx, transition } from './file-object';
import type { FileObject, FileObjectEvent } from './file-object';

const staged: FileObject = { kind: 'staged' };
const owned: FileObject = { kind: 'owned' };
const requested: FileObject = { kind: 'orphaned', object: 'requested' };
const done: FileObject = { kind: 'orphaned', object: 'done' };

const ownedEvent: FileObjectEvent = { kind: 'owned' };
const refused: FileObjectEvent = { kind: 'refused' };
const objectDeleted: FileObjectEvent = { kind: 'objectDeleted' };

describe('transition (specs/file-object.qnt)', () => {
  it.each<{ name: string; state: FileObject; event: FileObjectEvent; expected: FileObject }>([
    { name: 'staged + owned (the row is inserted)', state: staged, event: ownedEvent, expected: owned },
    { name: 'staged + refused asks for a compensating delete', state: staged, event: refused, expected: requested },
    { name: 'orphaned{requested} + objectDeleted is done', state: requested, event: objectDeleted, expected: done },
  ])('$name', ({ state, event, expected }) => {
    expect(transition(state, event)).toEqual(expected);
  });

  it.each<{ name: string; state: FileObject; event: FileObjectEvent }>([
    { name: 'staged ignores objectDeleted', state: staged, event: objectDeleted },
    ...[ownedEvent, refused, objectDeleted].map((event) => ({ name: `owned ignores ${event.kind}`, state: owned, event })),
    { name: 'orphaned ignores owned', state: requested, event: ownedEvent },
    { name: 'orphaned ignores refused', state: requested, event: refused },
    { name: 'done ignores objectDeleted', state: done, event: objectDeleted },
  ])('$name', ({ state, event }) => {
    expect(transition(state, event)).toBe(state);
  });
});

describe('fx', () => {
  it.each<{ state: FileObject; expected: ReturnType<typeof fx> }>([
    { state: staged, expected: [] },
    { state: owned, expected: [] },
    { state: requested, expected: [{ kind: 'deleteObject' }] },
    { state: done, expected: [] },
  ])('$state.kind $state.object', ({ state, expected }) => {
    expect(fx(state)).toEqual(expected);
  });
});

describe('fromListing (the Cron rebuilds a listed object)', () => {
  const NOW = 10 * FILE_SWEEP_GRACE_MS;

  it('treats an object an attachments row owns as owned, however old', () => {
    expect(fromListing(0, true, NOW)).toEqual(owned);
  });

  it('treats an unowned object past the grace as an orphan to delete', () => {
    expect(fromListing(NOW - FILE_SWEEP_GRACE_MS, false, NOW)).toEqual(requested);
  });

  it('leaves an unowned object inside the grace alone (its upload may still insert the row)', () => {
    expect(fromListing(NOW - FILE_SWEEP_GRACE_MS + 1, false, NOW)).toEqual(staged);
  });

  it('takes the grace as an argument', () => {
    expect(fromListing(NOW - 5, false, NOW, 5)).toEqual(requested);
    expect(fromListing(NOW - 4, false, NOW, 5)).toEqual(staged);
  });

  it('waits the longest session, its lease and an hour for the row by default', () => {
    expect(UPLOAD_DEADLINE_MS).toBe(60 * 60 * 1000);
    expect(FILE_SWEEP_GRACE_MS).toBe(MAX_UPLOAD_SESSION_TTL_MS + COMPLETE_LEASE_MS + UPLOAD_DEADLINE_MS);
    expect(FILE_SWEEP_GRACE_MS).toBe(12 * 3_600_000 + 2 * 60_000 + 3_600_000);
  });
});

describe('FILE_SWEEP_GRACE_MS (specs/file-object.qnt SWEEP_GRACE > SESSION_SPAN + UPLOAD_DEADLINE)', () => {
  const SESSION_SPAN = uploadSessionTTL(Number.MAX_SAFE_INTEGER) + COMPLETE_LEASE_MS;
  const UPLOADED_AT = 5_000_000;

  it('never cleans the object of the longest session before the row can be written', () => {
    // R2 dates the object from the multipart upload's creation; the last claim starts just before the expiry, the
    // lease runs out SESSION_SPAN after the creation, and the row follows within the upload deadline.
    const lastRowAt = UPLOADED_AT + SESSION_SPAN + UPLOAD_DEADLINE_MS - 1;
    expect(fromListing(UPLOADED_AT, false, lastRowAt)).toEqual(staged);
  });

  it('cleans it from that deadline on', () => {
    expect(fromListing(UPLOADED_AT, false, UPLOADED_AT + SESSION_SPAN + UPLOAD_DEADLINE_MS)).toEqual(requested);
  });

  it('keeps an unowned object dated 11 hours back, as when a 12-hour upload has just completed', () => {
    expect(fromListing(UPLOADED_AT, false, UPLOADED_AT + 11 * 3_600_000)).toEqual(staged);
  });

  it('is exactly the span plus the deadline: the 1 hour is the upload deadline, not spare margin', () => {
    expect(FILE_SWEEP_GRACE_MS).toBe(SESSION_SPAN + UPLOAD_DEADLINE_MS);
  });
});
