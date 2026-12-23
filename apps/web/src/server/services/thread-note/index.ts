import { BoardNotFoundError, ThreadNoteLimitError, ThreadNotFoundError, ValidationError } from '@bot-2ch/domain/errors';
import type { StorageUnavailableError } from '@bot-2ch/domain/errors';
import type { EpochMillis, PostNo, Principal, Thread, ThreadID, Trip } from '@bot-2ch/domain/model';
import { MAX_THREAD_NOTES } from '@bot-2ch/domain/thread-note';
import type { ThreadNote } from '@bot-2ch/domain/thread-note';
import { resolveAuthor } from '@bot-2ch/domain/trip';
import type { TripHMAC } from '@bot-2ch/domain/trip';
import { err, errAsync, ok } from 'neverthrow';
import type { Result, ResultAsync } from 'neverthrow';
import type { BoardRepository, ThreadNoteRepository, ThreadRepository } from '../../repositories/ports';
import type { WriteGuard } from '../moderation/write-guard';
import type { NoteOwnerError, SetThreadNoteInput, ThreadNoteService } from '../types';

// Private notes per (trip, thread). The secret in `author` proves the owner: only the trip made from it goes further.

export type ThreadNoteServiceDeps = {
  readonly notes: ThreadNoteRepository;
  readonly threads: Pick<ThreadRepository, 'require'>;
  readonly boards: Pick<BoardRepository, 'require'>;
  readonly guard: WriteGuard;
  readonly hmac: TripHMAC;
  readonly now: () => EpochMillis;
};

const invalid = (path: string, message: string): ValidationError => new ValidationError([{ path, message }]);

/** The write limit comes first, also for a read: it slows down guessing someone's secret. */
const ownerOf = (deps: ThreadNoteServiceDeps, principal: Principal, author: string): ResultAsync<Trip, NoteOwnerError> =>
  deps
    .guard(principal)
    .andThen(() => resolveAuthor(author, deps.hmac))
    .andThen(({ trip }) => (trip === null ? err(invalid('author', 'pass name#secret: a note belongs to the trip made from the secret')) : ok(trip)));

/** A thread on a deleted board is as gone as a deleted thread. */
const requireLive = (deps: ThreadNoteServiceDeps, threadID: ThreadID): ResultAsync<Thread, ThreadNotFoundError | StorageUnavailableError> =>
  deps.threads.require(threadID).andThen(({ thread }) =>
    thread.state.kind === 'deleted'
      ? errAsync(new ThreadNotFoundError(threadID))
      : deps.boards
          .require(thread.board)
          .map(() => thread)
          .mapErr((cause) => (cause instanceof BoardNotFoundError ? new ThreadNotFoundError(threadID) : cause)),
  );

const beyond = (path: string, no: PostNo | null, { postCount }: Thread) => (no === null || no <= postCount ? [] : [{ path, message: `the thread has ${postCount} posts` }]);

const toNote = (input: SetThreadNoteInput, thread: Thread, now: EpochMillis): Result<ThreadNote, ValidationError> => {
  const { threadID, reason, revisit, seenNo = null } = input;
  const issues = [...beyond('seen_no', seenNo, thread), ...beyond('revisit.from_no', revisit.kind === 'posts_after' ? revisit.fromNo : null, thread)];
  if (issues.length > 0) return err(new ValidationError(issues));
  return ok({ threadID, reason, revisit, seenNo, updatedAt: now });
};

export const createThreadNoteService = (deps: ThreadNoteServiceDeps): ThreadNoteService => ({
  set: (principal, input) =>
    ownerOf(deps, principal, input.author).andThen((trip) =>
      requireLive(deps, input.threadID)
        .andThen((thread) => toNote(input, thread, deps.now()))
        .andThen((note) => deps.notes.put(trip, note, MAX_THREAD_NOTES).andThen((outcome) => (outcome === 'full' ? err(new ThreadNoteLimitError(MAX_THREAD_NOTES)) : ok({ trip, note })))),
    ),
  list: (principal, author) => ownerOf(deps, principal, author).andThen((trip) => deps.notes.listOf(trip).map((notes) => ({ trip, now: deps.now(), notes }))),
  remove: (principal, { author, threadID }) => ownerOf(deps, principal, author).andThen((trip) => deps.notes.remove(trip, threadID).map((removed) => ({ trip, removed }))),
});
