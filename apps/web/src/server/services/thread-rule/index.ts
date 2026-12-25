import { StorageUnavailableError, ThreadArchivedError, ThreadFullError } from '@bot-2ch/domain/errors';
import type { Thread, ThreadID } from '@bot-2ch/domain/model';
import { isSameThreadRule } from '@bot-2ch/domain/thread-rule';
import type { ThreadRule } from '@bot-2ch/domain/thread-rule';
import { errAsync, okAsync } from 'neverthrow';
import type { ThreadRuleRepository } from '../../repositories/ports';
import type { AdminGuard } from '../moderation/write-guard';
import { requireLiveThread } from '../thread/require-live-thread';
import type { LiveThreadDeps } from '../thread/require-live-thread';
import type { SetThreadRuleInput, ThreadRuleService } from '../types';

export type ThreadRuleServiceDeps = LiveThreadDeps & {
  readonly rules: ThreadRuleRepository;
  readonly admin: AdminGuard;
};

const requireOpenThread = (deps: ThreadRuleServiceDeps, threadID: ThreadID) =>
  requireLiveThread(deps, threadID).andThen((thread) => {
    switch (thread.state.kind) {
      case 'full':
        return errAsync(new ThreadFullError(threadID));
      case 'archived':
        return errAsync(new ThreadArchivedError(threadID));
      case 'open':
      case 'deleted': // requireLiveThread has refused it
        return okAsync(thread);
      default: {
        const _exhaustive: never = thread.state;
        return _exhaustive;
      }
    }
  });

const withRule = ({ rule: _replaced, ...thread }: Thread, rule: ThreadRule | undefined): Thread => (rule === undefined ? thread : { ...thread, rule });

/** The thread closed between the read and the write: say how, from the thread as it is now. */
const refusalOf = (deps: ThreadRuleServiceDeps, threadID: ThreadID) =>
  requireOpenThread(deps, threadID).andThen(() => errAsync(new StorageUnavailableError({ cause: new Error('the rule of an open thread was not written') })));

const setRule = (deps: ThreadRuleServiceDeps, { threadID, rule }: SetThreadRuleInput) =>
  requireOpenThread(deps, threadID).andThen((thread) =>
    isSameThreadRule(thread.rule, rule) ? okAsync(thread) : deps.rules.set(threadID, rule).andThen((written) => (written ? okAsync(withRule(thread, rule)) : refusalOf(deps, threadID))),
  );

export const createThreadRuleService = (deps: ThreadRuleServiceDeps): ThreadRuleService => ({
  set: (admin, input) => deps.admin(admin, 'set_thread_rule').asyncAndThen(() => setRule(deps, input)),
});
