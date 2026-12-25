import { ForbiddenError, StorageUnavailableError, ThreadArchivedError, ThreadFullError, ThreadNotFoundError } from '@bot-2ch/domain/errors';
import type { Board, Principal, Thread } from '@bot-2ch/domain/model';
import { err, errAsync, ok, okAsync } from 'neverthrow';
import { describe, expect, it, vi } from 'vitest';
import type { Mock } from 'vitest';
import type { ThreadRepository, ThreadRulesRepository } from '../../repositories/ports';
import { createAdminGuard } from '../moderation/write-guard';
import { BOB, thread, THREAD_ID } from '../write.fixture';
import { createThreadRulesService } from './index';

const ADMIN = 'root@example.com' as Principal;
const RULES = [
  { type: 'text', props: { text: 'one track per post' } },
  { type: 'link', props: { domains: ['music.example'] } },
];

const makeService = (reads: readonly Thread[] = [thread()], written = true) => {
  const set = vi.fn<ThreadRulesRepository['set']>(() => okAsync(written));
  // Each read answers the next of `reads`, and the last one from then on.
  const require: Mock<ThreadRepository['require']> = vi.fn<ThreadRepository['require']>(() => {
    const at = reads[Math.min(require.mock.calls.length, reads.length) - 1];
    return at === undefined ? errAsync(new ThreadNotFoundError(THREAD_ID)) : okAsync({ thread: at, purge: 'requested' });
  });
  const service = createThreadRulesService({ rules: { set }, threads: { require }, boards: { require: () => okAsync({} as Board) }, admin: createAdminGuard(new Set([ADMIN])) });
  return { service, set, require };
};

describe('threadRules.set', () => {
  it('refuses a caller who is not an admin, before anything is read', async () => {
    const { service, set, require } = makeService();

    expect(await service.set(BOB, { threadID: THREAD_ID, rules: RULES })).toEqual(err(new ForbiddenError('set_thread_rules')));
    expect(require).not.toHaveBeenCalled();
    expect(set).not.toHaveBeenCalled();
  });

  it('writes the rules and answers the thread with them', async () => {
    const { service, set } = makeService([thread({ rules: [{ type: 'length', props: { max: 5 } }] })]);

    expect(await service.set(ADMIN, { threadID: THREAD_ID, rules: RULES })).toStrictEqual(ok(thread({ rules: RULES })));
    expect(set).toHaveBeenCalledExactlyOnceWith(THREAD_ID, RULES);
  });

  it('takes the rules away', async () => {
    const { service, set } = makeService([thread({ rules: RULES })]);

    expect(await service.set(ADMIN, { threadID: THREAD_ID, rules: [] })).toStrictEqual(ok(thread()));
    expect(set).toHaveBeenCalledExactlyOnceWith(THREAD_ID, []);
  });

  it.each([[RULES], [[]]])('writes nothing when the thread already has %j', async (rules) => {
    const current = rules.length === 0 ? thread() : thread({ rules: structuredClone(rules) });
    const { service, set } = makeService([current]);

    expect(await service.set(ADMIN, { threadID: THREAD_ID, rules })).toStrictEqual(ok(current));
    expect(set).not.toHaveBeenCalled();
  });

  it.each([
    ['missing', [], new ThreadNotFoundError(THREAD_ID)],
    ['deleted', [thread({ state: { kind: 'deleted', deletedAt: 1 } })], new ThreadNotFoundError(THREAD_ID)],
    ['full', [thread({ state: { kind: 'full' } })], new ThreadFullError(THREAD_ID)],
    ['archived', [thread({ state: { kind: 'archived' } })], new ThreadArchivedError(THREAD_ID)],
  ])('refuses a %s thread without a write', async (_name, reads, error) => {
    const { service, set } = makeService(reads);

    expect(await service.set(ADMIN, { threadID: THREAD_ID, rules: RULES })).toEqual(err(error));
    expect(set).not.toHaveBeenCalled();
  });

  it('says how the thread closed when the write found it closed', async () => {
    const { service } = makeService([thread(), thread({ state: { kind: 'full' } })], false);

    expect(await service.set(ADMIN, { threadID: THREAD_ID, rules: RULES })).toEqual(err(new ThreadFullError(THREAD_ID)));
  });

  it('asks for a retry when nothing was written to a thread that is open', async () => {
    const { service } = makeService([thread()], false);

    const error = (await service.set(ADMIN, { threadID: THREAD_ID, rules: RULES }))._unsafeUnwrapErr();
    expect(error).toBeInstanceOf(StorageUnavailableError);
    expect(error.cause).toEqual(new Error('the rules of an open thread were not written'));
  });
});
