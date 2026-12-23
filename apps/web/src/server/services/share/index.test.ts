import { BoardNotFoundError, PrincipalBannedError, RateLimitedError, ShareNotFoundError, ShareUnavailableError, StorageUnavailableError, ThreadNotFoundError } from '@bot-2ch/domain/errors';
import type { EpochMillis, ThreadID } from '@bot-2ch/domain/model';
import type { ShareToken } from '@bot-2ch/domain/share-token';
import { err, errAsync, ok, okAsync } from 'neverthrow';
import { describe, expect, it, vi } from 'vitest';
import type { ListedShare, ShareRepository } from '../../repositories/ports';
import type { WriteGuard } from '../moderation/write-guard';
import { A1, ALICE, fakeBoards, fakeThreads, NOW, OTHER_ID, SLUG, THREAD_ID, threadRecord } from '../write.fixture';
import { createShareService, shareHostOf } from './index';
import type { ShareServiceDeps } from './index';

const HOST = 'share.example.test';
const ZERO_TOKEN = 'A'.repeat(43) as ShareToken;
const OLD_TOKEN = 'b'.repeat(43) as ShareToken;
const urlOf = (token: string) => `https://${HOST}/s/${token}`;

const setup = (overrides: Partial<ShareServiceDeps> = {}) => {
  const shares = {
    liveOf: vi.fn<ShareRepository['liveOf']>(() => okAsync(null)),
    insert: vi.fn<ShareRepository['insert']>((share) => okAsync(share.token)),
    revoke: vi.fn<ShareRepository['revoke']>(() => okAsync(undefined)),
    resolve: vi.fn<ShareRepository['resolve']>(() => okAsync(THREAD_ID)),
    list: vi.fn<ShareRepository['list']>(() => okAsync([])),
    ownsAttachment: vi.fn<ShareRepository['ownsAttachment']>(() => okAsync(true)),
  };
  const randomBytes = vi.fn<(length: number) => Uint8Array>((length) => new Uint8Array(length));
  const threads = fakeThreads();
  const guard = vi.fn<WriteGuard>(() => okAsync(undefined));
  const boards = fakeBoards();
  boards.require.mockImplementation((slug) => okAsync({ slug, title: 'ニュース', description: '', createdAt: 1, lastPostedAt: 1 }));
  const deps: ShareServiceDeps = { shareHost: HOST, shares, threads, boards, guard, now: () => NOW as EpochMillis, randomBytes, ...overrides };
  return { shares, threads, boards, guard, randomBytes, service: createShareService(deps) };
};

const deletedThread = () => okAsync(threadRecord({ state: { kind: 'deleted', deletedAt: NOW } }));

describe('shareHostOf', () => {
  it.each<[string, object, string | undefined]>([
    ['the configured host', { SHARE_HOST: HOST }, HOST],
    ['a host with spaces around it', { SHARE_HOST: `  ${HOST} ` }, HOST],
    ['an empty host', { SHARE_HOST: '' }, undefined],
    ['a blank host', { SHARE_HOST: '   ' }, undefined],
    ['no host', {}, undefined],
    ['a host that is not a string', { SHARE_HOST: 1 }, undefined],
  ])('reads %s', (_name, env, host) => {
    expect(shareHostOf(env)).toBe(host);
  });
});

describe('urlOf', () => {
  it('is the token on the share host', () => {
    expect(setup().service.urlOf(ZERO_TOKEN)).toEqual(ok(urlOf(ZERO_TOKEN)));
  });

  it('is SHARE_UNAVAILABLE without a share host', () => {
    expect(setup({ shareHost: undefined }).service.urlOf(ZERO_TOKEN)).toEqual(err(new ShareUnavailableError()));
  });
});

describe('status', () => {
  it('is null for a thread never published', async () => {
    const { service, shares } = setup();

    expect(await service.status(THREAD_ID)).toEqual(ok(null));
    expect(shares.liveOf).toHaveBeenCalledWith(THREAD_ID);
  });

  it('is the live share’s URL', async () => {
    const { service, shares } = setup();
    shares.liveOf.mockReturnValue(okAsync(OLD_TOKEN));

    expect(await service.status(THREAD_ID)).toEqual(ok({ url: urlOf(OLD_TOKEN) }));
  });

  it('is SHARE_UNAVAILABLE without a share host, before reading anything', async () => {
    const { service, shares, threads } = setup({ shareHost: undefined });

    expect(await service.status(THREAD_ID)).toEqual(err(new ShareUnavailableError()));
    expect(threads.require).not.toHaveBeenCalled();
    expect(shares.liveOf).not.toHaveBeenCalled();
  });

  it('is THREAD_NOT_FOUND for an unknown thread', async () => {
    const { service, shares } = setup();

    expect(await service.status(OTHER_ID)).toEqual(err(new ThreadNotFoundError(OTHER_ID)));
    expect(shares.liveOf).not.toHaveBeenCalled();
  });

  it('is THREAD_NOT_FOUND for a deleted thread, even with a share left', async () => {
    const { service, shares, threads } = setup();
    threads.require.mockReturnValue(deletedThread());
    shares.liveOf.mockReturnValue(okAsync(OLD_TOKEN));

    expect(await service.status(THREAD_ID)).toEqual(err(new ThreadNotFoundError(THREAD_ID)));
  });

  it('is THREAD_NOT_FOUND for a live thread on a deleted board, even with a share left', async () => {
    const { service, shares, boards } = setup();
    boards.require.mockReturnValue(errAsync(new BoardNotFoundError(SLUG)));
    shares.liveOf.mockReturnValue(okAsync(OLD_TOKEN));

    expect(await service.status(THREAD_ID)).toEqual(err(new ThreadNotFoundError(THREAD_ID)));
    expect(boards.require).toHaveBeenCalledWith(SLUG);
    expect(shares.liveOf).not.toHaveBeenCalled();
  });

  it('passes a storage failure of the board read on', async () => {
    const { service, boards } = setup();
    boards.require.mockReturnValue(errAsync(new StorageUnavailableError()));

    expect(await service.status(THREAD_ID)).toEqual(err(new StorageUnavailableError()));
  });

  it('does not read the board of a deleted thread', async () => {
    const { service, threads, boards } = setup();
    threads.require.mockReturnValue(deletedThread());

    await service.status(THREAD_ID);
    expect(boards.require).not.toHaveBeenCalled();
  });

  it('passes a storage failure on', async () => {
    const { service, shares } = setup();
    shares.liveOf.mockReturnValue(errAsync(new StorageUnavailableError()));

    expect(await service.status(THREAD_ID)).toEqual(err(new StorageUnavailableError()));
  });
});

describe('publish', () => {
  it('inserts a fresh 32-byte token for a thread without a live share', async () => {
    const { service, shares, randomBytes } = setup();

    expect(await service.publish(THREAD_ID, ALICE)).toEqual(ok({ url: urlOf(ZERO_TOKEN) }));
    expect(randomBytes).toHaveBeenCalledWith(32);
    expect(shares.insert).toHaveBeenCalledWith({ token: ZERO_TOKEN, threadID: THREAD_ID, createdByPrincipal: ALICE, createdAt: NOW });
  });

  it('answers the live share without a new token', async () => {
    const { service, shares, randomBytes } = setup();
    shares.liveOf.mockReturnValue(okAsync(OLD_TOKEN));

    expect(await service.publish(THREAD_ID, ALICE)).toEqual(ok({ url: urlOf(OLD_TOKEN) }));
    expect(randomBytes).not.toHaveBeenCalled();
    expect(shares.insert).not.toHaveBeenCalled();
  });

  it('answers the winner’s token when a concurrent publish inserted first', async () => {
    const { service, shares } = setup();
    shares.insert.mockReturnValue(okAsync(OLD_TOKEN));

    expect(await service.publish(THREAD_ID, ALICE)).toEqual(ok({ url: urlOf(OLD_TOKEN) }));
  });

  it('is a storage error when no live share is left after the insert', async () => {
    const { service, shares } = setup();
    shares.insert.mockReturnValue(okAsync(null));

    expect(await service.publish(THREAD_ID, ALICE)).toEqual(err(new StorageUnavailableError({ cause: new Error('no live share after publishing') })));
  });

  it('is a storage error when the random source gives the wrong length', async () => {
    const { service, shares } = setup({ randomBytes: () => new Uint8Array(31) });

    expect(await service.publish(THREAD_ID, ALICE)).toEqual(err(new StorageUnavailableError({ cause: new RangeError('a share token needs 32 bytes, got 31') })));
    expect(shares.insert).not.toHaveBeenCalled();
  });

  it('is SHARE_UNAVAILABLE without a share host, before reading anything', async () => {
    const { service, shares, threads } = setup({ shareHost: undefined });

    expect(await service.publish(THREAD_ID, ALICE)).toEqual(err(new ShareUnavailableError()));
    expect(threads.require).not.toHaveBeenCalled();
    expect(shares.insert).not.toHaveBeenCalled();
  });

  it('is THREAD_NOT_FOUND for a deleted thread, and inserts nothing', async () => {
    const { service, shares, threads } = setup();
    threads.require.mockReturnValue(deletedThread());

    expect(await service.publish(THREAD_ID, ALICE)).toEqual(err(new ThreadNotFoundError(THREAD_ID)));
    expect(shares.liveOf).not.toHaveBeenCalled();
    expect(shares.insert).not.toHaveBeenCalled();
  });

  it('is THREAD_NOT_FOUND for a live thread on a deleted board, and inserts nothing', async () => {
    const { service, shares, boards } = setup();
    boards.require.mockReturnValue(errAsync(new BoardNotFoundError(SLUG)));

    expect(await service.publish(THREAD_ID, ALICE)).toEqual(err(new ThreadNotFoundError(THREAD_ID)));
    expect(shares.liveOf).not.toHaveBeenCalled();
    expect(shares.insert).not.toHaveBeenCalled();
  });

  it('passes a storage failure of the insert on', async () => {
    const { service, shares } = setup();
    shares.insert.mockReturnValue(errAsync(new StorageUnavailableError()));

    expect(await service.publish(THREAD_ID, ALICE)).toEqual(err(new StorageUnavailableError()));
  });
});

describe('revoke', () => {
  it('revokes the share it is given at now', async () => {
    const { service, shares } = setup();

    expect(await service.revoke(THREAD_ID, OLD_TOKEN, ALICE)).toEqual(ok(undefined));
    expect(shares.revoke).toHaveBeenCalledExactlyOnceWith(THREAD_ID, OLD_TOKEN, NOW);
  });

  it('works without a share host and without reading the thread', async () => {
    const { service, shares, threads } = setup({ shareHost: undefined });

    expect(await service.revoke(THREAD_ID, OLD_TOKEN, ALICE)).toEqual(ok(undefined));
    expect(shares.revoke).toHaveBeenCalledExactlyOnceWith(THREAD_ID, OLD_TOKEN, NOW);
    expect(threads.require).not.toHaveBeenCalled();
  });
});

describe('the write guard', () => {
  it.each([new PrincipalBannedError(ALICE), new RateLimitedError(60_000), new StorageUnavailableError()])('stops publish and revoke before anything is read or written: $code', async (refusal) => {
    const { service, shares, threads } = setup({ guard: () => errAsync(refusal) });

    expect(await service.publish(THREAD_ID, ALICE)).toEqual(err(refusal));
    expect(await service.revoke(THREAD_ID, OLD_TOKEN, ALICE)).toEqual(err(refusal));
    expect(threads.require).not.toHaveBeenCalled();
    expect(shares.liveOf).not.toHaveBeenCalled();
    expect(shares.insert).not.toHaveBeenCalled();
    expect(shares.revoke).not.toHaveBeenCalled();
  });

  it('is asked about the caller, once per write and never for a read', async () => {
    const { service, guard } = setup();

    await service.status(THREAD_ID);
    await service.resolve(ZERO_TOKEN);
    expect(guard).not.toHaveBeenCalled();

    await service.publish(THREAD_ID, ALICE);
    await service.revoke(THREAD_ID, OLD_TOKEN, ALICE);
    expect(guard.mock.calls).toEqual([[ALICE], [ALICE]]);
  });
});

describe('resolve', () => {
  it('is the thread of a live token', async () => {
    const { service, shares } = setup();

    expect(await service.resolve(ZERO_TOKEN)).toEqual(ok(THREAD_ID));
    expect(shares.resolve).toHaveBeenCalledWith(ZERO_TOKEN);
  });

  it('is SHARE_NOT_FOUND when the repository finds nothing', async () => {
    const { service, shares } = setup();
    shares.resolve.mockReturnValue(okAsync(null));

    expect(await service.resolve(ZERO_TOKEN)).toEqual(err(new ShareNotFoundError()));
  });

  it.each(['', 'short', `${'a'.repeat(42)}=`, 'a'.repeat(44)])('is SHARE_NOT_FOUND for the malformed token %j, without a read', async (token) => {
    const { service, shares } = setup();

    expect(await service.resolve(token)).toEqual(err(new ShareNotFoundError()));
    expect(shares.resolve).not.toHaveBeenCalled();
  });

  it('resolves without a share host (the request reached the share host)', async () => {
    expect(await setup({ shareHost: undefined }).service.resolve(ZERO_TOKEN)).toEqual(ok(THREAD_ID));
  });
});

describe('list', () => {
  /** `count` different shares, the newest first, as the repository answers them. */
  const listed = (count: number): readonly ListedShare[] =>
    Array.from({ length: count }, (_, index) => ({
      token: String(index).padStart(43, '0') as ShareToken,
      threadID: `thread-${index}` as ThreadID,
      board: SLUG,
      title: `スレ ${index}`,
      publishedAt: NOW - index,
    }));

  const shared = (rows: readonly ListedShare[]) => rows.map(({ token, ...row }) => ({ ...row, url: urlOf(token) }));

  it('is each live share with its public URL, and asks for one row more than it shows', async () => {
    const { service, shares } = setup();
    shares.list.mockReturnValue(okAsync([{ token: OLD_TOKEN, threadID: THREAD_ID, board: SLUG, title: '雑談スレ', publishedAt: NOW }]));

    expect(await service.list()).toEqual(ok({ shares: [{ threadID: THREAD_ID, board: SLUG, title: '雑談スレ', url: urlOf(OLD_TOKEN), publishedAt: NOW }], truncated: false }));
    expect(shares.list.mock.calls).toEqual([[201]]);
  });

  it('is empty when nothing is published', async () => {
    expect(await setup().service.list()).toEqual(ok({ shares: [], truncated: false }));
  });

  it('shows all of 200 shares', async () => {
    const { service, shares } = setup();
    shares.list.mockReturnValue(okAsync(listed(200)));

    expect(await service.list()).toEqual(ok({ shares: shared(listed(200)), truncated: false }));
  });

  it('shows the newest 200 of 201 shares and says that there are more', async () => {
    const { service, shares } = setup();
    shares.list.mockReturnValue(okAsync(listed(201)));

    expect(await service.list()).toEqual(ok({ shares: shared(listed(200)), truncated: true }));
  });

  it('is SHARE_UNAVAILABLE without a share host, before reading anything', async () => {
    const { service, shares } = setup({ shareHost: undefined });

    expect(await service.list()).toEqual(err(new ShareUnavailableError()));
    expect(shares.list).not.toHaveBeenCalled();
  });

  it('passes a storage failure on', async () => {
    const { service, shares } = setup();
    shares.list.mockReturnValue(errAsync(new StorageUnavailableError()));

    expect(await service.list()).toEqual(err(new StorageUnavailableError()));
  });
});

describe('requireAttachment', () => {
  it('passes an attachment of the thread', async () => {
    const { service, shares } = setup();

    expect(await service.requireAttachment(THREAD_ID, A1)).toEqual(ok(undefined));
    expect(shares.ownsAttachment).toHaveBeenCalledWith(THREAD_ID, A1);
  });

  it('is SHARE_NOT_FOUND for an attachment of another thread', async () => {
    const { service, shares } = setup();
    shares.ownsAttachment.mockReturnValue(okAsync(false));

    expect(await service.requireAttachment(THREAD_ID, A1)).toEqual(err(new ShareNotFoundError()));
  });
});
