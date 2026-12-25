import { ForbiddenError, StorageUnavailableError, ThreadArchivedError, ThreadFullError, ThreadNotFoundError } from '@bot-2ch/domain/errors';
import type { Board, Principal, Thread } from '@bot-2ch/domain/model';
import { err, errAsync, ok, okAsync } from 'neverthrow';
import { describe, expect, it, vi } from 'vitest';
import type { Mock } from 'vitest';
import type { ThreadRepository, ThreadRuleRepository } from '../../repositories/ports';
import { createAdminGuard } from '../moderation/write-guard';
import { BOB, thread, THREAD_ID } from '../write.fixture';
import { createThreadRuleService } from './index';

const ADMIN = 'root@example.com' as Principal;
const RULE = { text: 'one track per post', urlDomains: ['soundcloud.com'] };

const makeService = (reads: readonly Thread[] = [thread()], written = true) => {
  const set = vi.fn<ThreadRuleRepository['set']>(() => okAsync(written));
  // Each read answers the next of `reads`, and the last one from then on.
  const require: Mock<ThreadRepository['require']> = vi.fn<ThreadRepository['require']>(() => {
    const at = reads[Math.min(require.mock.calls.length, reads.length) - 1];
    return at === undefined ? errAsync(new ThreadNotFoundError(THREAD_ID)) : okAsync({ thread: at, purge: 'requested' });
  });
  const service = createThreadRuleService({ rules: { set }, threads: { require }, boards: { require: () => okAsync({} as Board) }, admin: createAdminGuard(new Set([ADMIN])) });
  return { service, set, require };
};

describe('threadRule.set', () => {
  it('refuses a caller who is not an admin, before anything is read', async () => {
    const { service, set, require } = makeService();

    expect(await service.set(BOB, { threadID: THREAD_ID, rule: RULE })).toEqual(err(new ForbiddenError('set_thread_rule')));
    expect(require).not.toHaveBeenCalled();
    expect(set).not.toHaveBeenCalled();
  });

  it('writes the rule and answers the thread with it', async () => {
    const { service, set } = makeService([thread({ rule: { text: 'old', urlDomains: [] } })]);

    expect(await service.set(ADMIN, { threadID: THREAD_ID, rule: RULE })).toStrictEqual(ok(thread({ rule: RULE })));
    expect(set).toHaveBeenCalledExactlyOnceWith(THREAD_ID, RULE);
  });

  it('takes the rule away', async () => {
    const { service, set } = makeService([thread({ rule: RULE })]);

    expect(await service.set(ADMIN, { threadID: THREAD_ID, rule: undefined })).toStrictEqual(ok(thread()));
    expect(set).toHaveBeenCalledExactlyOnceWith(THREAD_ID, undefined);
  });

  it.each([RULE, undefined])('writes nothing when the thread already has %j', async (rule) => {
    const current = rule === undefined ? thread() : thread({ rule: { ...rule, urlDomains: [...rule.urlDomains] } });
    const { service, set } = makeService([current]);

    expect(await service.set(ADMIN, { threadID: THREAD_ID, rule })).toStrictEqual(ok(current));
    expect(set).not.toHaveBeenCalled();
  });

  it.each([
    ['missing', [], new ThreadNotFoundError(THREAD_ID)],
    ['deleted', [thread({ state: { kind: 'deleted', deletedAt: 1 } })], new ThreadNotFoundError(THREAD_ID)],
    ['full', [thread({ state: { kind: 'full' } })], new ThreadFullError(THREAD_ID)],
    ['archived', [thread({ state: { kind: 'archived' } })], new ThreadArchivedError(THREAD_ID)],
  ])('refuses a %s thread without a write', async (_name, reads, error) => {
    const { service, set } = makeService(reads);

    expect(await service.set(ADMIN, { threadID: THREAD_ID, rule: RULE })).toEqual(err(error));
    expect(set).not.toHaveBeenCalled();
  });

  it('says how the thread closed when the write found it closed', async () => {
    const { service } = makeService([thread(), thread({ state: { kind: 'full' } })], false);

    expect(await service.set(ADMIN, { threadID: THREAD_ID, rule: RULE })).toEqual(err(new ThreadFullError(THREAD_ID)));
  });

  it('asks for a retry when nothing was written to a thread that is open', async () => {
    const { service } = makeService([thread()], false);

    const error = (await service.set(ADMIN, { threadID: THREAD_ID, rule: RULE }))._unsafeUnwrapErr();
    expect(error).toBeInstanceOf(StorageUnavailableError);
    expect(error.cause).toEqual(new Error('the rule of an open thread was not written'));
  });
});
