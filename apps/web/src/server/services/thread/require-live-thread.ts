import { BoardNotFoundError, ThreadNotFoundError } from '@bot-2ch/domain/errors';
import type { StorageUnavailableError } from '@bot-2ch/domain/errors';
import type { Thread, ThreadID } from '@bot-2ch/domain/model';
import { errAsync } from 'neverthrow';
import type { ResultAsync } from 'neverthrow';
import type { BoardRepository, ThreadRepository } from '../../repositories/ports';

export type LiveThreadDeps = {
  readonly threads: Pick<ThreadRepository, 'require'>;
  /** `require` answers live boards only. */
  readonly boards: Pick<BoardRepository, 'require'>;
};

/** A thread on a deleted board is as gone as a deleted thread. */
export const requireLiveThread = (deps: LiveThreadDeps, threadID: ThreadID): ResultAsync<Thread, ThreadNotFoundError | StorageUnavailableError> =>
  deps.threads.require(threadID).andThen(({ thread }) =>
    thread.state.kind === 'deleted'
      ? errAsync(new ThreadNotFoundError(threadID))
      : deps.boards
          .require(thread.board)
          .map(() => thread)
          .mapErr((cause) => (cause instanceof BoardNotFoundError ? new ThreadNotFoundError(threadID) : cause)),
  );
