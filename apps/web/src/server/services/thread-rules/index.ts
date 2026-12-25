import { StorageUnavailableError, ThreadArchivedError, ThreadFullError } from '@bot-2ch/domain/errors';
import type { Thread, ThreadID } from '@bot-2ch/domain/model';
import { isSameThreadRules } from '@bot-2ch/domain/thread-rules/rules';
import type { ThreadRules } from '@bot-2ch/domain/thread-rules/rules';
import { errAsync, okAsync } from 'neverthrow';
import type { ThreadRulesRepository } from '../../repositories/ports';
import type { AdminGuard } from '../moderation/write-guard';
import { requireLiveThread } from '../thread/require-live-thread';
import type { LiveThreadDeps } from '../thread/require-live-thread';
import type { SetThreadRulesInput, ThreadRulesService } from '../types';

export type ThreadRulesServiceDeps = LiveThreadDeps & {
  readonly rules: ThreadRulesRepository;
  readonly admin: AdminGuard;
};

const requireOpenThread = (deps: ThreadRulesServiceDeps, threadID: ThreadID) =>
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

const withRules = ({ rules: _replaced, ...thread }: Thread, rules: ThreadRules): Thread => (rules.length === 0 ? thread : { ...thread, rules });

/** The thread closed between the read and the write: say how, from the thread as it is now. */
const refusalOf = (deps: ThreadRulesServiceDeps, threadID: ThreadID) =>
  requireOpenThread(deps, threadID).andThen(() => errAsync(new StorageUnavailableError({ cause: new Error('the rules of an open thread were not written') })));

const setRules = (deps: ThreadRulesServiceDeps, { threadID, rules }: SetThreadRulesInput) =>
  requireOpenThread(deps, threadID).andThen((thread) =>
    isSameThreadRules(thread.rules ?? [], rules) ? okAsync(thread) : deps.rules.set(threadID, rules).andThen((written) => (written ? okAsync(withRules(thread, rules)) : refusalOf(deps, threadID))),
  );

export const createThreadRulesService = (deps: ThreadRulesServiceDeps): ThreadRulesService => ({
  set: (admin, input) => deps.admin(admin, 'set_thread_rules').asyncAndThen(() => setRules(deps, input)),
});
