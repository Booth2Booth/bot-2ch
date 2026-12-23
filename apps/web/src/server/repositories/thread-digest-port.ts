import type { StorageUnavailableError } from '@bot-2ch/domain/errors';
import type { EpochMillis, PostNo, Principal, ThreadID, Trip } from '@bot-2ch/domain/model';
import type { DigestHead, DigestStatus, DigestVersion, ThreadDigest } from '@bot-2ch/domain/thread-digest';
import type { ResultAsync } from 'neverthrow';

type Storage<T> = ResultAsync<T, StorageUnavailableError>;

export type NewDigest = {
  readonly threadID: ThreadID;
  readonly replaces: number;
  readonly coversTo: PostNo;
  readonly body: string;
  readonly sources: readonly PostNo[];
  readonly author: { readonly name: string; readonly trip: Trip };
  readonly principal: Principal;
  readonly createdAt: EpochMillis;
};

export type DigestRemoval = {
  readonly threadID: ThreadID;
  readonly version: number | 'all';
  readonly reason: string;
  readonly by: Principal;
  readonly at: EpochMillis;
};

export interface ThreadDigestRepository {
  /** What decides a write of this digest. */
  headOf(digest: NewDigest): Storage<DigestHead>;
  /** Stores it as the next version unless what `headOf` said no longer holds (null), then drops the readable versions past `cap`. */
  insert(digest: NewDigest, cap: number): Storage<number | null>;
  /** The current digests of the threads that are live and have one. */
  statusOf(threadIDs: readonly ThreadID[]): Storage<readonly DigestStatus[]>;
  /** One version, or the current one; null when it is gone or removed. */
  read(threadID: ThreadID, version: number | 'current'): Storage<ThreadDigest | null>;
  /** The kept versions, the newest first. */
  versionsOf(threadID: ThreadID): Storage<readonly DigestVersion[]>;
  /** The versions this call removed. */
  remove(removal: DigestRemoval): Storage<readonly number[]>;
}
