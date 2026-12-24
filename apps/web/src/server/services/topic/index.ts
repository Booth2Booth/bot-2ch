import { ThreadArchivedError, ThreadFullError, TopicLimitError, TopicNotFoundError } from '@bot-2ch/domain/errors';
import type { BoardSlug, EpochMillis, Principal, Thread } from '@bot-2ch/domain/model';
import { MAX_ACTIVE_TOPICS, topicEndsAt } from '@bot-2ch/domain/thread-topic';
import type { Topic } from '@bot-2ch/domain/thread-topic';
import { errAsync, ok, okAsync } from 'neverthrow';
import type { ActiveTopic, TopicRepository } from '../../repositories/ports';
import type { AdminGuard } from '../moderation/write-guard';
import { requireLiveThread } from '../thread/require-live-thread';
import type { LiveThreadDeps } from '../thread/require-live-thread';
import type { BotTopicsInput, SetTopicInput, TopicService } from '../types';

// The threads an admin wants discussed now (specs/thread-topic.qnt). Which topics are active is the repository's answer.

export type TopicServiceDeps = LiveThreadDeps & {
  readonly topics: TopicRepository;
  readonly admin: AdminGuard;
  readonly now: () => EpochMillis;
};

const toTopic = ({ joined: _joined, ...topic }: ActiveTopic): Topic => topic;

const isOn =
  (board: BoardSlug | undefined, excluded: readonly BoardSlug[] | undefined) =>
  (topic: ActiveTopic): boolean =>
    (board === undefined || topic.board === board) && excluded?.includes(topic.board) !== true;

/** Why the write wrote nothing, from the thread as it is now. */
const refusalOf = (deps: TopicServiceDeps, { threadID }: SetTopicInput) =>
  requireLiveThread(deps, threadID).andThen(({ state }) => {
    switch (state.kind) {
      case 'full':
        return errAsync(new ThreadFullError(threadID));
      case 'archived':
        return errAsync(new ThreadArchivedError(threadID));
      case 'open':
      case 'deleted': // requireLiveThread has refused it
        return errAsync(new TopicLimitError(MAX_ACTIVE_TOPICS));
      default: {
        const _exhaustive: never = state;
        return _exhaustive;
      }
    }
  });

const write = (deps: TopicServiceDeps, admin: Principal, input: SetTopicInput, thread: Thread, now: EpochMillis) => {
  const { threadID, ask, days } = input;
  const endsAt = topicEndsAt(now, days);
  return deps.topics
    .set({ threadID, ask, endsAt }, admin, now)
    .andThen((id) => (id === null ? refusalOf(deps, input) : okAsync({ id, threadID, board: thread.board, title: thread.title, ask, startedAt: now, endsAt, postCount: thread.postCount })));
};

/**
 * A set sent again (the answer was lost) finds its topic and writes nothing.
 * Two identical sets in flight can replace each other; one stays active.
 */
const setOrAnswer = (deps: TopicServiceDeps, admin: Principal, input: SetTopicInput) => {
  const now = deps.now();
  return deps.topics.active(now).andThen((topics) => {
    const current = topics.find((topic) => topic.threadID === input.threadID && topic.ask === input.ask);
    return current === undefined ? requireLiveThread(deps, input.threadID).andThen((thread) => write(deps, admin, input, thread, now)) : ok(toTopic(current));
  });
};

const forBots = (deps: TopicServiceDeps, { board, excludeBoards, trip }: BotTopicsInput) =>
  deps.topics
    .active(deps.now(), trip)
    .map((topics) => topics.filter(isOn(board, excludeBoards)))
    .orElse((error) => {
      console.error('[topic] read for bots failed', error);
      return ok([]);
    });

export const createTopicService = (deps: TopicServiceDeps): TopicService => ({
  list: () => {
    const now = deps.now();
    return deps.topics
      .active(now)
      .map((topics) => ({ now, topics: topics.map(toTopic) }))
      .orTee((error) => console.error('[topic] list failed', error));
  },
  forBots: (input) => forBots(deps, input),
  set: (admin, input) => deps.admin(admin, 'set_topic').asyncAndThen(() => setOrAnswer(deps, admin, input)),
  end: (admin, id) =>
    deps
      .admin(admin, 'end_topic')
      .asyncAndThen(() => deps.topics.end(id, admin, deps.now()))
      .andThen((found) => (found ? ok(undefined) : errAsync(new TopicNotFoundError(id)))),
});
