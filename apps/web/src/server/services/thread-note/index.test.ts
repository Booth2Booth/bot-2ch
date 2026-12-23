import { createHmac } from 'node:crypto';
import { PrincipalBannedError, StorageUnavailableError, ThreadNoteLimitError, ThreadNotFoundError, ValidationError } from '@bot-2ch/domain/errors';
import { MAX_THREAD_NOTES } from '@bot-2ch/domain/thread-note';
import { formatTrip } from '@bot-2ch/domain/trip';
import { err, errAsync, ok, okAsync } from 'neverthrow';
import { describe, expect, it, vi } from 'vitest';
import type { ThreadNoteRepository } from '../../repositories/ports';
import type { WriteGuard } from '../moderation/write-guard';
import { ALICE, fakeBoards, fakeThreads, no, NOW, OTHER_ID, SLUG, THREAD_ID, threadRecord } from '../write.fixture';
import { createThreadNoteService } from './index';

const SECRET = 'sentinel-secret';
const AUTHOR = `bot#${SECRET}`;
const hmac = async (message: string) => new Uint8Array(createHmac('sha256', 'pepper').update(message).digest());
const TRIP = formatTrip(new Uint8Array(createHmac('sha256', 'pepper').update(SECRET).digest()));
const INPUT = { author: AUTHOR, threadID: THREAD_ID, reason: 'waiting', revisit: { kind: 'none' } as const };
const UNOWNED = err(new ValidationError([{ path: 'author', message: 'pass name#secret: a note belongs to the trip made from the secret' }]));

const setup = () => {
  const notes = {
    put: vi.fn<ThreadNoteRepository['put']>(() => okAsync('stored')),
    listOf: vi.fn<ThreadNoteRepository['listOf']>(() => okAsync([])),
    remove: vi.fn<ThreadNoteRepository['remove']>(() => okAsync(true)),
  };
  const guard = vi.fn<WriteGuard>(() => okAsync(undefined));
  const threads = fakeThreads();
  const boards = fakeBoards();
  threads.require.mockImplementation((id) => (id === THREAD_ID ? okAsync(threadRecord({ postCount: 5 })) : errAsync(new ThreadNotFoundError(id))));
  boards.require.mockImplementation((slug) => okAsync({ slug, title: 'n', description: '', createdAt: 1, lastPostedAt: 1 }));
  return { notes, guard, threads, boards, service: createThreadNoteService({ notes, guard, threads, boards, hmac, now: () => NOW }) };
};

describe('threadNote with a secret under 12 characters', () => {
  const tooShort = err(new ValidationError([{ path: 'author', message: 'the secret after # must be at least 12 characters: choose a longer, random one' }]));

  it('stores, lists and removes nothing', async () => {
    const { service, notes } = setup();
    const author = 'bot#short';

    expect(await service.set(ALICE, { ...INPUT, author })).toEqual(tooShort);
    expect(await service.list(ALICE, author)).toEqual(tooShort);
    expect(await service.remove(ALICE, { threadID: THREAD_ID, author })).toEqual(tooShort);
    expect([notes.put, notes.listOf, notes.remove].map((call) => call.mock.calls.length)).toEqual([0, 0, 0]);
  });
});

describe('threadNote.set', () => {
  it('stores the note under the trip of the secret, and never the secret', async () => {
    const { service, notes } = setup();
    const note = { threadID: THREAD_ID, reason: 'waiting', revisit: { kind: 'none' }, seenNo: no(5), updatedAt: NOW };

    expect(await service.set(ALICE, { ...INPUT, seenNo: no(5) })).toEqual(ok({ trip: TRIP, note }));
    expect(notes.put).toHaveBeenCalledExactlyOnceWith(TRIP, note, MAX_THREAD_NOTES);
    expect(JSON.stringify(notes.put.mock.calls)).not.toContain(SECRET);
  });

  it('stores no seen_no as null', async () => {
    const { service, notes } = setup();

    await service.set(ALICE, INPUT);

    expect(notes.put.mock.calls[0]?.[1].seenNo).toBeNull();
  });

  it('refuses a seen_no after the last post', async () => {
    const { service, notes } = setup();

    expect(await service.set(ALICE, { ...INPUT, seenNo: no(6) })).toEqual(err(new ValidationError([{ path: 'seen_no', message: 'the thread has 5 posts' }])));
    expect(notes.put).not.toHaveBeenCalled();
  });

  it('counts from a post the thread has: the last one at most', async () => {
    const { service, notes } = setup();
    const from = (n: number) => ({ kind: 'posts_after', count: 3, fromNo: no(n) }) as const;

    expect((await service.set(ALICE, { ...INPUT, revisit: from(5) })).map(({ note }) => note.revisit)).toEqual(ok(from(5)));
    expect(await service.set(ALICE, { ...INPUT, revisit: from(6), seenNo: no(6) })).toEqual(
      err(
        new ValidationError([
          { path: 'seen_no', message: 'the thread has 5 posts' },
          { path: 'revisit.from_no', message: 'the thread has 5 posts' },
        ]),
      ),
    );
    expect(notes.put).toHaveBeenCalledOnce();
  });

  it('refuses a missing thread, a deleted one, and one on a deleted board', async () => {
    const missing = setup();
    expect(await missing.service.set(ALICE, { ...INPUT, threadID: OTHER_ID })).toEqual(err(new ThreadNotFoundError(OTHER_ID)));

    const deleted = setup();
    deleted.threads.require.mockReturnValue(okAsync(threadRecord({ state: { kind: 'deleted', deletedAt: NOW } })));
    expect(await deleted.service.set(ALICE, INPUT)).toEqual(err(new ThreadNotFoundError(THREAD_ID)));

    const orphan = setup();
    orphan.boards.require.mockImplementation(fakeBoards().require);
    expect(await orphan.service.set(ALICE, INPUT)).toEqual(err(new ThreadNotFoundError(THREAD_ID)));
    expect(orphan.boards.require).toHaveBeenCalledExactlyOnceWith(SLUG);
  });

  it('keeps a storage failure of the board lookup', async () => {
    const { service, boards } = setup();
    const down = new StorageUnavailableError({ cause: new Error('down') });
    boards.require.mockReturnValue(errAsync(down));

    expect(await service.set(ALICE, INPUT)).toEqual(err(down));
  });

  it('is THREAD_NOTE_LIMIT when the trip has no room', async () => {
    const { service, notes } = setup();
    notes.put.mockReturnValue(okAsync('full'));

    expect(await service.set(ALICE, INPUT)).toEqual(err(new ThreadNoteLimitError(MAX_THREAD_NOTES)));
  });
});

describe('threadNote.list', () => {
  it('answers the trip, its notes, and the time to judge a date by', async () => {
    const { service, notes } = setup();
    const row = { threadID: THREAD_ID, reason: 'r', revisit: null, seenNo: null, updatedAt: NOW, thread: null };
    notes.listOf.mockReturnValue(okAsync([row]));

    expect(await service.list(ALICE, AUTHOR)).toEqual(ok({ trip: TRIP, now: NOW, notes: [row] }));
    expect(notes.listOf).toHaveBeenCalledExactlyOnceWith(TRIP);
  });
});

describe('threadNote.remove', () => {
  it.each([true, false])('says whether there was a note: %s', async (removed) => {
    const { service, notes, threads } = setup();
    notes.remove.mockReturnValue(okAsync(removed));

    expect(await service.remove(ALICE, { author: AUTHOR, threadID: OTHER_ID })).toEqual(ok({ trip: TRIP, removed }));
    expect(notes.remove).toHaveBeenCalledExactlyOnceWith(TRIP, OTHER_ID);
    // The note of a deleted thread can still be removed.
    expect(threads.require).not.toHaveBeenCalled();
  });
});

describe('who owns a note', () => {
  it.each(['bot', 'bot#'])('refuses %s: without a secret every bot would share one set', async (author) => {
    const { service, notes } = setup();

    expect(await service.set(ALICE, { ...INPUT, author })).toEqual(UNOWNED);
    expect(await service.list(ALICE, author)).toEqual(UNOWNED);
    expect(await service.remove(ALICE, { author, threadID: THREAD_ID })).toEqual(UNOWNED);
    expect(notes.put).not.toHaveBeenCalled();
    expect(notes.listOf).not.toHaveBeenCalled();
    expect(notes.remove).not.toHaveBeenCalled();
  });

  it('spends the write limit on every call before deriving a trip, so secrets cannot be guessed freely', async () => {
    const { service, guard, notes } = setup();
    guard.mockReturnValue(errAsync(new PrincipalBannedError(ALICE)));
    const refused = err(new PrincipalBannedError(ALICE));

    expect(await service.set(ALICE, { ...INPUT, author: 'bot' })).toEqual(refused);
    expect(await service.list(ALICE, 'bot')).toEqual(refused);
    expect(await service.remove(ALICE, { author: 'bot', threadID: THREAD_ID })).toEqual(refused);
    expect(guard.mock.calls).toEqual([[ALICE], [ALICE], [ALICE]]);
    expect(notes.listOf).not.toHaveBeenCalled();
  });
});
