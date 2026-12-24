import { ForbiddenError, StorageUnavailableError, ThreadArchivedError, ThreadFullError, ThreadNotFoundError, TopicLimitError, TopicNotFoundError } from '@bot-2ch/domain/errors';
import type { Board, BoardSlug, EpochMillis, Principal, Thread, ThreadID, ThreadState, Trip } from '@bot-2ch/domain/model';
import type { TopicID } from '@bot-2ch/domain/thread-topic';
import { err, errAsync, ok, okAsync } from 'neverthrow';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Mock } from 'vitest';
import type { ActiveTopic, BoardRepository, ThreadRepository, TopicRepository } from '../../repositories/ports';
import { createAdminGuard } from '../moderation/write-guard';
import { createTopicService } from './index';

const ADMIN = 'root@example.com' as Principal;
const BOT = 'bot@example.com' as Principal;
const NEWS = 'news' as BoardSlug;
const DEV = 'dev' as BoardSlug;
const THREAD = '01JFZ8Y3X5K7M9N0P1Q2R3S4TA' as ThreadID;
const OTHER = '01JFZ8Y3X5K7M9N0P1Q2R3S4TB' as ThreadID;
const TRIP = 'AbCdEfGhIj' as Trip;
const ID = 7 as TopicID;
const NOW: EpochMillis = 1_000_000;
const DAY = 86_400_000;

const thread = (state: ThreadState = { kind: 'open' }): Thread => ({ id: THREAD, board: NEWS, title: 'first', createdAt: 1, lastPostedAt: 2, postCount: 12, state });

const active = (fields: Partial<ActiveTopic> = {}): ActiveTopic => ({
  id: ID,
  threadID: THREAD,
  board: NEWS,
  title: 'first',
  ask: 'tell us',
  startedAt: 500,
  endsAt: NOW + DAY,
  postCount: 12,
  joined: null,
  ...fields,
});

const makeService = (topics: Partial<TopicRepository> = {}, reads: readonly Thread[] = [thread()]) => {
  const repository = {
    active: vi.fn<TopicRepository['active']>(topics.active ?? (() => okAsync([]))),
    set: vi.fn<TopicRepository['set']>(topics.set ?? (() => okAsync(ID))),
    end: vi.fn<TopicRepository['end']>(topics.end ?? (() => okAsync(true))),
  };
  // Each read answers the next of `reads`, and the last one from then on.
  const requireThread: Mock<ThreadRepository['require']> = vi.fn<ThreadRepository['require']>(() => {
    const at = reads[Math.min(requireThread.mock.calls.length, reads.length) - 1];
    return at === undefined ? errAsync(new ThreadNotFoundError(THREAD)) : okAsync({ thread: at, purge: 'requested' });
  });
  const boards: Pick<BoardRepository, 'require'> = { require: () => okAsync({} as Board) };
  const service = createTopicService({ topics: repository, threads: { require: requireThread }, boards, admin: createAdminGuard(new Set([ADMIN])), now: () => NOW });
  return { service, repository };
};

const INPUT = { threadID: THREAD, ask: 'tell us', days: 3 } as const;

afterEach(() => {
  vi.restoreAllMocks();
});

describe('who may set and end', () => {
  it('refuses set to a caller who is not an admin, before anything is read', async () => {
    const { service, repository } = makeService({ active: () => okAsync([active()]) });

    expect(await service.set(BOT, INPUT)).toEqual(err(new ForbiddenError('set_topic')));
    expect(repository.active).not.toHaveBeenCalled();
    expect(repository.set).not.toHaveBeenCalled();
  });

  it('refuses end to a caller who is not an admin', async () => {
    const { service, repository } = makeService();

    expect(await service.end(BOT, ID)).toEqual(err(new ForbiddenError('end_topic')));
    expect(repository.end).not.toHaveBeenCalled();
  });
});

describe('set', () => {
  it('writes a topic that ends the given days from now, and answers it', async () => {
    const { service, repository } = makeService();

    expect(await service.set(ADMIN, INPUT)).toEqual(ok({ id: ID, threadID: THREAD, board: NEWS, title: 'first', ask: 'tell us', startedAt: NOW, endsAt: NOW + 3 * DAY, postCount: 12 }));
    expect(repository.set).toHaveBeenCalledExactlyOnceWith({ threadID: THREAD, ask: 'tell us', endsAt: NOW + 3 * DAY }, ADMIN, NOW);
    expect(repository.active).toHaveBeenCalledExactlyOnceWith(NOW);
  });

  it('answers the current topic without a write for the same thread and ask', async () => {
    const { service, repository } = makeService({ active: () => okAsync([active({ threadID: OTHER, id: 3 as TopicID }), active()]) });

    const { joined: _joined, ...current } = active();
    expect(await service.set(ADMIN, { ...INPUT, days: 7 })).toStrictEqual(ok(current));
    expect(repository.set).not.toHaveBeenCalled();
  });

  it.each([
    ['another ask on the thread', active({ ask: 'something else' })],
    ['the same ask on another thread', active({ threadID: OTHER })],
  ])('writes for %s', async (_name, current) => {
    const { service, repository } = makeService({ active: () => okAsync([current]) });

    await service.set(ADMIN, INPUT);

    expect(repository.set).toHaveBeenCalledOnce();
  });

  it('does not write to a thread that is not there', async () => {
    const { service, repository } = makeService({}, []);

    expect(await service.set(ADMIN, INPUT)).toEqual(err(new ThreadNotFoundError(THREAD)));
    expect(repository.set).not.toHaveBeenCalled();
  });

  it.each([
    ['deleted', [thread(), thread({ kind: 'deleted', deletedAt: 3 })], new ThreadNotFoundError(THREAD)],
    ['full', [thread(), thread({ kind: 'full' })], new ThreadFullError(THREAD)],
    ['archived', [thread(), thread({ kind: 'archived' })], new ThreadArchivedError(THREAD)],
    ['still open', [thread(), thread()], new TopicLimitError(3)],
  ] as const)('says why nothing was written when the thread is %s on the second read', async (_name, reads, refusal) => {
    const { service } = makeService({ set: () => okAsync(null) }, reads);

    expect(await service.set(ADMIN, INPUT)).toEqual(err(refusal));
  });

  it('passes a storage failure on', async () => {
    const failure = new StorageUnavailableError();
    const { service } = makeService({ set: () => errAsync(failure) });

    expect(await service.set(ADMIN, INPUT)).toEqual(err(failure));
  });
});

describe('end', () => {
  it('ends the named topic as the caller, now', async () => {
    const { service, repository } = makeService();

    expect(await service.end(ADMIN, ID)).toEqual(ok(undefined));
    expect(repository.end).toHaveBeenCalledExactlyOnceWith(ID, ADMIN, NOW);
  });

  it('says an id no topic has was not found', async () => {
    const { service } = makeService({ end: () => okAsync(false) });

    expect(await service.end(ADMIN, ID)).toEqual(err(new TopicNotFoundError(ID)));
  });
});

describe('list', () => {
  it('answers the active topics with the time they were read, without joined', async () => {
    const { service, repository } = makeService({ active: () => okAsync([active()]) });

    const { joined: _joined, ...topic } = active();
    expect(await service.list()).toStrictEqual(ok({ now: NOW, topics: [topic] }));
    expect(repository.active).toHaveBeenCalledExactlyOnceWith(NOW);
  });

  it('fails when the topics cannot be read', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const failure = new StorageUnavailableError();
    const { service } = makeService({ active: () => errAsync(failure) });

    expect(await service.list()).toEqual(err(failure));
  });

  it('logs a failed read with its cause, since the page shows nothing of it', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const failure = new StorageUnavailableError();
    const { service } = makeService({ active: () => errAsync(failure) });

    await service.list();

    expect(logged).toHaveBeenCalledExactlyOnceWith('[topic] list failed', failure);
  });
});

describe('forBots', () => {
  const news = active();
  const dev = active({ id: 8 as TopicID, threadID: OTHER, board: DEV });
  const both = () => makeService({ active: () => okAsync([news, dev]) });

  it('answers every topic, asking for the trip', async () => {
    const { service, repository } = both();

    expect(await service.forBots({ trip: TRIP })).toEqual(ok([news, dev]));
    expect(repository.active).toHaveBeenCalledExactlyOnceWith(NOW, TRIP);
  });

  it.each([
    ['only the board asked for', { board: DEV }, [dev]],
    ['all but the excluded boards', { excludeBoards: [DEV] }, [news]],
    ['nothing of a board that is both', { board: DEV, excludeBoards: [DEV] }, []],
    ['everything when nothing is excluded', { excludeBoards: [] }, [news, dev]],
  ] as const)('keeps %s', async (_name, input, kept) => {
    const { service } = both();

    expect(await service.forBots(input)).toEqual(ok(kept));
  });

  it('answers no topics and logs once when they cannot be read', async () => {
    const failure = new StorageUnavailableError();
    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { service } = makeService({ active: () => errAsync(failure) });

    expect(await service.forBots({})).toEqual(ok([]));
    expect(logged).toHaveBeenCalledExactlyOnceWith('[topic] read for bots failed', failure);
  });
});
