import { BoardNotFoundError, ShareNotFoundError, ShareUnavailableError, StorageUnavailableError, ThreadNotFoundError } from '@bot-2ch/domain/errors';
import type { EpochMillis, Principal, Thread, ThreadID } from '@bot-2ch/domain/model';
import { encodeShareToken, SHARE_TOKEN_BYTES, shareTokenSchema } from '@bot-2ch/domain/share-token';
import type { ShareToken } from '@bot-2ch/domain/share-token';
import { err, errAsync, ok, okAsync } from 'neverthrow';
import type { Result, ResultAsync } from 'neverthrow';
import type { BoardRepository, ListedShare, ShareRepository, ThreadRepository } from '../../repositories/ports';
import type { WriteGuard } from '../moderation/write-guard';
import type { PublishedThread, ShareLink, ShareService } from '../types';

// Public read-only links of threads (specs/thread-share.qnt): one live share per thread, a fresh token per publish.

export type ShareServiceDeps = {
  /** The share host's hostname; undefined when the deployment has none. */
  readonly shareHost: string | undefined;
  readonly shares: ShareRepository;
  readonly threads: Pick<ThreadRepository, 'require'>;
  /** `require` answers live boards only, the same condition `shares.resolve` joins on. */
  readonly boards: Pick<BoardRepository, 'require'>;
  /** Publishing and revoking are writes: a banned principal may do neither. */
  readonly guard: WriteGuard;
  readonly now: () => EpochMillis;
  readonly randomBytes: (length: number) => Uint8Array;
};

/** SHARE_HOST is optional: read it by name, blank meaning unset. */
export const shareHostOf = (env: object): string | undefined => {
  const value: unknown = Reflect.get(env, 'SHARE_HOST');
  const host = typeof value === 'string' ? value.trim() : '';
  return host === '' ? undefined : host;
};

const requireHost = (host: string | undefined): Result<string, ShareUnavailableError> => (host === undefined ? err(new ShareUnavailableError()) : ok(host));

/** A thread on a deleted board is as gone as a deleted thread: its URL would be a 404 from the start. */
const requireLiveBoard = (deps: ShareServiceDeps, thread: Thread): ResultAsync<void, ThreadNotFoundError | StorageUnavailableError> =>
  deps.boards
    .require(thread.board)
    .map(() => undefined)
    .mapErr((cause) => (cause instanceof BoardNotFoundError ? new ThreadNotFoundError(thread.id) : cause));

const requireLive = (deps: ShareServiceDeps, threadID: ThreadID): ResultAsync<void, ThreadNotFoundError | StorageUnavailableError> =>
  deps.threads.require(threadID).andThen((record) => (record.thread.state.kind === 'deleted' ? errAsync(new ThreadNotFoundError(threadID)) : requireLiveBoard(deps, record.thread)));

const linkOf = (host: string, token: ShareToken): ShareLink => ({ url: `https://${host}/s/${token}` });

const LIST_MAX = 200;

const publishedThreadOf = (host: string, { token, threadID, board, title, publishedAt }: ListedShare): PublishedThread => ({ threadID, board, title, url: linkOf(host, token).url, publishedAt });

const freshToken = (deps: ShareServiceDeps): Result<ShareToken, StorageUnavailableError> =>
  encodeShareToken(deps.randomBytes(SHARE_TOKEN_BYTES)).mapErr((cause) => new StorageUnavailableError({ cause }));

/** Inserts a new share; the batch's reread answers the live token, which is a concurrent publish's when that one won. */
const insertShare = (deps: ShareServiceDeps, threadID: ThreadID, principal: Principal): ResultAsync<ShareToken, StorageUnavailableError> =>
  freshToken(deps)
    .asyncAndThen((token) => deps.shares.insert({ token, threadID, createdByPrincipal: principal, createdAt: deps.now() }))
    .andThen((live) => (live === null ? errAsync(new StorageUnavailableError({ cause: new Error('no live share after publishing') })) : okAsync(live)));

export const createShareService = (deps: ShareServiceDeps): ShareService => ({
  status: (threadID) =>
    requireHost(deps.shareHost).asyncAndThen((host) =>
      requireLive(deps, threadID)
        .andThen(() => deps.shares.liveOf(threadID))
        .map((token) => (token === null ? null : linkOf(host, token))),
    ),
  publish: (threadID, principal) =>
    requireHost(deps.shareHost).asyncAndThen((host) =>
      deps
        .guard(principal)
        .andThen(() => requireLive(deps, threadID))
        .andThen(() => deps.shares.liveOf(threadID))
        .andThen((live) => (live === null ? insertShare(deps, threadID, principal) : okAsync(live)))
        .map((token) => linkOf(host, token)),
    ),
  revoke: (threadID, token, principal) => deps.guard(principal).andThen(() => deps.shares.revoke(threadID, token, deps.now())),
  resolve: (token) => {
    const parsed = shareTokenSchema.safeParse(token);
    if (!parsed.success) return errAsync(new ShareNotFoundError());
    return deps.shares.resolve(parsed.data).andThen((threadID) => (threadID === null ? errAsync(new ShareNotFoundError()) : okAsync(threadID)));
  },
  list: () =>
    requireHost(deps.shareHost).asyncAndThen((host) =>
      deps.shares.list(LIST_MAX + 1).map((rows) => ({ shares: rows.slice(0, LIST_MAX).map((row) => publishedThreadOf(host, row)), truncated: rows.length > LIST_MAX })),
    ),
  requireAttachment: (threadID, attachmentID) => deps.shares.ownsAttachment(threadID, attachmentID).andThen((owned) => (owned ? okAsync(undefined) : errAsync(new ShareNotFoundError()))),
  urlOf: (token) => requireHost(deps.shareHost).map((host) => linkOf(host, token).url),
});
